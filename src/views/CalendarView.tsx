import React, { useMemo, useState } from 'react';
import {
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { pushToast } from '../lib/notifications';
import { addDays, downloadTextFile, generateICS, toDateKey, uid } from '../lib/utils';
import type { RouteId, ScheduleBlock, ScheduleBlockKind } from '../types/study';

interface CalendarViewProps {
  onNavigate: (route: RouteId, payload?: { noteId?: string; readingId?: string }) => void;
}

const KIND_LABELS: Record<ScheduleBlockKind, string> = {
  study: 'Estudo Teórico',
  review: 'Revisão FSRS',
  reading: 'Leitura',
  writing: 'Escrita / Prova',
  questions: 'Questões',
  exam: 'Simulado / Prova',
};

export const CalendarView: React.FC<CalendarViewProps> = ({ onNavigate }) => {
  const blocks = useLiveQuery(() => db.scheduleBlocks.toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const readings = useLiveQuery(() => db.readings.toArray(), []) ?? [];
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];

  const [viewMode, setViewMode] = useState<'week' | 'day' | 'month'>('week');
  const [anchorDate, setAnchorDate] = useState<Date>(new Date());
  const [showAdd, setShowAdd] = useState(false);

  // Add form state
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ScheduleBlockKind>('study');
  const [dateKey, setDateKey] = useState(toDateKey());
  const [startTime, setStartTime] = useState('14:00');
  const [durationMin, setDurationMin] = useState(50);
  const [subjectId, setSubjectId] = useState('');
  const [linkedNoteId, setLinkedNoteId] = useState('');
  const [linkedReadingId, setLinkedReadingId] = useState('');
  const [notifyMin, setNotifyMin] = useState(10);
  const [notesText, setNotesText] = useState('');

  const todayKey = toDateKey();
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Projected FSRS cards per dateKey
  const fsrsCountByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of flashcards) {
      if (c.suspended) continue;
      const dueKey = toDateKey(new Date(c.fsrs.due));
      const effectiveKey = dueKey < todayKey ? todayKey : dueKey;
      map.set(effectiveKey, (map.get(effectiveKey) || 0) + 1);
    }
    return map;
  }, [flashcards, todayKey]);

  const blocksByDate = useMemo(() => {
    const map = new Map<string, ScheduleBlock[]>();
    for (const b of blocks) {
      const list = map.get(b.date) || [];
      list.push(b);
      map.set(b.date, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [blocks]);

  // Visible dates depending on viewMode
  const visibleDays = useMemo(() => {
    if (viewMode === 'day') return [anchorDate];

    if (viewMode === 'week') {
      const dow = anchorDate.getDay(); // 0 Sun .. 6 Sat
      const mondayOffset = dow === 0 ? -6 : 1 - dow;
      const monday = addDays(anchorDate, mondayOffset);
      return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    }

    // Month grid (35 or 42 days starting on Monday)
    const firstOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const dow = firstOfMonth.getDay();
    const startOffset = dow === 0 ? -6 : 1 - dow;
    const gridStart = addDays(firstOfMonth, startOffset);
    return Array.from({ length: 35 }, (_, i) => addDays(gridStart, i));
  }, [viewMode, anchorDate]);

  const shiftRange = (dir: -1 | 1) => {
    if (viewMode === 'day') setAnchorDate((d) => addDays(d, dir));
    else if (viewMode === 'week') setAnchorDate((d) => addDays(d, dir * 7));
    else setAnchorDate((d) => new Date(d.getFullYear(), d.getMonth() + dir, 1));
  };

  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await db.scheduleBlocks.add({
      id: uid('blk'),
      title: title.trim(),
      kind,
      date: dateKey,
      startTime,
      durationMin: Math.max(10, durationMin),
      subjectId: subjectId || undefined,
      linkedNoteId: linkedNoteId || undefined,
      linkedReadingId: linkedReadingId || undefined,
      completed: false,
      notifyMinutesBefore: notifyMin,
      notes: notesText.trim() || undefined,
    });
    setTitle('');
    setNotesText('');
    setLinkedNoteId('');
    setLinkedReadingId('');
    setShowAdd(false);
    pushToast('Bloco agendado no calendário!', `Notificação configurada para -${notifyMin} min.`, 'success');
  };

  const handleExportICS = () => {
    const ics = generateICS(blocks);
    downloadTextFile('athenaeum-estudos.ics', ics, 'text/calendar;charset=utf-8');
    pushToast('Arquivo .ics exportado!', 'Importe no Google Calendar ou Apple Calendar.', 'success');
  };

  const headerLabel =
    viewMode === 'month'
      ? anchorDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      : viewMode === 'day'
      ? anchorDate.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })
      : `${visibleDays[0].toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} — ${visibleDays[
          visibleDays.length - 1
        ].toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}`;

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <CalendarIcon className="h-6 w-6 text-indigo-400" />
            Calendário de Estudos & Lembretes
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Planeje blocos diários e semanais, visualize sua carga projetada do FSRS e receba alertas no navegador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            {(['day', 'week', 'month'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                  viewMode === m ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                }`}
              >
                {m === 'day' ? 'Dia' : m === 'week' ? 'Semana' : 'Mês'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportICS}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar .ics
          </button>

          <button
            type="button"
            onClick={() => {
              setDateKey(toDateKey(anchorDate));
              setShowAdd((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Agendar Bloco
          </button>
        </div>
      </div>

      {/* Navigation Bar */}
      <div className="flex items-center justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftRange(-1)}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(new Date())}
            className="rounded-lg border border-[var(--border-subtle)] px-3 py-1 text-xs font-semibold hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => shiftRange(1)}
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <span className="text-sm font-bold capitalize text-[var(--text-primary)]">{headerLabel}</span>
        <span className="hidden text-xs text-[var(--text-muted)] sm:inline">
          {blocks.filter((b) => !b.completed).length} blocos ativos
        </span>
      </div>

      {/* Add Block Form */}
      {showAdd && (
        <form
          onSubmit={handleAddBlock}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 sm:grid-cols-4"
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título do bloco (ex.: Revisar Teorema Espectral)..."
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs sm:col-span-2"
            required
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ScheduleBlockKind)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
          >
            {Object.entries(KIND_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <select
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
          >
            <option value="">Disciplina (geral)</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            required
          />
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            required
          />
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={10}
              max={360}
              step={5}
              value={durationMin}
              onChange={(e) => setDurationMin(Number(e.target.value))}
              className="w-24 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              title="Duração em minutos"
            />
            <span className="text-xs text-[var(--text-muted)]">min</span>
          </div>
          <select
            value={notifyMin}
            onChange={(e) => setNotifyMin(Number(e.target.value))}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
          >
            <option value={0}>Sem alerta</option>
            <option value={5}>Alertar 5 min antes</option>
            <option value={10}>Alertar 10 min antes</option>
            <option value={15}>Alertar 15 min antes</option>
            <option value={30}>Alertar 30 min antes</option>
          </select>

          <select
            value={linkedNoteId}
            onChange={(e) => setLinkedNoteId(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs sm:col-span-2"
          >
            <option value="">Vincular rascunho / nota (opcional)</option>
            {notes.map((n) => (
              <option key={n.id} value={n.id}>
                📝 {n.title}
              </option>
            ))}
          </select>
          <select
            value={linkedReadingId}
            onChange={(e) => setLinkedReadingId(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
          >
            <option value="">Vincular leitura (opcional)</option>
            {readings.map((r) => (
              <option key={r.id} value={r.id}>
                📚 {r.title}
              </option>
            ))}
          </select>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-xl px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Salvar Bloco
            </button>
          </div>
        </form>
      )}

      {/* Calendar Grid */}
      <div
        className={`grid gap-3 ${
          viewMode === 'day'
            ? 'grid-cols-1'
            : viewMode === 'week'
            ? 'grid-cols-1 md:grid-cols-7'
            : 'grid-cols-2 sm:grid-cols-7'
        }`}
      >
        {visibleDays.map((day) => {
          const dk = toDateKey(day);
          const isToday = dk === todayKey;
          const dayBlocks = blocksByDate.get(dk) || [];
          const fsrsDue = fsrsCountByDate.get(dk) || 0;
          const isOtherMonth =
            viewMode === 'month' && day.getMonth() !== anchorDate.getMonth();

          return (
            <div
              key={dk}
              className={`flex flex-col rounded-2xl border p-3 transition ${
                isToday
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/40'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
              } ${isOtherMonth ? 'opacity-45' : ''} ${
                viewMode === 'month' ? 'min-h-[125px]' : 'min-h-[280px]'
              }`}
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {day.toLocaleDateString('pt-BR', { weekday: 'short' })}
                  </div>
                  <div
                    className={`text-sm font-bold ${
                      isToday ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {day.getDate()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDateKey(dk);
                    setShowAdd(true);
                  }}
                  title="Adicionar bloco neste dia"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* FSRS Projected Workload Chip */}
              {fsrsDue > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('flashcards')}
                  className="mt-2 inline-flex items-center justify-between rounded-lg border border-violet-500/30 bg-violet-500/10 px-2 py-1 text-[10px] font-semibold text-violet-400 hover:bg-violet-500/20 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1">
                    <Layers className="h-3 w-3" />
                    FSRS
                  </span>
                  <span>{fsrsDue} cards</span>
                </button>
              )}

              {/* Blocks */}
              <div className="mt-2 flex-1 space-y-2">
                {dayBlocks.map((b) => {
                  const sub = subjectMap.get(b.subjectId || '');
                  return (
                    <div
                      key={b.id}
                      className={`group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs ${
                        b.completed ? 'opacity-55' : ''
                      }`}
                      style={{
                        borderLeftWidth: 3,
                        borderLeftColor: sub?.color || 'var(--accent)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => db.scheduleBlocks.update(b.id, { completed: !b.completed })}
                            className="text-[var(--text-muted)] hover:text-emerald-400 cursor-pointer"
                          >
                            {b.completed ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Circle className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <span className="font-mono-code text-[11px] font-bold text-[var(--accent)]">
                            {b.startTime}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {b.durationMin}m
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => db.scheduleBlocks.delete(b.id)}
                          className="opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      <div
                        className={`mt-1 font-medium leading-snug ${
                          b.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {b.title}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                        {b.notifyMinutesBefore > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Bell className="h-2.5 w-2.5" /> -{b.notifyMinutesBefore}m
                          </span>
                        )}
                        {b.linkedNoteId && (
                          <button
                            type="button"
                            onClick={() => onNavigate('studio', { noteId: b.linkedNoteId })}
                            className="text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            Abrir nota
                          </button>
                        )}
                        {b.linkedReadingId && (
                          <button
                            type="button"
                            onClick={() => onNavigate('readings', { readingId: b.linkedReadingId })}
                            className="text-emerald-400 hover:underline cursor-pointer"
                          >
                            Abrir leitura
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
