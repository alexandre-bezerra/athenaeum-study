import type { ScheduleBlock } from '../types/study';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function toDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function daysBetween(isoA: string, dateB: Date = new Date()): number {
  const a = new Date(isoA).getTime();
  const b = dateB.getTime();
  return Math.max(0, Math.floor((b - a) / 86400000));
}

export function formatRelativeDays(iso: string): string {
  const d = daysBetween(iso);
  if (d === 0) return 'hoje';
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  const months = Math.floor(d / 30);
  return months === 1 ? 'há 1 mês' : `há ${months} meses`;
}

export function formatShortDate(isoOrKey: string): string {
  const date = isoOrKey.length === 10 ? new Date(`${isoOrKey}T12:00:00`) : new Date(isoOrKey);
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function formatMinutes(mins: number): string {
  if (mins < 60) return `${mins}min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generates an RFC 5545 .ics calendar file from ScheduleBlocks.
 */
export function generateICS(blocks: ScheduleBlock[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Athenaeum Study OS//PT-BR',
    'CALSCALE:GREGORIAN',
  ];

  for (const b of blocks) {
    const [y, m, d] = b.date.split('-').map(Number);
    const [hh, mm] = b.startTime.split(':').map(Number);
    const start = new Date(y, m - 1, d, hh, mm, 0);
    const end = new Date(start.getTime() + b.durationMin * 60000);

    const fmt = (dt: Date) =>
      `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(
        dt.getDate()
      ).padStart(2, '0')}T${String(dt.getHours()).padStart(2, '0')}${String(
        dt.getMinutes()
      ).padStart(2, '0')}00`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${b.id}@athenaeum.local`);
    lines.push(`DTSTART:${fmt(start)}`);
    lines.push(`DTEND:${fmt(end)}`);
    lines.push(`SUMMARY:[Athenaeum] ${b.title.replace(/\n/g, ' ')}`);
    if (b.notes) {
      lines.push(`DESCRIPTION:${b.notes.replace(/\n/g, '\\n')}`);
    }
    if (b.notifyMinutesBefore > 0) {
      lines.push('BEGIN:VALARM');
      lines.push(`TRIGGER:-PT${b.notifyMinutesBefore}M`);
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:Lembrete de estudo: ${b.title}`);
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18); // A5
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.56);
  } catch {
    // ignore audio restrictions
  }
}
