export type RouteId =
  | 'dashboard'
  | 'session'
  | 'studio'
  | 'graph'
  | 'flashcards'
  | 'questions'
  | 'readings'
  | 'calendar'
  | 'retrospective'
  | 'rituals'
  | 'manual'
  | 'settings';

export type EnergyLevel = 'light' | 'normal' | 'deep';
export type ConfidenceLevel = 1 | 2 | 3; // 1 = Baixa, 2 = Média, 3 = Alta
export type PipelineStage = 'seed' | 'connected' | 'tested' | 'artifact' | 'published';

export interface NoteProvenance {
  sources: string[];
  sessionId?: string;
  repoOrDataUrl?: string;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  color: string;
  description: string;
  targetHoursPerWeek: number;
  createdAt: string;
}

export interface Topic {
  id: string;
  subjectId: string;
  name: string;
  importance: 1 | 2 | 3 | 4 | 5;
  lastStudiedAt?: string;
  manualConfidence?: number; // 0..100 fallback when no cards/questions yet
  prerequisiteTopicIds?: string[];
}

export type NoteType = 'note' | 'article' | 'proof' | 'summary' | 'draft';
export type NoteMaturity = 'draft' | 'in_progress' | 'evergreen' | 'completed';

export interface Note {
  id: string;
  title: string;
  content: string;
  type: NoteType;
  maturity: NoteMaturity;
  pipelineStage?: PipelineStage;
  provenance?: NoteProvenance;
  subjectId?: string;
  topicId?: string;
  readingId?: string;
  tags: string[];
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
}

export type ReadingKind = 'book' | 'paper' | 'article' | 'course' | 'video';
export type ReadingStatus = 'queue' | 'reading' | 'paused' | 'completed';

export interface ReadingHighlight {
  id: string;
  text: string;
  location: string;
  comment?: string;
  createdAt: string;
  linkedNoteId?: string;
  linkedCardId?: string;
}

export interface Reading {
  id: string;
  title: string;
  author: string;
  kind: ReadingKind;
  status: ReadingStatus;
  subjectId?: string;
  subjectIds?: string[];
  totalUnits: number;
  currentUnit: number;
  unitLabel: string; // 'págs', 'capítulos', 'min', '%'
  incrementalQueue: boolean;
  nextIncrementalDate?: string;
  url?: string;
  doi?: string;
  year?: number;
  rating?: number;
  highlights: ReadingHighlight[];
  createdAt: string;
  updatedAt: string;
}

export type QuestionFormat = 'multiple_choice' | 'true_false' | 'open_latex';
export type ErrorRootCause =
  | 'knowledge_gap'
  | 'reading_error'
  | 'distractor_trap'
  | 'calculation_error'
  | 'none';

export interface QuestionOption {
  key: string;
  text: string;
}

export interface QuestionAttempt {
  id: string;
  date: string;
  userAnswer: string;
  isCorrect: boolean;
  timeSpentSec: number;
  confidence?: ConfidenceLevel;
  rootCause?: ErrorRootCause;
  takeaway?: string;
}

export interface Question {
  id: string;
  prompt: string;
  format: QuestionFormat;
  options?: QuestionOption[];
  correctAnswer: string;
  solution: string;
  subjectId: string;
  topicId?: string;
  source: string;
  year?: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  inErrorNotebook: boolean;
  flagged: boolean;
  attempts: QuestionAttempt[];
  linkedNoteId?: string;
  createdAt: string;
  updatedAt: string;
}

export type FlashcardKind = 'basic' | 'cloze' | 'proof_steps' | 'question_derived';

export interface FSRSCardSnapshot {
  due: string; // ISO
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  state: number; // 0 New, 1 Learning, 2 Review, 3 Relearning
  last_review?: string;
}

export interface Flashcard {
  id: string;
  kind: FlashcardKind;
  front: string;
  back: string;
  steps?: string[]; // For proof_steps cards
  subjectId?: string;
  topicId?: string;
  sourceNoteId?: string;
  sourceQuestionId?: string;
  sourceReadingId?: string;
  tags: string[];
  fsrs: FSRSCardSnapshot;
  suspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewLogEntry {
  id: string;
  cardId: string;
  subjectId?: string;
  rating: 1 | 2 | 3 | 4;
  confidence?: ConfidenceLevel;
  overconfidentMiss?: boolean;
  reviewedAt: string;
  scheduledDays: number;
}

export type ScheduleBlockKind =
  | 'study'
  | 'review'
  | 'reading'
  | 'writing'
  | 'questions'
  | 'exam';

export interface ScheduleBlock {
  id: string;
  title: string;
  kind: ScheduleBlockKind;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMin: number;
  subjectId?: string;
  linkedNoteId?: string;
  linkedReadingId?: string;
  completed: boolean;
  notifyMinutesBefore: number;
  notified?: boolean;
  notes?: string;
}

export interface StudySession {
  id: string;
  subjectId?: string;
  topicId?: string;
  linkedNoteId?: string;
  linkedReadingId?: string;
  mode: 'pomodoro' | 'stopwatch' | 'manual';
  durationMin: number;
  startedAt: string;
  endedAt: string;
  label?: string;
}

export interface AppSettings {
  id: 'default';
  theme: 'dark' | 'light';
  targetRetention: number; // 0.80 - 0.97
  dailyGoalMin: number;
  pomodoroWorkMin: number;
  pomodoroBreakMin: number;
  notificationsEnabled: boolean;
  dailyReviewReminderTime: string; // HH:MM
  staleDraftDays: number;
  soundEnabled: boolean;
  lastDailyReminderDate?: string;
  lastStaleReminderDate?: string;
  energyLevel?: EnergyLevel;
  wipLimit?: number;
  demoSeedCompleted?: boolean;
}

export type GuidedSessionPhase =
  | 'planned'
  | 'input'
  | 'processing'
  | 'test_schedule'
  | 'completed'
  | 'aborted';

export interface GuidedSessionInterruption {
  at: string;
  reason: 'phone' | 'notification' | 'fatigue' | 'context_switch';
}

export interface GuidedSessionOutput {
  kind: 'note' | 'flashcard' | 'gap' | 'recall_summary';
  title: string;
  refId?: string;
  createdAt: string;
}

export interface GuidedSession {
  id: string;
  title: string;
  subjectId?: string;
  topicId?: string;
  phase: GuidedSessionPhase;
  plannedTotalMin: number;
  targetQuestions: string[];
  acceptanceCriteria?: string;
  interruptions: GuidedSessionInterruption[];
  diffuseBreakCount: number;
  outputs: GuidedSessionOutput[];
  abortReason?: string;
  startedAt: string;
  firstOutputAt?: string;
  endedAt?: string;
  actualDurationMin: number;
}

export type FeynmanGapCause =
  | 'concept'
  | 'calculation'
  | 'reading'
  | 'implicit_premise';

export interface FeynmanGap {
  id: string;
  title: string;
  cause: FeynmanGapCause;
  feynmanAttempt: string;
  clarification?: string;
  subjectId?: string;
  topicId?: string;
  sourceNoteId?: string;
  sourceReadingId?: string;
  sourceSessionId?: string;
  resolved: boolean;
  linkedCardId?: string;
  createdAt: string;
  updatedAt: string;
}

export type RitualKind = 'daily_triage' | 'session_close' | 'weekly_calibration' | 'monthly_transfer';

export interface RitualLog {
  id: string;
  kind: RitualKind;
  completedAt: string;
  notes?: string;
  itemsProcessed: number;
}
