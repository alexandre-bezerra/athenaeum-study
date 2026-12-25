import { db } from '../db/database';
import { isCardDue } from './fsrsEngine';
import { daysBetween, playChime, toDateKey } from './utils';

export type InAppToast = {
  id: string;
  title: string;
  body?: string;
  kind?: 'info' | 'success' | 'warning';
  actionLabel?: string;
  onAction?: () => void;
};

let toastListener: ((toast: InAppToast) => void) | null = null;

export function registerToastListener(fn: (toast: InAppToast) => void) {
  toastListener = fn;
  return () => {
    if (toastListener === fn) toastListener = null;
  };
}

export function pushToast(
  title: string,
  body?: string,
  kind: 'info' | 'success' | 'warning' = 'info',
  actionLabel?: string,
  onAction?: () => void
) {
  toastListener?.({
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    body,
    kind,
    actionLabel,
    onAction,
  });
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    void reg.update();
    return reg;
  } catch {
    return null;
  }
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  const result = await Notification.requestPermission();
  if (result === 'granted') {
    await db.settings.update('default', { notificationsEnabled: true });
    await sendBrowserNotification(
      'Athenaeum — Notificações Ativas',
      'Você receberá lembretes de blocos do calendário, revisões FSRS e rascunhos pendentes.',
      { route: 'dashboard' }
    );
  }
  return result;
}

export async function sendBrowserNotification(
  title: string,
  body: string,
  data: Record<string, unknown> = {}
) {
  const settings = await db.settings.get('default');
  if (settings?.soundEnabled) {
    playChime();
  }

  // Always show an in-app toast as well so the user never misses it while focused
  pushToast(title, body, 'info');

  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg && reg.showNotification) {
      await reg.showNotification(title, {
        body,
        icon: './icon.svg',
        badge: './icon.svg',
        data,
      });
      return;
    }
  } catch {
    // Fallback to direct Notification API
  }

  try {
    new Notification(title, { body, icon: './icon.svg' });
  } catch {
    // ignore
  }
}

/**
 * Periodic check (runs every 30s) for:
 * 1. Upcoming ScheduleBlocks for today
 * 2. Daily FSRS review reminder at configured HH:MM
 * 3. Stale drafts / unfinished proofs reminder once per day
 */
export async function runReminderTick() {
  const settings = await db.settings.get('default');
  if (!settings) return;

  const now = new Date();
  const todayKey = toDateKey(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  // 1. Check today's scheduled blocks
  const todayBlocks = await db.scheduleBlocks.where('date').equals(todayKey).toArray();
  for (const block of todayBlocks) {
    if (block.completed || block.notified) continue;
    const [hh, mm] = block.startTime.split(':').map(Number);
    const blockStartMin = hh * 60 + mm;
    const triggerMin = blockStartMin - (block.notifyMinutesBefore ?? 10);

    if (currentMinutes >= triggerMin && currentMinutes <= blockStartMin + 5) {
      await db.scheduleBlocks.update(block.id, { notified: true });
      const diff = blockStartMin - currentMinutes;
      const timing = diff > 0 ? `em ${diff} min (${block.startTime})` : `agora (${block.startTime})`;
      await sendBrowserNotification(
        `Estudo agendado ${timing}`,
        block.title,
        { route: 'calendar', blockId: block.id }
      );
    }
  }

  // 2. Daily FSRS reminder
  if (settings.notificationsEnabled && settings.lastDailyReminderDate !== todayKey) {
    const [rH, rM] = (settings.dailyReviewReminderTime || '09:00').split(':').map(Number);
    if (currentMinutes >= rH * 60 + rM) {
      const cards = await db.flashcards.toArray();
      const dueCount = cards.filter((c) => !c.suspended && isCardDue(c.fsrs, now)).length;
      if (dueCount > 0) {
        await db.settings.update('default', { lastDailyReminderDate: todayKey });
        await sendBrowserNotification(
          `Revisões FSRS de Hoje (${dueCount} cards)`,
          `Você tem ${dueCount} flashcard${dueCount > 1 ? 's' : ''} aguardando revisão para manter sua retenção em ${Math.round(
            settings.targetRetention * 100
          )}%.`,
          { route: 'flashcards' }
        );
      }
    }
  }

  // 3. Stale draft reminder (once per day after 11:00)
  if (settings.notificationsEnabled && settings.lastStaleReminderDate !== todayKey && currentMinutes >= 11 * 60) {
    const notes = await db.notes.toArray();
    const stale = notes.filter(
      (n) =>
        (n.maturity === 'draft' || n.maturity === 'in_progress') &&
        daysBetween(n.updatedAt, now) >= (settings.staleDraftDays || 3)
    );
    if (stale.length > 0) {
      await db.settings.update('default', { lastStaleReminderDate: todayKey });
      await sendBrowserNotification(
        'Lembrete de Continuidade',
        `Você tem ${stale.length} rascunho${stale.length > 1 ? 's' : ''} parado${
          stale.length > 1 ? 's' : ''
        } há mais de ${settings.staleDraftDays} dias — ex.: "${stale[0].title}".`,
        { route: 'studio', noteId: stale[0].id }
      );
    }
  }
}
