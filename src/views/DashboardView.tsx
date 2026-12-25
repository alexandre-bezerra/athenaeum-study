import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BatteryCharging,
  BatteryLow,
  Bell,
  BellRing,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Compass,
  FileEdit,
  Flame,
  HelpCircle,
  Layers,
  Plus,
  Sigma,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { computeRetrievability, isCardDue } from '../lib/fsrsEngine';
import {
  getNotificationPermission,
  pushToast,
  requestBrowserNotificationPermission,
} from '../lib/notifications';
import { daysBetween, formatMinutes, formatRelativeDays, toDateKey } from '../lib/utils';
import type { EnergyLevel, RouteId } from '../types/study';

interface DashboardViewProps {
  onNavigate: (
    route: RouteId,
    payload?: { noteId?: string; readingId?: string; questionId?: string; errorOnly?: boolean }
  ) => void;
  onQuickCreateNote: (type: 'note' | 'proof' | 'article') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onQuickCreateNote,
}) => {
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.topics.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const readings = useLiveQuery(() => db.readings.toArray(), []) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const scheduleBlocks = useLiveQuery(() => db.scheduleBlocks.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.studySessions.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('default'), []);

  const now = new Date();
  const todayKey = toDateKey(now);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const dueCards = useMemo(
    () => flashcards.filter((c) => !c.suspended && isCardDue(c.fsrs, now)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flashcards]
  );

  const errorQuestions = useMemo(
    () => questions.filter((q) => q.inErrorNotebook),
    [questions]
  );

  const todayBlocks = useMemo(
    () =>
      scheduleBlocks
        .filter((b) => b.date === todayKey)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scheduleBlocks, todayKey]
  );

  const todayFocusMin = useMemo(
    () =>
      sessions
        .filter((s) => toDateKey(new Date(s.startedAt)) === todayKey)
        .reduce((acc, s) => acc + s.durationMin, 0),
    [sessions, todayKey]
  );

  const staleThreshold = settings?.staleDraftDays ?? 3;
  const unfinishedNotes = useMemo(
    () =>
      notes
        .filter((n) => n.maturity === 'draft' || n.maturity === 'in_progress')
        .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()),
    [notes]
  );

  const activeReadings = useMemo(
    () =>
      readings
        .filter((r) => r.status === 'reading')
        .sort((a, b) => (b.incrementalQueue ? 1 : 0) - (a.incrementalQueue ? 1 : 0)),
    [readings]
  );

  // Urgent retrospective topics (lowest real active-recall score / stalest)
  const urgentTopics = useMemo(() => {
    return topics
      .map((t) => {
        const topicQuestions = questions.filter((q) => q.topicId === t.id);
        const attempts = topicQuestions.flatMap((q) => q.attempts);
        const qAcc =
          attempts.length > 0
            ? (attempts.filter((a) => a.isCorrect).length / attempts.length) * 100
            : null;
        const topicCards = flashcards.filter((c) => c.topicId === t.id && !c.suspended);
        const cardRet =
          topicCards.length > 0
            ? (topicCards.reduce((acc, c) => acc + computeRetrievability(c.fsrs, now), 0) /
                topicCards.length) *
              100
            : null;

        let score = t.manualConfidence ?? 50;
        if (qAcc !== null && cardRet !== null) score = Math.round(qAcc * 0.55 + cardRet * 0.45);
        else if (qAcc !== null) score = Math.round(qAcc);
        else if (cardRet !== null) score = Math.round(cardRet);

        const daysSince = t.lastStudiedAt ? daysBetween(t.lastStudiedAt, now) : 14;
        const priority = (100 - score) * 0.7 + daysSince * 4 + t.importance * 6;
        return { topic: t, score, daysSince, priority };
      })
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics, questions, flashcards]);

  const notifPerm = getNotificationPermission();
  const dailyGoalMin = settings?.dailyGoalMin ?? 180;
  const focusPct = Math.min(100, Math.round((todayFocusMin / Math.max(1, dailyGoalMin)) * 100));
  const energyLevel: EnergyLevel = settings?.energyLevel ?? 'normal';

  const setEnergyLevel = async (lvl: EnergyLevel) => {
    await db.settings.update('default', { energyLevel: lvl });
    pushToast(
      `Energia do dia: ${lvl === 'light' ? 'Modo Leve' : lvl === 'normal' ? 'Modo Normal' : 'Modo Profundo'}`,
      lvl === 'light'
        ? 'Fila FSRS adaptada para revisões curtas e essenciais.'
        : lvl === 'deep'
        ? 'Recomendado: Sessão 30/40/30, demonstrações e intercalação.'
        : 'Equilíbrio padrão entre revisões, leitura e escrita.',
      'info'
    );
  };

  const toggleBlockComplete = async (id: string, current: boolean) => {
    await db.scheduleBlocks.update(id, { completed: !current });
    pushToast(
      !current ? 'Bloco concluído!' : 'Bloco reaberto',
      !current ? 'Excelente consistência no plano diário.' : undefined,
      !current ? 'success' : 'info'
    );
  };

  const handleEnableNotifications = async () => {
    const res = await requestBrowserNotificationPermission();
    if (res === 'denied') {
      pushToast(
        'Permissão bloqueada no navegador',
        'Libere notificações nas configurações do navegador para receber alertas de estudo.',
        'warning'
      );
    }
  };

  const greetingDate = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
  });

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      {/* Hero Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Central de Comando · {greetingDate}</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Seu sistema de foco, memória e escrita
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {dueCards.length > 0
              ? `Você tem ${dueCards.length} revisões FSRS vencidas e ${unfinishedNotes.length} rascunhos prontos para retomar.`
              : 'Todas as revisões FSRS estão em dia. Excelente momento para leitura profunda ou demonstrações.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Energy Level Selector */}
          <div className="flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
            {[
              { id: 'light' as EnergyLevel, label: 'Leve', icon: <BatteryLow className="h-3 w-3 text-sky-400" /> },
              { id: 'normal' as EnergyLevel, label: 'Normal', icon: <BatteryCharging className="h-3 w-3 text-emerald-400" /> },
              { id: 'deep' as EnergyLevel, label: 'Profundo', icon: <Zap className="h-3 w-3 text-amber-400" /> },
            ].map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => setEnergyLevel(e.id)}
                title="Adaptar fila e recomendações à sua energia hoje"
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                  energyLevel === e.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {e.icon}
                {e.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('session')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] transition cursor-pointer"
          >
            <Brain className="h-3.5 w-3.5" />
            Sessão 30/40/30
          </button>
          <button
            type="button"
            onClick={() => onQuickCreateNote('proof')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
          >
            <Sigma className="h-3.5 w-3.5 text-indigo-400" />
            Nova Prova
          </button>
          <button
            type="button"
            onClick={() => onNavigate('rituals')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-emerald-500/40 transition cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5 text-emerald-400" />
            Rituais
          </button>
          {notifPerm !== 'granted' && (
            <button
              type="button"
              onClick={handleEnableNotifications}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-500 dark:text-amber-400 hover:bg-amber-500/20 transition cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5" />
              Alertas
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('flashcards')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left transition hover:border-[var(--accent)] cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Revisões FSRS Hoje
            </span>
            <Layers className="h-4 w-4 text-violet-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[var(--text-primary)]">{dueCards.length}</span>
            <span className="text-xs text-[var(--text-secondary)]">de {flashcards.length} cards</span>
          </div>
          <div className="mt-3 flex items-center gap-1 text-xs font-medium text-[var(--accent)] group-hover:translate-x-0.5 transition">
            <span>Iniciar sessão FSRS</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </div>
        </button>

        <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Foco Líquido Hoje
            </span>
            <Flame className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[var(--text-primary)]">
              {formatMinutes(todayFocusMin)}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              / meta {formatMinutes(dailyGoalMin)}
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${focusPct}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('questions', { errorOnly: true })}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left transition hover:border-rose-500/50 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Caderno de Erros
            </span>
            <HelpCircle className="h-4 w-4 text-rose-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[var(--text-primary)]">
              {errorQuestions.length}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">questões para dominar</span>
          </div>
          <div className="mt-3 flex items-center gap-1 text-xs font-medium text-rose-400 group-hover:translate-x-0.5 transition">
            <span>Revisar erros agora</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('readings')}
          className="group flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-left transition hover:border-amber-500/50 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Leituras Ativas
            </span>
            <BookOpen className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-bold text-[var(--text-primary)]">
              {activeReadings.length}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              em andamento · {readings.length} total
            </span>
          </div>
          <div className="mt-3 flex items-center gap-1 text-xs font-medium text-amber-500 dark:text-amber-400 group-hover:translate-x-0.5 transition">
            <span>Abrir biblioteca</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </div>
        </button>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 cols: Continuity Radar + Today's Agenda */}
        <div className="space-y-6 lg:col-span-7">
          {/* Continuity Engine: Continue Where You Left Off */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileEdit className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Radar de Continuidade — Continue de Onde Parou
                </h2>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                Lembrete automático após {staleThreshold}d parado
              </span>
            </div>

            <div className="mt-4 space-y-3">
              {unfinishedNotes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-5 text-center text-xs text-[var(--text-muted)]">
                  Nenhum rascunho pendente! Todos os seus textos estão marcados como Perenes ou Concluídos.
                </div>
              ) : (
                unfinishedNotes.map((note) => {
                  const daysIdle = daysBetween(note.updatedAt, now);
                  const isStale = daysIdle >= staleThreshold;
                  const sub = subjectMap.get(note.subjectId || '');

                  return (
                    <div
                      key={note.id}
                      className={`flex flex-col gap-3 rounded-xl border p-4 transition sm:flex-row sm:items-center sm:justify-between ${
                        isStale
                          ? 'border-amber-500/35 bg-amber-500/5'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                            {note.type === 'proof'
                              ? 'Demonstração'
                              : note.type === 'article'
                              ? 'Artigo'
                              : 'Rascunho'}
                          </span>
                          {sub && (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-medium"
                              style={{ color: sub.color }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: sub.color }}
                              />
                              {sub.name}
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-medium ${
                              isStale ? 'text-amber-500 dark:text-amber-400' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {isStale
                              ? `Parado ${formatRelativeDays(note.updatedAt)} — retome hoje`
                              : `Editado ${formatRelativeDays(note.updatedAt)}`}
                          </span>
                        </div>
                        <h3 className="mt-1.5 truncate text-sm font-semibold text-[var(--text-primary)]">
                          {note.title}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigate('studio', { noteId: note.id })}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition cursor-pointer"
                      >
                        Continuar
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}

              {/* Active Incremental Readings */}
              {activeReadings.map((reading) => {
                const pct = Math.min(
                  100,
                  Math.round((reading.currentUnit / Math.max(1, reading.totalUnits)) * 100)
                );
                return (
                  <div
                    key={reading.id}
                    className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-500 dark:text-emerald-400">
                          {reading.incrementalQueue ? 'Leitura Incremental' : 'Lendo'}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {reading.currentUnit}/{reading.totalUnits} {reading.unitLabel} ({pct}%)
                        </span>
                      </div>
                      <h3 className="mt-1 truncate text-sm font-semibold text-[var(--text-primary)]">
                        {reading.title}{' '}
                        <span className="font-normal text-[var(--text-muted)]">— {reading.author}</span>
                      </h3>
                      <div className="mt-2 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-[var(--bg-surface)]">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate('readings', { readingId: reading.id })}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-emerald-500 hover:text-emerald-400 transition cursor-pointer"
                    >
                      Atualizar página
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Today's Time-Blocked Agenda */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-indigo-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Blocos de Estudo de Hoje
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Abrir calendário completo
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {todayBlocks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-5 text-center text-xs text-[var(--text-muted)]">
                  Nenhum bloco agendado para hoje. Clique em "Abrir calendário completo" para montar seu time-blocking.
                </div>
              ) : (
                todayBlocks.map((block) => {
                  const sub = subjectMap.get(block.subjectId || '');
                  return (
                    <div
                      key={block.id}
                      className={`flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] p-3.5 transition ${
                        block.completed ? 'bg-[var(--bg-elevated)] opacity-60' : 'bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleBlockComplete(block.id, block.completed)}
                        className="shrink-0 text-[var(--text-muted)] hover:text-emerald-400 cursor-pointer"
                      >
                        {block.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>

                      <div
                        className="h-9 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: sub?.color || 'var(--accent)' }}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-code text-xs font-semibold text-[var(--accent)]">
                            {block.startTime}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            · {block.durationMin} min
                          </span>
                          {block.notifyMinutesBefore > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--text-muted)]">
                              <Bell className="h-3 w-3" /> -{block.notifyMinutesBefore}m
                            </span>
                          )}
                        </div>
                        <div
                          className={`truncate text-sm font-medium ${
                            block.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {block.title}
                        </div>
                      </div>

                      {block.linkedNoteId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('studio', { noteId: block.linkedNoteId })}
                          className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Abrir nota
                        </button>
                      )}
                      {block.linkedReadingId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('readings', { readingId: block.linkedReadingId })}
                          className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Abrir livro
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Right 5 cols: Retrospective Priorities + Recent Notes */}
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-rose-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Prioridades da Matriz Retrospectiva
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('retrospective')}
                className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Ver matriz
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Assuntos ranqueados por desempenho real (questões + FSRS) e dias sem contato.
            </p>

            <div className="mt-4 space-y-2.5">
              {urgentTopics.map(({ topic, score, daysSince }) => {
                const sub = subjectMap.get(topic.subjectId);
                const badgeColor =
                  score < 60
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : score < 80
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
                return (
                  <div
                    key={topic.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: sub?.color }}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: sub?.color }} />
                        <span>{sub?.name}</span>
                        <span className="text-[var(--text-muted)]">· há {daysSince}d</span>
                      </div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-[var(--text-primary)]">
                        {topic.name}
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-lg border px-2.5 py-1 font-mono-code text-xs font-bold ${badgeColor}`}>
                      {score}%
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Pinned & Recent Knowledge Objects */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-violet-400" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Acesso Rápido — Notas & Teoremas
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                Estúdio
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {notes.slice(0, 5).map((n) => {
                const sub = subjectMap.get(n.subjectId || '');
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onNavigate('studio', { noteId: n.id })}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-transparent bg-[var(--bg-elevated)] px-3.5 py-2.5 text-left hover:border-[var(--border-strong)] transition cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {n.title}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {sub?.name || 'Geral'} · {n.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
