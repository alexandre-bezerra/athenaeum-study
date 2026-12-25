import type { User } from '@supabase/supabase-js';
import {
  db,
  runWithoutSyncTracking,
  setOnLocalMutation,
  SYNCED_TABLES,
  type SyncedTableName,
  type SyncMetaRecord,
} from '../db/database';
import { pushToast } from './notifications';
import { supabase } from './supabaseClient';
import { uid } from './utils';

export type SyncStatusPhase = 'local_only' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncStatusState {
  phase: SyncStatusPhase;
  user: User | null;
  pendingCount: number;
  lastSyncedAt?: string;
  cloudWinsCount: number;
  lastError?: string;
}

interface CloudRecordRow {
  user_id: string;
  table_name: SyncedTableName;
  record_id: string;
  payload: Record<string, unknown>;
  client_updated_at: string;
  server_updated_at: string;
  deleted: boolean;
  device_id: string;
}

interface UpsertRpcResultRow {
  table_name: SyncedTableName;
  record_id: string;
  accepted: boolean;
  server_updated_at: string;
  cloud_client_updated_at: string;
}

let statusState: SyncStatusState = {
  phase: 'local_only',
  user: null,
  pendingCount: 0,
  cloudWinsCount: 0,
};

const listeners = new Set<(state: SyncStatusState) => void>();
let syncInFlight: Promise<void> | null = null;
let autoSyncTimer: number | null = null;
let initialized = false;

function emitStatus(patch: Partial<SyncStatusState>) {
  statusState = { ...statusState, ...patch };
  for (const fn of listeners) fn(statusState);
}

export function getSyncStatus(): SyncStatusState {
  return statusState;
}

export function subscribeSyncStatus(fn: (state: SyncStatusState) => void): () => void {
  listeners.add(fn);
  fn(statusState);
  return () => listeners.delete(fn);
}

async function getOrCreateMeta(): Promise<SyncMetaRecord> {
  const existing = await db.syncMeta.get('default');
  if (existing) return existing;
  const fresh: SyncMetaRecord = {
    id: 'default',
    deviceId: uid('dev'),
    cloudWinsCount: 0,
  };
  await db.syncMeta.put(fresh);
  return fresh;
}

async function refreshPendingCount(): Promise<number> {
  const count = await db.syncLedger.where('dirty').equals(1).count();
  emitStatus({ pendingCount: count });
  return count;
}

function getRecordTimestamp(record: Record<string, unknown>): string {
  const candidates = [
    record.updatedAt,
    record.endedAt,
    record.reviewedAt,
    record.completedAt,
    record.startedAt,
    record.createdAt,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && !Number.isNaN(Date.parse(c))) return c;
  }
  return new Date().toISOString();
}

/**
 * Schedules a debounced Cloud-First sync after a local edit (2.5s debounce).
 */
export function scheduleAutoSync() {
  refreshPendingCount();
  if (!statusState.user) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitStatus({ phase: 'offline' });
    return;
  }
  if (autoSyncTimer) window.clearTimeout(autoSyncTimer);
  autoSyncTimer = window.setTimeout(() => {
    autoSyncTimer = null;
    void syncNow({ silent: true });
  }, 2500);
}

/**
 * Core Cloud-First Synchronization Algorithm:
 * 1. ALWAYS PULL FROM CLOUD FIRST (delta via server_updated_at cursor, or full pull on first login).
 * 2. CLOUD-PRIORITY MERGE: Remote wins unless local has an explicitly dirty edit strictly newer than remote.
 *    Untouched demo/seed data is NEVER marked dirty and will NEVER overwrite cloud data.
 * 3. PUSH ONLY STRICTLY NEWER DIRTY RECORDS via monotonic Postgres RPC `athenaeum_upsert_records`
 *    (which also enforces `WHERE EXCLUDED.client_updated_at > existing.client_updated_at` server-side!).
 * 4. If server rejects ANY record as stale, immediately re-pull to mirror the cloud winner locally.
 */
export async function syncNow(options: { silent?: boolean; forceFullPull?: boolean } = {}): Promise<void> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user ?? null;

    if (!user) {
      emitStatus({ phase: 'local_only', user: null });
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await refreshPendingCount();
      emitStatus({ phase: 'offline', user });
      return;
    }

    emitStatus({ phase: 'syncing', user, lastError: undefined });

    try {
      const meta = await getOrCreateMeta();
      const isNewAccountOnDevice = meta.userId !== user.id;
      const shouldFullPull = Boolean(options.forceFullPull || isNewAccountOnDevice || !meta.lastServerCursor);

      // === STEP 1: PULL FROM CLOUD FIRST ===
      const remoteRows = await fetchCloudRows(
        shouldFullPull ? undefined : meta.lastServerCursor
      );

      let maxServerCursor = meta.lastServerCursor;
      for (const row of remoteRows) {
        if (!maxServerCursor || row.server_updated_at > maxServerCursor) {
          maxServerCursor = row.server_updated_at;
        }
      }

      // === STEP 2: CLOUD-PRIORITY MERGE ===
      let cloudWinsDelta = 0;

      await runWithoutSyncTracking(async () => {
        // First time syncing this account on a device that has cloud data:
        // If cloud ALREADY has data and local only has untouched seed data (no dirty user edits),
        // wipe untouched local demo records so demo seed never mixes with real cloud data!
        if (shouldFullPull && remoteRows.length > 0 && (isNewAccountOnDevice || !meta.lastServerCursor)) {
          const dirtyCount = await db.syncLedger.where('dirty').equals(1).count();
          if (dirtyCount === 0 || options.forceFullPull) {
            for (const tableName of SYNCED_TABLES) {
              await db.table(tableName).clear();
            }
            await db.syncLedger.clear();
          }
        }

        // Apply remote rows with Cloud-Priority tie-breaking (remote >= local -> cloud wins!)
        for (const row of remoteRows) {
          if (!SYNCED_TABLES.includes(row.table_name)) continue;
          const key = `${row.table_name}:${row.record_id}`;
          const ledger = await db.syncLedger.get(key);

          const remoteTs = Date.parse(row.client_updated_at);
          const localTs = ledger ? Date.parse(ledger.localModifiedAt) : 0;

          const localHasStrictlyNewerDirtyEdit =
            !options.forceFullPull &&
            ledger?.dirty === 1 &&
            !Number.isNaN(localTs) &&
            localTs > remoteTs;

          if (localHasStrictlyNewerDirtyEdit) {
            // Keep local strictly-newer edit queued for Step 3 push
            continue;
          }

          if (ledger?.dirty === 1) {
            // Stale local edit overridden by newer/equal cloud version!
            cloudWinsDelta++;
          }

          const table = db.table(row.table_name);
          if (row.deleted) {
            await table.delete(row.record_id);
          } else {
            await table.put(row.payload);
          }

          await db.syncLedger.put({
            key,
            tableName: row.table_name,
            recordId: row.record_id,
            localModifiedAt: row.client_updated_at,
            deleted: row.deleted,
            dirty: 0,
          });
        }
      });

      // === FIRST-TIME CLOUD BOOTSTRAP (ONLY IF CLOUD IS 100% EMPTY) ===
      // If this user's cloud account has ZERO records yet, mark current local records as dirty
      // so the initial dataset is uploaded safely.
      if (shouldFullPull && remoteRows.length === 0 && !options.forceFullPull) {
        const nowIso = new Date().toISOString();
        for (const tableName of SYNCED_TABLES) {
          const allLocal = await db.table(tableName).toArray();
          for (const rec of allLocal) {
            const recordId = String((rec as { id?: string }).id ?? '');
            if (!recordId) continue;
            const key = `${tableName}:${recordId}`;
            const existingLedger = await db.syncLedger.get(key);
            if (!existingLedger) {
              await db.syncLedger.put({
                key,
                tableName,
                recordId,
                localModifiedAt: getRecordTimestamp(rec as Record<string, unknown>) || nowIso,
                deleted: false,
                dirty: 1,
              });
            }
          }
        }
      }

      // === STEP 3: PUSH ONLY STRICTLY NEWER DIRTY RECORDS (SERVER-GUARDED) ===
      let anyRejectedByServer = false;
      if (!options.forceFullPull) {
        const dirtyEntries = await db.syncLedger.where('dirty').equals(1).toArray();

        if (dirtyEntries.length > 0) {
          const batchPayload: {
            table_name: SyncedTableName;
            record_id: string;
            payload: Record<string, unknown>;
            client_updated_at: string;
            deleted: boolean;
            device_id: string;
          }[] = [];

          for (const entry of dirtyEntries) {
            if (entry.deleted) {
              batchPayload.push({
                table_name: entry.tableName,
                record_id: entry.recordId,
                payload: {},
                client_updated_at: entry.localModifiedAt,
                deleted: true,
                device_id: meta.deviceId,
              });
            } else {
              const rec = await db.table(entry.tableName).get(entry.recordId);
              if (!rec) {
                // Record disappeared locally -> send tombstone
                batchPayload.push({
                  table_name: entry.tableName,
                  record_id: entry.recordId,
                  payload: {},
                  client_updated_at: entry.localModifiedAt,
                  deleted: true,
                  device_id: meta.deviceId,
                });
              } else {
                batchPayload.push({
                  table_name: entry.tableName,
                  record_id: entry.recordId,
                  payload: rec as Record<string, unknown>,
                  client_updated_at: entry.localModifiedAt,
                  deleted: false,
                  device_id: meta.deviceId,
                });
              }
            }
          }

          // Push in chunks of 100 via monotonic server RPC
          for (let i = 0; i < batchPayload.length; i += 100) {
            const chunk = batchPayload.slice(i, i + 100);
            const { data: rpcRows, error: rpcErr } = await supabase.rpc(
              'athenaeum_upsert_records',
              { p_records: chunk }
            );
            if (rpcErr) throw rpcErr;

            const results = (rpcRows ?? []) as UpsertRpcResultRow[];
            for (const res of results) {
              const key = `${res.table_name}:${res.record_id}`;
              if (res.server_updated_at && (!maxServerCursor || res.server_updated_at > maxServerCursor)) {
                maxServerCursor = res.server_updated_at;
              }
              if (res.accepted) {
                const current = await db.syncLedger.get(key);
                // Only clear dirty if user didn't edit again while request was in flight
                if (current && current.localModifiedAt <= res.cloud_client_updated_at) {
                  await db.syncLedger.update(key, { dirty: 0 });
                }
              } else {
                // Server rejected stale write!
                anyRejectedByServer = true;
                cloudWinsDelta++;
                await db.syncLedger.update(key, { dirty: 0 });
              }
            }
          }
        }
      }

      const nowIso = new Date().toISOString();
      const totalCloudWins = (meta.cloudWinsCount || 0) + cloudWinsDelta;
      await db.syncMeta.put({
        ...meta,
        userId: user.id,
        lastServerCursor: maxServerCursor,
        lastSyncedAt: nowIso,
        cloudWinsCount: totalCloudWins,
      });

      // === STEP 4: IF SERVER REJECTED ANY STALE RECORD, RE-PULL IMMEDIATELY ===
      if (anyRejectedByServer) {
        const freshRows = await fetchCloudRows(undefined);
        await runWithoutSyncTracking(async () => {
          for (const row of freshRows) {
            if (!SYNCED_TABLES.includes(row.table_name)) continue;
            const table = db.table(row.table_name);
            if (row.deleted) await table.delete(row.record_id);
            else await table.put(row.payload);
            await db.syncLedger.put({
              key: `${row.table_name}:${row.record_id}`,
              tableName: row.table_name,
              recordId: row.record_id,
              localModifiedAt: row.client_updated_at,
              deleted: row.deleted,
              dirty: 0,
            });
          }
        });
      }

      const pendingCount = await refreshPendingCount();
      emitStatus({
        phase: 'idle',
        user,
        pendingCount,
        lastSyncedAt: nowIso,
        cloudWinsCount: totalCloudWins,
        lastError: undefined,
      });

      if (!options.silent) {
        pushToast(
          'Nuvem sincronizada!',
          cloudWinsDelta > 0
            ? `${cloudWinsDelta} registro(s) desatualizado(s) foram protegidos pela versão mais recente da nuvem.`
            : 'Seus dados locais e da nuvem estão 100% alinhados.',
          'success'
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message: unknown }).message)
          : 'Falha na sincronização';
      await refreshPendingCount();
      emitStatus({ phase: 'error', lastError: msg });
      if (!options.silent) {
        pushToast('Erro na sincronização', msg, 'warning');
      }
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

async function fetchCloudRows(sinceServerCursor?: string): Promise<CloudRecordRow[]> {
  const all: CloudRecordRow[] = [];
  const pageSize = 500;
  let from = 0;

  while (true) {
    let query = supabase
      .from('athenaeum_records')
      .select(
        'user_id, table_name, record_id, payload, client_updated_at, server_updated_at, deleted, device_id'
      )
      .order('server_updated_at', { ascending: true })
      .range(from, from + pageSize - 1);

    if (sinceServerCursor) {
      query = query.gt('server_updated_at', sinceServerCursor);
    }

    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as CloudRecordRow[];
    all.push(...rows);
    if (rows.length < pageSize) break;
    from += pageSize;
  }

  return all;
}

/**
 * Forces a full mirror download from the cloud, discarding any stale local pending changes.
 */
export async function forcePullFromCloud(): Promise<void> {
  await syncNow({ silent: false, forceFullPull: true });
}

export async function signInWithEmail(email: string, password: string): Promise<{ error?: string }> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return { error: error.message };
  await syncNow({ silent: false });
  return {};
}

export async function signUpWithEmail(email: string, password: string): Promise<{ error?: string; needsConfirm?: boolean }> {
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) return { error: error.message };
  if (data.session) {
    await syncNow({ silent: false });
    return {};
  }
  return { needsConfirm: true };
}

export async function signOutCloud(): Promise<void> {
  await supabase.auth.signOut();
  emitStatus({ phase: 'local_only', user: null, lastError: undefined });
  pushToast('Sessão na nuvem encerrada', 'O app continua funcionando 100% localmente.', 'info');
}

/**
 * Initializes Auth listener, mutation hooks, and wake-up pull triggers (focus / visibility / online).
 */
export function initCloudSync(): () => void {
  if (initialized) return () => {};
  initialized = true;

  setOnLocalMutation(() => {
    scheduleAutoSync();
  });

  // Restore initial state
  getOrCreateMeta().then(async (meta) => {
    const pendingCount = await refreshPendingCount();
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user ?? null;
    emitStatus({
      user,
      pendingCount,
      lastSyncedAt: meta.lastSyncedAt,
      cloudWinsCount: meta.cloudWinsCount || 0,
      phase: user ? (navigator.onLine ? 'idle' : 'offline') : 'local_only',
    });
    if (user && navigator.onLine) {
      void syncNow({ silent: true });
    }
  });

  const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = session?.user ?? null;
    if (user) {
      emitStatus({ user, phase: navigator.onLine ? 'idle' : 'offline' });
      void syncNow({ silent: true });
    } else {
      emitStatus({ user: null, phase: 'local_only' });
    }
  });

  // Always pull from cloud first when waking up an inactive tab or coming back online!
  const onWakeUp = () => {
    if (document.visibilityState === 'visible' && statusState.user && navigator.onLine) {
      void syncNow({ silent: true });
    }
  };
  const onOnline = () => {
    if (statusState.user) {
      void syncNow({ silent: true });
    }
  };
  const onOffline = () => {
    if (statusState.user) {
      emitStatus({ phase: 'offline' });
    }
  };

  window.addEventListener('focus', onWakeUp);
  document.addEventListener('visibilitychange', onWakeUp);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  return () => {
    initialized = false;
    setOnLocalMutation(null);
    authSub.subscription.unsubscribe();
    window.removeEventListener('focus', onWakeUp);
    document.removeEventListener('visibilitychange', onWakeUp);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
}
