import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Cloud,
  CloudDownload,
  Database,
  Download,
  FileDown,
  LogOut,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, runWithoutSyncTracking } from '../db/database';
import { ensureSeedData } from '../db/seed';
import {
  getNotificationPermission,
  pushToast,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
} from '../lib/notifications';
import {
  forcePullFromCloud,
  getSyncStatus,
  signOutCloud,
  subscribeSyncStatus,
  syncNow,
  type SyncStatusState,
} from '../lib/syncEngine';
import { downloadTextFile, toDateKey } from '../lib/utils';

export const SettingsView: React.FC = () => {
  const settings = useLiveQuery(() => db.settings.get('default'), []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [syncState, setSyncState] = useState<SyncStatusState>(getSyncStatus());
  const [confirmWipeAll, setConfirmWipeAll] = useState(false);

  useEffect(() => {
    return subscribeSyncStatus(setSyncState);
  }, []);

  if (!settings) return null;

  const perm = getNotificationPermission();

  const update = (patch: Partial<typeof settings>) => {
    db.settings.update('default', patch);
  };

  const handleExportJSON = async () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      subjects: await db.subjects.toArray(),
      topics: await db.topics.toArray(),
      notes: await db.notes.toArray(),
      readings: await db.readings.toArray(),
      questions: await db.questions.toArray(),
      flashcards: await db.flashcards.toArray(),
      reviewLogs: await db.reviewLogs.toArray(),
      scheduleBlocks: await db.scheduleBlocks.toArray(),
      studySessions: await db.studySessions.toArray(),
      guidedSessions: await db.guidedSessions.toArray(),
      gaps: await db.gaps.toArray(),
      ritualLogs: await db.ritualLogs.toArray(),
      settings: await db.settings.toArray(),
    };
    downloadTextFile(
      `athenaeum-backup-${toDateKey()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    pushToast('Backup JSON completo exportado!', 'Seus dados 100% sob seu controle.', 'success');
  };

  const handleImportJSON = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      await db.transaction(
        'rw',
        [
          db.subjects,
          db.topics,
          db.notes,
          db.readings,
          db.questions,
          db.flashcards,
          db.reviewLogs,
          db.scheduleBlocks,
          db.studySessions,
          db.guidedSessions,
          db.gaps,
          db.ritualLogs,
        ],
        async () => {
          if (Array.isArray(data.subjects)) {
            await db.subjects.clear();
            await db.subjects.bulkPut(data.subjects);
          }
          if (Array.isArray(data.topics)) {
            await db.topics.clear();
            await db.topics.bulkPut(data.topics);
          }
          if (Array.isArray(data.notes)) {
            await db.notes.clear();
            await db.notes.bulkPut(data.notes);
          }
          if (Array.isArray(data.readings)) {
            await db.readings.clear();
            await db.readings.bulkPut(data.readings);
          }
          if (Array.isArray(data.questions)) {
            await db.questions.clear();
            await db.questions.bulkPut(data.questions);
          }
          if (Array.isArray(data.flashcards)) {
            await db.flashcards.clear();
            await db.flashcards.bulkPut(data.flashcards);
          }
          if (Array.isArray(data.reviewLogs)) {
            await db.reviewLogs.clear();
            await db.reviewLogs.bulkPut(data.reviewLogs);
          }
          if (Array.isArray(data.scheduleBlocks)) {
            await db.scheduleBlocks.clear();
            await db.scheduleBlocks.bulkPut(data.scheduleBlocks);
          }
          if (Array.isArray(data.studySessions)) {
            await db.studySessions.clear();
            await db.studySessions.bulkPut(data.studySessions);
          }
          if (Array.isArray(data.guidedSessions)) {
            await db.guidedSessions.clear();
            await db.guidedSessions.bulkPut(data.guidedSessions);
          }
          if (Array.isArray(data.gaps)) {
            await db.gaps.clear();
            await db.gaps.bulkPut(data.gaps);
          }
          if (Array.isArray(data.ritualLogs)) {
            await db.ritualLogs.clear();
            await db.ritualLogs.bulkPut(data.ritualLogs);
          }
        }
      );
      pushToast('Backup restaurado com sucesso!', undefined, 'success');
    } catch {
      pushToast('Erro ao importar arquivo JSON', 'Verifique se o arquivo é um backup válido do Athenaeum.', 'warning');
    }
  };

  const handleExportAllMarkdown = async () => {
    const notes = await db.notes.toArray();
    const combined = notes
      .map(
        (n) =>
          `<!-- === ${n.title} (${n.type} / ${n.maturity}) === -->\n${n.content}\n\n---\n`
      )
      .join('\n');
    downloadTextFile(`athenaeum-cofre-markdown-${toDateKey()}.md`, combined, 'text/markdown;charset=utf-8');
    pushToast('Todas as notas exportadas em Markdown!', undefined, 'success');
  };

  const handleStartFromScratch = async () => {
    const tablesToClear = [
      db.subjects,
      db.topics,
      db.notes,
      db.readings,
      db.questions,
      db.flashcards,
      db.reviewLogs,
      db.scheduleBlocks,
      db.studySessions,
      db.guidedSessions,
      db.gaps,
      db.ritualLogs,
    ];
    // Delete record-by-record so Dexie hooks record tombstones and sync deletions to Supabase cleanly!
    for (const tbl of tablesToClear) {
      const keys = await tbl.toCollection().primaryKeys();
      for (const k of keys) {
        await tbl.delete(String(k));
      }
    }
    await db.settings.update('default', { demoSeedCompleted: true });
    setConfirmWipeAll(false);
    pushToast(
      'Base limpa com sucesso!',
      'Todos os exemplos foram removidos e não serão recriados ao recarregar.',
      'success'
    );
  };

  const handleResetDemo = async () => {
    await runWithoutSyncTracking(async () => {
      await db.transaction(
        'rw',
        [
          db.subjects,
          db.topics,
          db.notes,
          db.readings,
          db.questions,
          db.flashcards,
          db.reviewLogs,
          db.scheduleBlocks,
          db.studySessions,
          db.guidedSessions,
          db.gaps,
          db.ritualLogs,
          db.syncLedger,
        ],
        async () => {
          await db.subjects.clear();
          await db.topics.clear();
          await db.notes.clear();
          await db.readings.clear();
          await db.questions.clear();
          await db.flashcards.clear();
          await db.reviewLogs.clear();
          await db.scheduleBlocks.clear();
          await db.studySessions.clear();
          await db.guidedSessions.clear();
          await db.gaps.clear();
          await db.ritualLogs.clear();
          await db.syncLedger.clear();
        }
      );
      await db.settings.update('default', { demoSeedCompleted: false });
      await ensureSeedData();
    });
    pushToast('Base local restaurada para os exemplos iniciais!', 'Seus dados na nuvem permanecem intactos.', 'info');
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          <Settings className="h-6 w-6 text-[var(--accent)]" />
          Configurações, Notificações & Propriedade dos Dados
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Seus dados vivem 100% localmente no IndexedDB do navegador, com backup completo em JSON e Markdown compatível com Obsidian.
        </p>
      </div>

      {/* Supabase Cloud-First Sync */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Sincronização em Nuvem (Supabase · Cloud-First)
            </h2>
          </div>
          <span
            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
              syncState.user
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
            }`}
          >
            {syncState.user ? `Conectado: ${syncState.user.email}` : 'Somente Local (use o botão Nuvem no topo)'}
          </span>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-[var(--text-secondary)]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            Prioridade absoluta à nuvem: toda sincronização executa <strong>Pull antes de Push</strong>,
            os dados demo de dispositivos novos nunca sobem por cima da sua conta e a função SQL no
            Supabase rejeita qualquer alteração com timestamp mais antigo que a versão da nuvem.
          </span>
        </div>

        {syncState.user && (
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              disabled={syncState.phase === 'syncing'}
              onClick={() => syncNow({ silent: false })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncState.phase === 'syncing' ? 'animate-spin' : ''}`} />
              Sincronizar Agora ({syncState.pendingCount} pendente{syncState.pendingCount === 1 ? '' : 's'})
            </button>
            <button
              type="button"
              disabled={syncState.phase === 'syncing'}
              onClick={() => forcePullFromCloud()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 font-semibold text-[var(--text-primary)] hover:border-emerald-500 cursor-pointer"
            >
              <CloudDownload className="h-3.5 w-3.5 text-emerald-400" />
              Baixar Tudo da Nuvem (Descartar Local)
            </button>
            <button
              type="button"
              onClick={() => signOutCloud()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 font-semibold text-rose-400 hover:bg-rose-500/20 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair
            </button>
          </div>
        )}
      </section>

      {/* Browser Notifications */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Notificações do Navegador & Motor de Continuidade
            </h2>
          </div>
          <span
            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
              perm === 'granted'
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            Status: {perm === 'granted' ? 'Permitido' : perm === 'denied' ? 'Bloqueado' : 'Pendente'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => requestBrowserNotificationPermission()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <BellRing className="h-4 w-4" />
            Solicitar / Ativar Notificações
          </button>
          <button
            type="button"
            onClick={() =>
              sendBrowserNotification(
                'Teste do Athenaeum',
                'Lembrete funcionando! Você será avisado sobre revisões FSRS, blocos do calendário e rascunhos parados.'
              )
            }
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
          >
            Disparar Notificação de Teste
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3 text-xs">
          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Horário do Lembrete Diário FSRS
            </span>
            <input
              type="time"
              value={settings.dailyReviewReminderTime}
              onChange={(e) => update({ dailyReviewReminderTime: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
          </label>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Alertar rascunho parado após (dias)
            </span>
            <input
              type="number"
              min={1}
              max={30}
              value={settings.staleDraftDays}
              onChange={(e) => update({ staleDraftDays: Math.max(1, Number(e.target.value)) })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
          </label>

          <label className="flex items-center gap-2.5 self-end pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => update({ soundEnabled: e.target.checked })}
              className="h-4 w-4 accent-indigo-500"
            />
            <span className="font-semibold text-[var(--text-primary)]">
              Som suave em alertas & Pomodoro
            </span>
          </label>
        </div>
      </section>

      {/* FSRS & Focus Parameters */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Parâmetros Cognitivos (FSRS & Pomodoro)
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span className="font-semibold text-[var(--text-secondary)]">
                Retenção Alvo FSRS
              </span>
              <span className="font-mono-code font-bold text-violet-400">
                {Math.round(settings.targetRetention * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.8}
              max={0.96}
              step={0.01}
              value={settings.targetRetention}
              onChange={(e) => update({ targetRetention: Number(e.target.value) })}
              className="w-full accent-violet-500 cursor-pointer"
            />
            <p className="text-[11px] text-[var(--text-muted)]">
              90% é o equilíbrio ideal recomendado pela ciência do FSRS (menos revisões por dia).
            </p>
          </div>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Meta Diária de Foco Líquido (minutos)
            </span>
            <input
              type="number"
              min={15}
              max={720}
              step={15}
              value={settings.dailyGoalMin}
              onChange={(e) => update({ dailyGoalMin: Math.max(15, Number(e.target.value)) })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
          </label>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Ciclo Pomodoro — Foco (min)
            </span>
            <input
              type="number"
              min={10}
              max={120}
              value={settings.pomodoroWorkMin}
              onChange={(e) => update({ pomodoroWorkMin: Math.max(10, Number(e.target.value)) })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
          </label>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Ciclo Pomodoro — Pausa (min)
            </span>
            <input
              type="number"
              min={3}
              max={45}
              value={settings.pomodoroBreakMin}
              onChange={(e) => update({ pomodoroBreakMin: Math.max(3, Number(e.target.value)) })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
          </label>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              WIP Limit de Notas Ativas (Sementes/Rascunhos)
            </span>
            <input
              type="number"
              min={1}
              max={30}
              value={settings.wipLimit ?? 5}
              onChange={(e) => update({ wipLimit: Math.max(1, Number(e.target.value)) })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            />
          </label>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-secondary)]">
              Energia do Dia (Adaptação da Fila)
            </span>
            <select
              value={settings.energyLevel ?? 'normal'}
              onChange={(e) =>
                update({ energyLevel: e.target.value as 'light' | 'normal' | 'deep' })
              }
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            >
              <option value="light">Modo Leve (revisões curtas e essenciais)</option>
              <option value="normal">Modo Normal (equilibrado)</option>
              <option value="deep">Modo Profundo (30/40/30 + intercalação completa)</option>
            </select>
          </label>
        </div>
      </section>

      {/* Data Ownership & Export */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Backup, Importação & Exportação Local-First
          </h2>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleExportJSON}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Exportar Backup Completo (.json)
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            Restaurar Backup (.json)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJSON}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleExportAllMarkdown}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <FileDown className="h-4 w-4" />
            Exportar Cofre de Notas (.md)
          </button>

          {!confirmWipeAll ? (
            <button
              type="button"
              onClick={() => setConfirmWipeAll(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/20 cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              Limpar Tudo (Começar do Zero)
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-xl border border-rose-500 bg-rose-500/15 px-3 py-1.5 text-xs">
              <span className="font-semibold text-rose-400">Apagar todos os dados?</span>
              <button
                type="button"
                onClick={handleStartFromScratch}
                className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-500 cursor-pointer"
              >
                Sim, zerar
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipeAll(false)}
                className="rounded-lg px-2 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            Restaurar Dados de Exemplo
          </button>
        </div>
      </section>
    </div>
  );
};
