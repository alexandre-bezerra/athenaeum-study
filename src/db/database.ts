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

    // Version 2: 100% additive & backwards-compatible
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
  }
}

export const db = new AthenaeumDB();
