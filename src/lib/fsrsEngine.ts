import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import type { ConfidenceLevel, FSRSCardSnapshot } from '../types/study';

export function createInitialFSRSSnapshot(dueDate: Date = new Date()): FSRSCardSnapshot {
  const empty = createEmptyCard(dueDate);
  return toSnapshot(empty);
}

export function toFSRSCard(snap: FSRSCardSnapshot): Card {
  return {
    due: new Date(snap.due),
    stability: snap.stability,
    difficulty: snap.difficulty,
    elapsed_days: snap.elapsed_days,
    scheduled_days: snap.scheduled_days,
    reps: snap.reps,
    lapses: snap.lapses,
    state: snap.state as State,
    last_review: snap.last_review ? new Date(snap.last_review) : undefined,
  };
}

export function toSnapshot(card: Card): FSRSCardSnapshot {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

export function getScheduler(requestRetention = 0.9) {
  const params = generatorParameters({
    request_retention: Math.min(0.97, Math.max(0.75, requestRetention)),
    enable_fuzz: true,
  });
  return fsrs(params);
}

export function previewFSRSGrades(
  snap: FSRSCardSnapshot,
  requestRetention = 0.9,
  now = new Date()
) {
  const scheduler = getScheduler(requestRetention);
  const card = toFSRSCard(snap);
  const recordLog = scheduler.repeat(card, now);

  const grades: { rating: 1 | 2 | 3 | 4; label: string; intervalText: string; snapshot: FSRSCardSnapshot; scheduledDays: number }[] = [
    { rating: 1, label: 'Errei', ...extractGrade(recordLog[Rating.Again], now) },
    { rating: 2, label: 'Difícil', ...extractGrade(recordLog[Rating.Hard], now) },
    { rating: 3, label: 'Bom', ...extractGrade(recordLog[Rating.Good], now) },
    { rating: 4, label: 'Fácil', ...extractGrade(recordLog[Rating.Easy], now) },
  ];

  return grades;
}

function extractGrade(item: { card: Card }, now: Date) {
  const snap = toSnapshot(item.card);
  const diffMs = item.card.due.getTime() - now.getTime();
  return {
    snapshot: snap,
    scheduledDays: item.card.scheduled_days,
    intervalText: formatInterval(diffMs),
  };
}

export function formatInterval(diffMs: number): string {
  const mins = Math.max(1, Math.round(diffMs / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d`;
  const months = +(days / 30).toFixed(1);
  if (months < 12) return `${months} m`;
  const years = +(days / 365).toFixed(1);
  return `${years} a`;
}

export function computeRetrievability(snap: FSRSCardSnapshot, now = new Date()): number {
  if (snap.state === State.New || snap.stability <= 0) return 0;
  const last = snap.last_review ? new Date(snap.last_review) : now;
  const elapsedDays = Math.max(0, (now.getTime() - last.getTime()) / 86400000);
  // FSRS power forgetting curve: R(t, S) = (1 + FACTOR * t / S)^DECAY
  const FACTOR = 19 / 81;
  const DECAY = -0.5;
  const r = Math.pow(1 + (FACTOR * elapsedDays) / snap.stability, DECAY);
  return Math.max(0, Math.min(1, r));
}

export function isCardDue(snap: FSRSCardSnapshot, now = new Date()): boolean {
  return new Date(snap.due).getTime() <= now.getTime();
}

/**
 * Calibration layer on top of FSRS:
 * When the learner declares HIGH confidence (3) and misses (Again = 1),
 * apply an extra stability penalty and bump difficulty to correct false mastery.
 */
export function applyCalibrationAdjustment(
  nextSnap: FSRSCardSnapshot,
  rating: 1 | 2 | 3 | 4,
  confidence?: ConfidenceLevel
): { snapshot: FSRSCardSnapshot; overconfidentMiss: boolean } {
  if (confidence === 3 && rating === 1) {
    return {
      overconfidentMiss: true,
      snapshot: {
        ...nextSnap,
        stability: Math.max(0.1, +(nextSnap.stability * 0.7).toFixed(3)),
        difficulty: Math.min(10, +(nextSnap.difficulty + 0.6).toFixed(3)),
      },
    };
  }
  return { snapshot: nextSnap, overconfidentMiss: false };
}

export { Rating, State };
export type { Grade };
