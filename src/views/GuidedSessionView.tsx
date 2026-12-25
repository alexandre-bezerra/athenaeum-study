import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Brain,
  CheckCircle2,
  Coffee,
  FilePlus2,
  Flame,
  HelpCircle,
  Layers,
  Pause,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { createInitialFSRSSnapshot } from '../lib/fsrsEngine';
import { pushToast, sendBrowserNotification } from '../lib/notifications';
import { formatMinutes, formatShortDate, uid } from '../lib/utils';
import type {
  FeynmanGapCause,
  GuidedSession,
  GuidedSessionInterruption,
  GuidedSessionOutput,
  GuidedSessionPhase,
  RouteId,
} from '../types/study';

interface GuidedSessionViewProps {
  onNavigate: (route: RouteId, payload?: { noteId?: string }) => void;
}

const INTERRUPTION_REASONS: { id: GuidedSessionInterruption['reason']; label: string }[] = [
  { id: 'phone', label: 'Celular' },
  { id: 'notification', label: 'Notificação' },
  { id: 'context_switch', label: 'Troca de aba/contexto' },
  { id: 'fatigue', label: 'Fadiga mental' },
];

export const GuidedSessionView: React.FC<GuidedSessionViewProps> = ({ onNavigate }) => {
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.topics.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const gaps = useLiveQuery(() => db.gaps.toArray(), []) ?? [];
  const sessions =
    useLiveQuery(() => db.guidedSessions.orderBy('startedAt').reverse().toArray(), []) ?? [];

  // Planning / Active Session State
  const [phase, setPhase] = useState<GuidedSessionPhase>('planned');
  const [sessionId, setSessionId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [plannedTotalMin, setPlannedTotalMin] = useState(60);
  const [q1, setQ1] = useState('');
  const [q2, setQ2] = useState('');
  const [q3, setQ3] = useState('');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');

  // Live Runtime State
  const [startedAt, setStartedAt] = useState<string>('');
  const [firstOutputAt, setFirstOutputAt] = useState<string | undefined>();
  const [running, setRunning] = useState(false);
  const [phaseSecondsLeft, setPhaseSecondsLeft] = useState(0);
  const [totalElapsedSec, setTotalElapsedSec] = useState(0);
  const [interruptions, setInterruptions] = useState<GuidedSessionInterruption[]>([]);
  const [diffuseBreakSec, setDiffuseBreakSec] = useState<number | null>(null);
  const [diffuseBreakCount, setDiffuseBreakCount] = useState(0);
  const [outputs, setOutputs] = useState<GuidedSessionOutput[]>([]);
  const [abortMode, setAbortMode] = useState(false);
  const [abortReason, setAbortReason] = useState('');

  // Quick Output Creator inside Processing / Test phases
  const [outputTab, setOutputTab] = useState<'note' | 'flashcard' | 'gap' | 'link'>('note');
  const [outTitle, setOutTitle] = useState('');
  const [outBody, setOutBody] = useState('');
  const [outGapCause, setOutGapCause] = useState<FeynmanGapCause>('concept');
  const [linkExistingNoteId, setLinkExistingNoteId] = useState('');

  const inputMin = Math.max(5, Math.round(plannedTotalMin * 0.3));
  const procMin = Math.max(5, Math.round(plannedTotalMin * 0.4));
  const testMin = Math.max(5, plannedTotalMin - inputMin - procMin);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Countdown tick
  useEffect(() => {
    if (!running && diffuseBreakSec === null) return;
    const iv = window.setInterval(() => {
      if (diffuseBreakSec !== null) {
        setDiffuseBreakSec((s) => {
          if (s === null) return null;
          if (s <= 1) {
            sendBrowserNotification(
              'Pausa Difusa Concluída',
              'Volte para a sessão 30/40/30 com a mente descansada.',
              { route: 'session' }
            );
            return null;
          }
          return s - 1;
        });
        return;
      }

      setTotalElapsedSec((t) => t + 1);
      setPhaseSecondsLeft((s) => {
        if (s <= 1) {
          sendBrowserNotification(
            'Fim da Etapa da Sessão 30/40/30',
            phase === 'input'
              ? 'Hora de avançar para Processamento Ativo (40%)!'
              : phase === 'processing'
              ? 'Hora de avançar para Teste & Agendamento (30%)!'
              : 'Tempo da etapa encerrado — valide seu output e feche a sessão.',
            { route: 'session' }
          );
          setRunning(false);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [running, diffuseBreakSec, phase]);

  const targetQuestions = [q1, q2, q3].map((x) => x.trim()).filter(Boolean);
  const canStart = title.trim().length > 0 && targetQuestions.length >= 1;

  const suggestFromGaps = () => {
    const openGaps = gaps.filter(
      (g) => !g.resolved && (!subjectId || g.subjectId === subjectId)
    );
    if (openGaps.length > 0) {
      setQ1(openGaps[0].title);
      if (openGaps[1]) setQ2(openGaps[1].title);
      if (!title.trim()) setTitle(`Resolver Lacunas: ${openGaps[0].title.slice(0, 42)}`);
      if (!subjectId && openGaps[0].subjectId) setSubjectId(openGaps[0].subjectId);
      pushToast('Perguntas sugeridas do Banco de Lacunas!', undefined, 'info');
      return;
    }
    const topic = topics.find((t) => !subjectId || t.subjectId === subjectId);
    if (topic) {
      setQ1(`Consigo explicar ${topic.name} sem consultar anotações?`);
      setQ2(`Qual o contraexemplo ou erro clássico em ${topic.name}?`);
      if (!title.trim()) setTitle(`Sessão Ativa: ${topic.name}`);
      pushToast('Perguntas Problem-First sugeridas!', undefined, 'info');
    }
  };

  const startSession = () => {
    if (!canStart) {
      pushToast(
        'Gate Problem-First',
        'Defina um título e pelo menos 1 pergunta-alvo antes de iniciar o Input.',
        'warning'
      );
      return;
    }
    setSessionId(uid('gs'));
    setStartedAt(new Date().toISOString());
    setFirstOutputAt(undefined);
    setInterruptions([]);
    setOutputs([]);
    setDiffuseBreakCount(0);
    setTotalElapsedSec(0);
    setPhase('input');
    setPhaseSecondsLeft(inputMin * 60);
    setRunning(true);
    pushToast('Sessão 30/40/30 iniciada!', `Fase 1: Input focado (${inputMin} min).`, 'success');
  };

  const advancePhase = (next: GuidedSessionPhase) => {
    setPhase(next);
    if (next === 'input') setPhaseSecondsLeft(inputMin * 60);
    if (next === 'processing') setPhaseSecondsLeft(procMin * 60);
    if (next === 'test_schedule') setPhaseSecondsLeft(testMin * 60);
    setRunning(true);
  };

  const logInterruption = (reason: GuidedSessionInterruption['reason']) => {
    setInterruptions((prev) => [...prev, { at: new Date().toISOString(), reason }]);
    pushToast('Interrupção registrada', 'Retome o foco na pergunta-alvo atual.', 'warning');
  };

  const startDiffuseBreak = (minutes = 5) => {
    setRunning(false);
    setDiffuseBreakCount((c) => c + 1);
    setDiffuseBreakSec(minutes * 60);
    pushToast(
      `Pausa Difusa (${minutes} min)`,
      'Afaste-se da tela: caminhe, beba água e deixe o cérebro consolidar.',
      'info'
    );
  };

  const registerOutput = async (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();

    if (outputTab === 'link') {
      const existing = notes.find((n) => n.id === linkExistingNoteId);
      if (!existing) return;
      await db.notes.update(existing.id, {
        provenance: {
          sources: existing.provenance?.sources ?? [],
          repoOrDataUrl: existing.provenance?.repoOrDataUrl,
          sessionId,
        },
        updatedAt: nowIso,
      });
      const item: GuidedSessionOutput = {
        kind: 'note',
        title: existing.title,
        refId: existing.id,
        createdAt: nowIso,
      };
      setOutputs((prev) => [...prev, item]);
      if (!firstOutputAt) setFirstOutputAt(nowIso);
      setLinkExistingNoteId('');
      pushToast('Nota vinculada como output da sessão!', existing.title, 'success');
      return;
    }

    if (!outTitle.trim()) return;

    if (outputTab === 'note') {
      const noteId = uid('note');
      await db.notes.add({
        id: noteId,
        title: outTitle.trim(),
        content: `# ${outTitle.trim()}\n\n${outBody.trim() || 'Síntese autoral produzida na sessão 30/40/30.'}\n\n## Perguntas-alvo respondidas\n${targetQuestions
          .map((q) => `- ${q}`)
          .join('\n')}\n`,
        type: 'note',
        maturity: 'in_progress',
        pipelineStage: 'seed',
        provenance: { sources: [title], sessionId },
        subjectId: subjectId || undefined,
        topicId: topicId || undefined,
        tags: ['sessao-30-40-30'],
        pinned: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastOpenedAt: nowIso,
      });
      setOutputs((prev) => [
        ...prev,
        { kind: 'note', title: outTitle.trim(), refId: noteId, createdAt: nowIso },
      ]);
      pushToast('Nota atômica criada e vinculada!', outTitle.trim(), 'success');
    } else if (outputTab === 'flashcard') {
      const cardId = uid('fc');
      await db.flashcards.add({
        id: cardId,
        kind: 'basic',
        front: outTitle.trim(),
        back: outBody.trim() || 'Revisar resposta produzida na sessão.',
        subjectId: subjectId || undefined,
        topicId: topicId || undefined,
        tags: ['sessao-30-40-30'],
        fsrs: createInitialFSRSSnapshot(),
        suspended: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      setOutputs((prev) => [
        ...prev,
        { kind: 'flashcard', title: outTitle.trim(), refId: cardId, createdAt: nowIso },
      ]);
      pushToast('Flashcard FSRS criado como output!', undefined, 'success');
    } else if (outputTab === 'gap') {
      const gapId = uid('gap');
      await db.gaps.add({
        id: gapId,
        title: outTitle.trim(),
        cause: outGapCause,
        feynmanAttempt: outBody.trim() || 'Trava identificada durante processamento ativo.',
        subjectId: subjectId || undefined,
        topicId: topicId || undefined,
        sourceSessionId: sessionId,
        resolved: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      setOutputs((prev) => [
        ...prev,
        { kind: 'gap', title: outTitle.trim(), refId: gapId, createdAt: nowIso },
      ]);
      pushToast('Lacuna Feynman registrada!', undefined, 'success');
    }

    if (!firstOutputAt) setFirstOutputAt(nowIso);
    setOutTitle('');
    setOutBody('');
  };

  const finishSession = async (status: 'completed' | 'aborted') => {
    if (status === 'completed' && outputs.length === 0) {
      pushToast(
        'Gate de Saída (Anti-Falsa Conclusão)',
        'Produza ou vincule pelo menos 1 artefato (nota, card FSRS ou lacuna) para concluir, ou encerre como Incompleta/Abortada.',
        'warning'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const actualDurationMin = Math.max(1, Math.round(totalElapsedSec / 60));

    const record: GuidedSession = {
      id: sessionId || uid('gs'),
      title: title.trim(),
      subjectId: subjectId || undefined,
      topicId: topicId || undefined,
      phase: status,
      plannedTotalMin,
      targetQuestions,
      acceptanceCriteria: acceptanceCriteria.trim() || undefined,
      interruptions,
      diffuseBreakCount,
      outputs,
      abortReason: status === 'aborted' ? abortReason.trim() || 'Sem motivo informado' : undefined,
      startedAt: startedAt || nowIso,
      firstOutputAt,
      endedAt: nowIso,
      actualDurationMin,
    };

    await db.guidedSessions.put(record);
    // Also mirror into studySessions so Heatmap & 14-day Subject Hours stay 100% unified!
    await db.studySessions.add({
      id: uid('ses'),
      subjectId: subjectId || undefined,
      topicId: topicId || undefined,
      mode: 'pomodoro',
      durationMin: actualDurationMin,
      startedAt: startedAt || nowIso,
      endedAt: nowIso,
      label: `[30/40/30] ${title.trim()}`,
    });
    if (topicId) {
      await db.topics.update(topicId, { lastStudiedAt: nowIso });
    }

    pushToast(
      status === 'completed' ? 'Sessão 30/40/30 Concluída!' : 'Sessão encerrada como Incompleta',
      `${actualDurationMin} min registrados · ${outputs.length} artefato(s) produzido(s).`,
      status === 'completed' ? 'success' : 'warning'
    );

    // Reset to planner
    setRunning(false);
    setDiffuseBreakSec(null);
    setPhase('planned');
    setTitle('');
    setQ1('');
    setQ2('');
    setQ3('');
    setAcceptanceCriteria('');
    setAbortMode(false);
    setAbortReason('');
  };

  const fmtClock = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <Brain className="h-6 w-6 text-indigo-400" />
            Motor de Sessões 30 / 40 / 30
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            <strong>30% Input</strong> (leitura/aula orientada a perguntas) ·{' '}
            <strong>40% Processamento Ativo</strong> (Feynman, síntese, provas) ·{' '}
            <strong>30% Teste & Agendamento</strong> (cards FSRS e output verificável).
          </p>
        </div>
      </div>

      {/* State Machine Stepper */}
      <div className="grid grid-cols-4 gap-2 text-xs">
        {[
          { id: 'planned', label: '1. Problem-First', sub: 'Gate de Entrada' },
          { id: 'input', label: `2. Input (30%)`, sub: `${inputMin} min` },
          { id: 'processing', label: `3. Processamento (40%)`, sub: `${procMin} min` },
          { id: 'test_schedule', label: `4. Teste & Output (30%)`, sub: `${testMin} min` },
        ].map((st) => {
          const isCurrent = phase === st.id;
          return (
            <div
              key={st.id}
              className={`rounded-2xl border p-3 transition ${
                isCurrent
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] opacity-75'
              }`}
            >
              <div className={`font-bold ${isCurrent ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
                {st.label}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">{st.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Phase 1: Planned (Problem-First Entry Gate) */}
      {phase === 'planned' ? (
        <div className="space-y-5 rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Gate de Entrada — Problem-First
              </h2>
            </div>
            <button
              type="button"
              onClick={suggestFromGaps}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-400 hover:bg-amber-500/20 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Sugerir das Lacunas / Matriz
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Objetivo da sessão (ex.: Dominar Teorema Espectral)..."
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)] sm:col-span-2"
            />
            <select
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setTopicId('');
              }}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">Disciplina (geral)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">Assunto (opcional)</option>
              {topics
                .filter((t) => !subjectId || t.subjectId === subjectId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">
              Perguntas-Alvo (exige pelo menos 1 para impedir consumo passivo):
            </label>
            <input
              value={q1}
              onChange={(e) => setQ1(e.target.value)}
              placeholder="Pergunta 1 (obrigatória): Qual problema ou conceito devo saber responder sem consulta?"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={q2}
                onChange={(e) => setQ2(e.target.value)}
                placeholder="Pergunta 2 (opcional)"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none"
              />
              <input
                value={q3}
                onChange={(e) => setQ3(e.target.value)}
                placeholder="Pergunta 3 (opcional)"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={acceptanceCriteria}
              onChange={(e) => setAcceptanceCriteria(e.target.value)}
              placeholder="Critério de aceite (ex.: escrever 1 nota atômica + resolver 2 exercícios sem consulta)"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none"
            />
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-secondary)] font-semibold">Duração total:</span>
              {[45, 60, 90, 120].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPlannedTotalMin(m)}
                  className={`rounded-lg border px-2.5 py-1.5 font-mono-code font-semibold cursor-pointer ${
                    plannedTotalMin === m
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
            <span className="text-xs text-[var(--text-muted)]">
              Divisão automática: Input <strong>{inputMin}m</strong> → Processamento{' '}
              <strong>{procMin}m</strong> → Teste & Output <strong>{testMin}m</strong>
            </span>
            <button
              type="button"
              onClick={startSession}
              disabled={!canStart}
              className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent)] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
            >
              <Play className="h-4 w-4" />
              Iniciar Bloco de Input (30%)
            </button>
          </div>
        </div>
      ) : (
        /* Active Session Cockpit */
        <div className="space-y-5">
          {/* Active Timer & Diffuse Break Banner */}
          <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                  {phase === 'input'
                    ? 'Etapa 1/3 · Input Focado (30%)'
                    : phase === 'processing'
                    ? 'Etapa 2/3 · Processamento Ativo (40%)'
                    : 'Etapa 3/3 · Teste & Agendamento (30%)'}
                </div>
                <h2 className="mt-1 text-xl font-bold text-[var(--text-primary)]">{title}</h2>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="font-mono-code text-3xl font-bold text-[var(--text-primary)] tabular-nums">
                    {diffuseBreakSec !== null ? fmtClock(diffuseBreakSec) : fmtClock(phaseSecondsLeft)}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {diffuseBreakSec !== null
                      ? 'Pausa Difusa (sem tela)'
                      : `Total decorrido: ${fmtClock(totalElapsedSec)}`}
                  </div>
                </div>

                {diffuseBreakSec !== null ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDiffuseBreakSec(null);
                      setRunning(true);
                    }}
                    className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Encerrar Pausa
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRunning((r) => !r)}
                    className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    {running ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
                  </button>
                )}
              </div>
            </div>

            {/* Target Questions Always Visible */}
            <div className="mt-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                Perguntas-Alvo desta Sessão (Mantenha no foco)
              </div>
              <ul className="mt-1.5 space-y-1 text-xs text-[var(--text-primary)]">
                {targetQuestions.map((q, i) => (
                  <li key={i}>
                    <strong>{i + 1}.</strong> {q}
                  </li>
                ))}
              </ul>
            </div>

            {/* Focus Controls: Interruptions + Diffuse Break + Phase Advance */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--text-muted)] mr-1">
                  Interrupções ({interruptions.length}):
                </span>
                {INTERRUPTION_REASONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => logInterruption(r.id)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-amber-500/40 hover:text-amber-400 cursor-pointer"
                  >
                    + {r.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => startDiffuseBreak(5)}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-400 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Coffee className="h-3.5 w-3.5" />
                  Pausa Difusa 5m
                </button>
              </div>

              <div className="flex items-center gap-2">
                {phase === 'input' && (
                  <button
                    type="button"
                    onClick={() => advancePhase('processing')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer"
                  >
                    Ir para Processamento (40%) <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {phase === 'processing' && (
                  <button
                    type="button"
                    onClick={() => advancePhase('test_schedule')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 cursor-pointer"
                  >
                    Ir para Teste & Output (30%) <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Output Capture & Exit Gate Panel */}
          <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Gate de Saída — Artefatos Produzidos ({outputs.length})
                </h3>
              </div>
              <div className="flex gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                {[
                  { id: 'note', label: 'Nota Atômica' },
                  { id: 'flashcard', label: 'Card FSRS' },
                  { id: 'gap', label: 'Lacuna Feynman' },
                  { id: 'link', label: 'Vincular Nota' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setOutputTab(t.id as typeof outputTab)}
                    className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                      outputTab === t.id ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={registerOutput} className="space-y-2.5">
              {outputTab === 'link' ? (
                <div className="flex gap-2">
                  <select
                    value={linkExistingNoteId}
                    onChange={(e) => setLinkExistingNoteId(e.target.value)}
                    className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                    required
                  >
                    <option value="">Selecione uma nota já editada nesta sessão...</option>
                    {notes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Vincular Output
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={outTitle}
                      onChange={(e) => setOutTitle(e.target.value)}
                      placeholder={
                        outputTab === 'note'
                          ? 'Título afirmativo da nota atômica...'
                          : outputTab === 'flashcard'
                          ? 'Frente do card (pergunta sem consulta)...'
                          : 'Qual ponto travou na explicação?'
                      }
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                      required
                    />
                    {outputTab === 'gap' && (
                      <select
                        value={outGapCause}
                        onChange={(e) => setOutGapCause(e.target.value as FeynmanGapCause)}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      >
                        <option value="concept">Causa: Conceito</option>
                        <option value="calculation">Causa: Cálculo/Execução</option>
                        <option value="reading">Causa: Leitura</option>
                        <option value="implicit_premise">Causa: Premissa Implícita</option>
                      </select>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={outBody}
                      onChange={(e) => setOutBody(e.target.value)}
                      placeholder={
                        outputTab === 'note'
                          ? 'Resumo conciso com suas próprias palavras (LaTeX suportado)...'
                          : outputTab === 'flashcard'
                          ? 'Verso / resposta concisa...'
                          : 'Tentativa de explicação simples (técnica de Feynman)...'
                      }
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Registrar Output
                    </button>
                  </div>
                </>
              )}
            </form>

            {outputs.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {outputs.map((o, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400"
                  >
                    {o.kind === 'note' ? (
                      <FilePlus2 className="h-3.5 w-3.5" />
                    ) : o.kind === 'flashcard' ? (
                      <Layers className="h-3.5 w-3.5" />
                    ) : (
                      <HelpCircle className="h-3.5 w-3.5" />
                    )}
                    {o.title}
                  </span>
                ))}
              </div>
            )}

            {/* Complete or Abort Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              {!abortMode ? (
                <button
                  type="button"
                  onClick={() => setAbortMode(true)}
                  className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Encerrar como Abortada / Incompleta
                </button>
              ) : (
                <div className="flex flex-1 items-center gap-2">
                  <input
                    value={abortReason}
                    onChange={(e) => setAbortReason(e.target.value)}
                    placeholder="Motivo (ex.: imprevisto, fadiga, falta de pré-requisito)..."
                    className="flex-1 rounded-xl border border-rose-500/40 bg-[var(--bg-elevated)] px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => finishSession('aborted')}
                    className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Confirmar Aborto
                  </button>
                  <button
                    type="button"
                    onClick={() => setAbortMode(false)}
                    className="text-xs text-[var(--text-muted)] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => finishSession('completed')}
                className={`inline-flex items-center gap-1.5 rounded-2xl px-5 py-2.5 text-xs font-semibold transition cursor-pointer ${
                  outputs.length > 0
                    ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                    : 'border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                Concluir Sessão ({outputs.length} output{outputs.length === 1 ? '' : 's'})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History of 30/40/30 Sessions */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2 mb-3">
          <Flame className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Histórico de Sessões 30/40/30 ({sessions.length})
          </h2>
        </div>

        <div className="space-y-2.5">
          {sessions.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">Nenhuma sessão guiada concluída ainda.</p>
          ) : (
            sessions.slice(0, 8).map((s) => {
              const sub = subjectMap.get(s.subjectId || '');
              const ttfoMin =
                s.firstOutputAt && s.startedAt
                  ? Math.max(
                      1,
                      Math.round(
                        (new Date(s.firstOutputAt).getTime() - new Date(s.startedAt).getTime()) /
                          60000
                      )
                    )
                  : null;
              return (
                <div
                  key={s.id}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`rounded-md px-2 py-0.5 font-semibold ${
                          s.phase === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {s.phase === 'completed' ? 'Concluída' : 'Abortada'}
                      </span>
                      {sub && (
                        <span className="font-semibold" style={{ color: sub.color }}>
                          {sub.name}
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">
                        {formatShortDate(s.startedAt)} · {formatMinutes(s.actualDurationMin)}
                      </span>
                      {ttfoMin !== null && (
                        <span className="text-sky-400">· 1º output em {ttfoMin}m</span>
                      )}
                      <span className="text-[var(--text-muted)]">
                        · {s.interruptions.length} interrup.
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                      {s.title}
                    </div>
                    {s.abortReason && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-rose-400">
                        <AlertOctagon className="h-3 w-3" /> {s.abortReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {s.outputs.map((o, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          o.kind === 'note' && o.refId
                            ? onNavigate('studio', { noteId: o.refId })
                            : undefined
                        }
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        {o.kind === 'note' ? '📝' : o.kind === 'flashcard' ? '🃏' : '🔍'} {o.title}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
