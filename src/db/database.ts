import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  FeynmanGap,
  Flashcard,
  GuidedSession,
  Note,
  Question,
  Reading,
  ReviewLogEntry,
  RitualLog,
  ScheduleBlock,
  StudySession,
  Subject,
  Topic,
} from '../types/study';

export const SYNCED_TABLES = [
  'subjects',
  'topics',
  'notes',
  'readings',
  'questions',
  'flashcards',
  'reviewLogs',
  'scheduleBlocks',
  'studySessions',
  'settings',
  'guidedSessions',
  'gaps',
  'ritualLogs',
] as const;

export type SyncedTableName = (typeof SYNCED_TABLES)[number];

export interface SyncLedgerEntry {
  key: string; // `${tableName}:${recordId}`
  tableName: SyncedTableName;
  recordId: string;
  localModifiedAt: string; // ISO timestamp
  deleted: boolean;
  dirty: 0 | 1;
}

export interface SyncMetaRecord {
  id: 'default';
  deviceId: string;
  userId?: string;
  lastServerCursor?: string;
  lastSyncedAt?: string;
  cloudWinsCount: number;
}

let syncTrackingDepth = 0;
let onLocalMutationCallback: (() => void) | null = null;

export function setOnLocalMutation(cb: (() => void) | null) {
  onLocalMutationCallback = cb;
}

export function isSyncTrackingSuspended(): boolean {
  return syncTrackingDepth > 0;
}

/**
 * Runs DB operations without marking them as dirty user edits
 * (used during demo seeding and when applying remote cloud changes).
 */
export async function runWithoutSyncTracking<T>(fn: () => Promise<T>): Promise<T> {
  syncTrackingDepth++;
  try {
    return await fn();
  } finally {
    syncTrackingDepth = Math.max(0, syncTrackingDepth - 1);
  }
}

function recordDirtyMutation(
  tableName: SyncedTableName,
  recordId: string,
  deleted: boolean
) {
  if (!recordId || isSyncTrackingSuspended()) return;
  const nowIso = new Date().toISOString();
  const key = `${tableName}:${recordId}`;
  // Run outside current Dexie hook transaction so it never deadlocks or requires syncLedger in caller tx
  queueMicrotask(() => {
    db.syncLedger
      .put({
        key,
        tableName,
        recordId,
        localModifiedAt: nowIso,
        deleted,
        dirty: 1,
      })
      .then(() => {
        onLocalMutationCallback?.();
      })
      .catch(() => {
        // ignore if DB closing
      });
  });
}

export class AthenaeumDB extends Dexie {
  subjects!: Table<Subject, string>;
  topics!: Table<Topic, string>;
  notes!: Table<Note, string>;
  readings!: Table<Reading, string>;
  questions!: Table<Question, string>;
  flashcards!: Table<Flashcard, string>;
  reviewLogs!: Table<ReviewLogEntry, string>;
  scheduleBlocks!: Table<ScheduleBlock, string>;
  studySessions!: Table<StudySession, string>;
  settings!: Table<AppSettings, string>;
  // v2 additive cognitive engine tables
  guidedSessions!: Table<GuidedSession, string>;
  gaps!: Table<FeynmanGap, string>;
  ritualLogs!: Table<RitualLog, string>;
  // v3 additive Cloud-First Sync tracking tables
  syncLedger!: Table<SyncLedgerEntry, string>;
  syncMeta!: Table<SyncMetaRecord, string>;

  constructor() {
    super('AthenaeumStudyDB');
    this.version(1).stores({
      subjects: 'id, name, code',
      topics: 'id, subjectId, name',
      notes: 'id, title, type, maturity, subjectId, topicId, readingId, updatedAt, lastOpenedAt',
      readings: 'id, title, kind, status, subjectId, incrementalQueue, updatedAt',
      questions: 'id, subjectId, topicId, format, difficulty, inErrorNotebook, flagged, updatedAt',
      flashcards: 'id, kind, subjectId, topicId, sourceNoteId, sourceQuestionId, suspended',
      reviewLogs: 'id, cardId, subjectId, reviewedAt',
      scheduleBlocks: 'id, date, kind, subjectId, completed',
      studySessions: 'id, subjectId, startedAt',
      settings: 'id',
    });

    this.version(2).stores({
      subjects: 'id, name, code',
      topics: 'id, subjectId, name',
      notes: 'id, title, type, maturity, pipelineStage, subjectId, topicId, readingId, updatedAt, lastOpenedAt',
      readings: 'id, title, kind, status, subjectId, incrementalQueue, updatedAt',
      questions: 'id, subjectId, topicId, format, difficulty, inErrorNotebook, flagged, updatedAt',
      flashcards: 'id, kind, subjectId, topicId, sourceNoteId, sourceQuestionId, suspended',
      reviewLogs: 'id, cardId, subjectId, reviewedAt',
      scheduleBlocks: 'id, date, kind, subjectId, completed',
      studySessions: 'id, subjectId, startedAt',
      settings: 'id',
      guidedSessions: 'id, subjectId, topicId, phase, startedAt',
      gaps: 'id, subjectId, topicId, cause, resolved, createdAt',
      ritualLogs: 'id, kind, completedAt',
    });

    // Version 3: Per-record dirty ledger & monotonic server sync cursor
    this.version(3).stores({
      subjects: 'id, name, code',
      topics: 'id, subjectId, name',
      notes: 'id, title, type, maturity, pipelineStage, subjectId, topicId, readingId, updatedAt, lastOpenedAt',
      readings: 'id, title, kind, status, subjectId, incrementalQueue, updatedAt',
      questions: 'id, subjectId, topicId, format, difficulty, inErrorNotebook, flagged, updatedAt',
      flashcards: 'id, kind, subjectId, topicId, sourceNoteId, sourceQuestionId, suspended',
      reviewLogs: 'id, cardId, subjectId, reviewedAt',
      scheduleBlocks: 'id, date, kind, subjectId, completed',
      studySessions: 'id, subjectId, startedAt',
      settings: 'id',
      guidedSessions: 'id, subjectId, topicId, phase, startedAt',
      gaps: 'id, subjectId, topicId, cause, resolved, createdAt',
      ritualLogs: 'id, kind, completedAt',
      syncLedger: 'key, tableName, dirty, localModifiedAt',
      syncMeta: 'id',
    });

    // Attach automatic mutation tracking hooks to all synced tables
    for (const tableName of SYNCED_TABLES) {
      const table = this.table(tableName);
      table.hook('creating', function (primKey, obj) {
        const id = String(primKey ?? (obj as { id?: string })?.id ?? '');
        if (id) recordDirtyMutation(tableName, id, false);
      });
      table.hook('updating', function (_mods, primKey) {
        const id = String(primKey ?? '');
        if (id) recordDirtyMutation(tableName, id, false);
      });
      table.hook('deleting', function (primKey) {
        const id = String(primKey ?? '');
        if (id) recordDirtyMutation(tableName, id, true);
      });
    }
  }
}

export const db = new AthenaeumDB();
