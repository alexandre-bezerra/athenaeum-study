import React, { useEffect, useMemo, useState } from 'react';
import {
  BatteryLow,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Eye,
  Gauge,
  Layers,
  PauseCircle,
  PlayCircle,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { RichMathView } from '../components/RichMathView';
import {
  applyCalibrationAdjustment,
  computeRetrievability,
  createInitialFSRSSnapshot,
  isCardDue,
  previewFSRSGrades,
  State,
} from '../lib/fsrsEngine';
import { buildInterleavedQueue } from '../lib/interleaving';
import { pushToast } from '../lib/notifications';
import { formatShortDate, uid } from '../lib/utils';
import type { ConfidenceLevel, Flashcard, FlashcardKind, RouteId } from '../types/study';

interface FlashcardsViewProps {
  onNavigate: (route: RouteId, payload?: { noteId?: string; questionId?: string }) => void;
}

const KIND_LABELS: Record<FlashcardKind, string> = {
  basic: 'Frente & Verso',
  cloze: 'Cloze (Omissão)',
  proof_steps: 'Passos de Prova',
  question_derived: 'Caderno de Erros',
};

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({ onNavigate }) => {
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.topics.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('default'), []);

  const [tab, setTab] = useState<'review' | 'manage'>('review');
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [interleaveMode, setInterleaveMode] = useState(true);
  const [ignoreLightCap, setIgnoreLightCap] = useState(false);
  const [confidence, setConfidence] = useState<ConfidenceLevel | undefined>(undefined);
  const [revealed, setRevealed] = useState(false);
  const [revealedSteps, setRevealedSteps] = useState(0);
  const [reviewedInSession, setReviewedInSession] = useState(0);

  // New card form state
  const [showCreator, setShowCreator] = useState(false);
  const [newKind, setNewKind] = useState<FlashcardKind>('basic');
  const [newSubjectId, setNewSubjectId] = useState('');
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newStepsText, setNewStepsText] = useState('');

  const targetRetention = settings?.targetRetention ?? 0.9;
  const energyLevel = settings?.energyLevel ?? 'normal';
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const rawDueQueue = useMemo(() => {
    const now = new Date();
    return flashcards
      .filter((c) => {
        if (c.suspended) return false;
        if (filterSubject !== 'all' && c.subjectId !== filterSubject) return false;
        return isCardDue(c.fsrs, now);
      })
      .sort((a, b) => new Date(a.fsrs.due).getTime() - new Date(b.fsrs.due).getTime());
  }, [flashcards, filterSubject]);

  const dueQueue = useMemo(() => {
    let list = rawDueQueue;
    if (energyLevel === 'light' && !ignoreLightCap) {
      // Light mode: prioritize quick non-proof reviews, skip brand-new cards when possible, cap at 10
      const quickReviews = list.filter((c) => c.fsrs.state !== State.New && c.kind !== 'proof_steps');
      list = (quickReviews.length > 0 ? quickReviews : list).slice(0, 10);
    }
    return interleaveMode ? buildInterleavedQueue(list, topics) : list;
  }, [rawDueQueue, energyLevel, ignoreLightCap, interleaveMode, topics]);

  const currentCard = dueQueue[0];

  const grades = useMemo(() => {
    if (!currentCard) return [];
    return previewFSRSGrades(currentCard.fsrs, targetRetention, new Date());
  }, [currentCard, targetRetention]);

  useEffect(() => {
    setRevealed(false);
    setRevealedSteps(0);
    setConfidence(undefined);
  }, [currentCard?.id]);

  // Keyboard shortcuts during review
  useEffect(() => {
    if (tab !== 'review' || !currentCard) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (currentCard.kind === 'proof_steps' && currentCard.steps && revealedSteps < currentCard.steps.length) {
          const nextStep = revealedSteps + 1;
          setRevealedSteps(nextStep);
          if (nextStep >= currentCard.steps.length) setRevealed(true);
        } else {
          setRevealed(true);
        }
      } else if (revealed && ['1', '2', '3', '4'].includes(e.key)) {
        const rating = Number(e.key) as 1 | 2 | 3 | 4;
        const chosen = grades.find((g) => g.rating === rating);
        if (chosen) handleGrade(chosen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, currentCard, revealed, revealedSteps, grades]);

  const handleGrade = async (chosen: (typeof grades)[number]) => {
    if (!currentCard) return;
    const nowIso = new Date().toISOString();
    const { snapshot: calibratedSnap, overconfidentMiss } = applyCalibrationAdjustment(
      chosen.snapshot,
      chosen.rating,
      confidence
    );

    await db.flashcards.update(currentCard.id, {
      fsrs: calibratedSnap,
      updatedAt: nowIso,
    });
    await db.reviewLogs.add({
      id: uid('rl'),
      cardId: currentCard.id,
      subjectId: currentCard.subjectId,
      rating: chosen.rating,
      confidence,
      overconfidentMiss,
      reviewedAt: nowIso,
      scheduledDays: chosen.scheduledDays,
    });
    if (currentCard.topicId) {
      await db.topics.update(currentCard.topicId, { lastStudiedAt: nowIso });
    }
    if (overconfidentMiss) {
      pushToast(
        'Penalidade de Calibração Aplicada',
        'Erro com Alta Confiança detectado — estabilidade reduzida em 30% para eliminar falso domínio.',
        'warning'
      );
    }
    setReviewedInSession((n) => n + 1);
    setRevealed(false);
    setRevealedSteps(0);
    setConfidence(undefined);
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim()) return;
    const nowIso = new Date().toISOString();
    const steps =
      newKind === 'proof_steps'
        ? newStepsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    let front = newFront.trim();
    let back = newBack.trim();
    if (newKind === 'cloze' && /\{\{.+?\}\}/.test(front) && !back) {
      back = front.replace(/\{\{(?:c\d+::)?([^}]+)\}\}/g, '**$1**');
      front = front.replace(/\{\{(?:c\d+::)?([^}]+)\}\}/g, '[ ... ]');
    }

    const card: Flashcard = {
      id: uid('fc'),
      kind: newKind,
      front,
      back: back || (steps ? steps[steps.length - 1] || '' : ''),
      steps,
      subjectId: newSubjectId || subjects[0]?.id,
      tags: [],
      fsrs: createInitialFSRSSnapshot(),
      suspended: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await db.flashcards.add(card);
    setNewFront('');
    setNewBack('');
    setNewStepsText('');
    setShowCreator(false);
    pushToast('Flashcard FSRS criado!', 'Já disponível na sua fila de revisão.', 'success');
  };

  const toggleSuspend = async (card: Flashcard) => {
    await db.flashcards.update(card.id, { suspended: !card.suspended });
  };

  const deleteCard = async (id: string) => {
    await db.flashcards.delete(id);
    pushToast('Flashcard excluído', undefined, 'warning');
  };

  const filteredAllCards = useMemo(
    () =>
      flashcards.filter(
        (c) => filterSubject === 'all' || c.subjectId === filterSubject
      ),
    [flashcards, filterSubject]
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <Layers className="h-6 w-6 text-violet-400" />
            Revisão Espaçada (Algoritmo FSRS)
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Modelo DSR (Dificuldade · Estabilidade · Recuperabilidade) calibrado para retenção alvo de{' '}
            <strong>{Math.round(targetRetention * 100)}%</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInterleaveMode((v) => !v)}
            title="Intercalar tópicos diferentes para evitar blocos monotemáticos"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              interleaveMode
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-400'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            <Shuffle className="h-3.5 w-3.5" />
            Intercalado
          </button>

          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">Todas disciplinas</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('review')}
              className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                tab === 'review' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              Revisar ({dueQueue.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('manage')}
              className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                tab === 'manage' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              Baralho ({filteredAllCards.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCreator((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo Card
          </button>
        </div>
      </div>

      {/* Creator Panel */}
      {showCreator && (
        <form
          onSubmit={handleCreateCard}
          className="space-y-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Criar Flashcard (Suporta Markdown & LaTeX)</h2>
            <div className="flex gap-2">
              <select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as FlashcardKind)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
              >
                <option value="basic">Frente & Verso</option>
                <option value="cloze">Cloze (use {"{{palavra}}"})</option>
                <option value="proof_steps">Demonstração Passo a Passo</option>
              </select>
              <select
                value={newSubjectId}
                onChange={(e) => setNewSubjectId(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                {newKind === 'cloze'
                  ? 'Texto com Omissão (ex.: O limite é {{$L = 0$}})'
                  : 'Frente / Pergunta (LaTeX com $...$)'}
              </label>
              <textarea
                rows={4}
                value={newFront}
                onChange={(e) => setNewFront(e.target.value)}
                placeholder="Ex.: Enuncie o Teorema de Heine-Cantor..."
                className="font-mono-code w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                required
              />
            </div>

            {newKind === 'proof_steps' ? (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Passos da Demonstração (1 passo por linha)
                </label>
                <textarea
                  rows={4}
                  value={newStepsText}
                  onChange={(e) => setNewStepsText(e.target.value)}
                  placeholder={'Passo 1: Assuma que...\nPasso 2: Pela desigualdade triangular...\nPasso 3: Conclua que...'}
                  className="font-mono-code w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  required
                />
              </div>
            ) : (
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  Verso / Resposta {newKind === 'cloze' && '(opcional — gerado automaticamente)'}
                </label>
                <textarea
                  rows={4}
                  value={newBack}
                  onChange={(e) => setNewBack(e.target.value)}
                  placeholder="Ex.: Toda função contínua em um compacto $K \subset \R$ é uniformemente contínua."
                  className="font-mono-code w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  required={newKind === 'basic'}
                />
              </div>
            )}
          </div>

          {newFront.trim() && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Pré-visualização LaTeX
              </div>
              <RichMathView content={newFront} />
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreator(false)}
              className="rounded-xl px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Salvar no Baralho FSRS
            </button>
          </div>
        </form>
      )}

      {/* Energy Level Light Mode Banner */}
      {energyLevel === 'light' && rawDueQueue.length > dueQueue.length && !ignoreLightCap && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-400">
          <span className="inline-flex items-center gap-2">
            <BatteryLow className="h-4 w-4" />
            <strong>Modo Energia Leve ativo:</strong> exibindo {dueQueue.length} revisões curtas prioritárias (de {rawDueQueue.length} vencidas).
          </span>
          <button
            type="button"
            onClick={() => setIgnoreLightCap(true)}
            className="font-semibold underline cursor-pointer"
          >
            Mostrar fila completa
          </button>
        </div>
      )}

      {/* Review Mode */}
      {tab === 'review' ? (
        currentCard ? (
          <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-xl md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-violet-500/15 px-2.5 py-1 font-semibold text-violet-400">
                  {KIND_LABELS[currentCard.kind]}
                </span>
                {currentCard.subjectId && subjectMap.get(currentCard.subjectId) && (
                  <span
                    className="font-semibold"
                    style={{ color: subjectMap.get(currentCard.subjectId)?.color }}
                  >
                    {subjectMap.get(currentCard.subjectId)?.name}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                <span>Fila: {dueQueue.length} restantes</span>
                <span>· Sessão: {reviewedInSession} feitos</span>
                <span>· S={currentCard.fsrs.stability.toFixed(1)}d · D={currentCard.fsrs.difficulty.toFixed(1)}</span>
                {currentCard.sourceNoteId && (
                  <button
                    type="button"
                    onClick={() => onNavigate('studio', { noteId: currentCard.sourceNoteId })}
                    className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Nota origem <ExternalLink className="h-3 w-3" />
                  </button>
                )}
                {currentCard.sourceQuestionId && (
                  <button
                    type="button"
                    onClick={() => onNavigate('questions', { questionId: currentCard.sourceQuestionId })}
                    className="inline-flex items-center gap-1 text-amber-400 hover:underline cursor-pointer"
                  >
                    Ver questão <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Front */}
            <div className="py-7">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                Pergunta / Estímulo
              </div>
              <div className="text-lg">
                <RichMathView content={currentCard.front} editorialSerif />
              </div>
            </div>

            {/* Proof Steps Progressive Reveal */}
            {currentCard.kind === 'proof_steps' && currentCard.steps && (
              <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                    Etapas da Demonstração ({revealedSteps}/{currentCard.steps.length})
                  </span>
                  {revealedSteps < currentCard.steps.length && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = revealedSteps + 1;
                        setRevealedSteps(next);
                        if (next >= currentCard.steps!.length) setRevealed(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition cursor-pointer"
                    >
                      Revelar passo {revealedSteps + 1} (Espaço)
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {currentCard.steps.slice(0, revealedSteps).map((step, idx) => (
                  <div
                    key={idx}
                    className="flex gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 font-mono-code text-xs font-bold text-indigo-400">
                      {idx + 1}
                    </span>
                    <RichMathView content={step} className="text-sm" />
                  </div>
                ))}
              </div>
            )}

            {/* Answer Area */}
            {revealed ? (
              <div className="mt-5 space-y-6 border-t border-[var(--border-subtle)] pt-6">
                {currentCard.kind !== 'proof_steps' && (
                  <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-2">
                      Resposta / Referência
                    </div>
                    <RichMathView content={currentCard.back} editorialSerif />
                  </div>
                )}

                <div>
                  <div className="mb-2.5 text-center text-xs text-[var(--text-muted)]">
                    Quão bem você recuperou este conceito? (Atalhos: teclas 1, 2, 3 ou 4)
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {grades.map((g) => {
                      const style =
                        g.rating === 1
                          ? 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400'
                          : g.rating === 2
                          ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400'
                          : g.rating === 3
                          ? 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400'
                          : 'border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400';
                      return (
                        <button
                          key={g.rating}
                          type="button"
                          onClick={() => handleGrade(g)}
                          className={`flex flex-col items-center rounded-2xl border py-3 px-2 transition cursor-pointer ${style}`}
                        >
                          <span className="text-xs font-bold">
                            [{g.rating}] {g.label}
                          </span>
                          <span className="mt-1 font-mono-code text-[11px] opacity-85">
                            {g.intervalText}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-6 flex flex-col items-center gap-4 border-t border-[var(--border-subtle)] pt-6">
                {/* Pre-answer Confidence Calibration */}
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                    <Gauge className="h-3.5 w-3.5 text-indigo-400" />
                    Confiança antes de ver:
                  </span>
                  {[
                    { val: 1 as ConfidenceLevel, label: 'Baixa' },
                    { val: 2 as ConfidenceLevel, label: 'Média' },
                    { val: 3 as ConfidenceLevel, label: 'Alta' },
                  ].map((c) => (
                    <button
                      key={c.val}
                      type="button"
                      onClick={() => setConfidence(confidence === c.val ? undefined : c.val)}
                      className={`rounded-xl border px-3 py-1 font-semibold transition cursor-pointer ${
                        confidence === c.val
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (currentCard.kind === 'proof_steps' && currentCard.steps) {
                      setRevealedSteps(currentCard.steps.length);
                    }
                    setRevealed(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent)] px-8 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] transition cursor-pointer"
                >
                  <Eye className="h-4 w-4" />
                  Mostrar Resposta Completa (Espaço)
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-16 px-6 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-400" />
            <h2 className="mt-4 text-xl font-bold text-[var(--text-primary)]">
              Fila FSRS Zerada!
            </h2>
            <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
              Você concluiu todas as revisões programadas para agora
              {reviewedInSession > 0 ? ` (${reviewedInSession} cards revisados nesta sessão)` : ''}.
              O algoritmo FSRS reagendou cada card no ponto ótimo antes do esquecimento.
            </p>
            <button
              type="button"
              onClick={() => setTab('manage')}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              Explorar ou criar novos cards
            </button>
          </div>
        )
      ) : (
        /* Manage Deck Tab */
        <div className="space-y-2.5">
          {filteredAllCards.map((card) => {
            const sub = subjectMap.get(card.subjectId || '');
            const due = isCardDue(card.fsrs);
            const ret = Math.round(computeRetrievability(card.fsrs) * 100);
            return (
              <div
                key={card.id}
                className={`flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between ${
                  card.suspended ? 'opacity-55' : ''
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 font-semibold text-[var(--text-secondary)]">
                      {KIND_LABELS[card.kind]}
                    </span>
                    {sub && (
                      <span className="font-semibold" style={{ color: sub.color }}>
                        {sub.name}
                      </span>
                    )}
                    <span className={due ? 'font-semibold text-amber-400' : 'text-[var(--text-muted)]'}>
                      {due ? 'Vencido agora' : `Próxima: ${formatShortDate(card.fsrs.due)}`}
                    </span>
                    {card.fsrs.reps > 0 && (
                      <span className="text-[var(--text-muted)]">
                        · Retenção est.: {ret}% · Reps: {card.fsrs.reps}
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-[var(--text-primary)]">
                    <RichMathView content={card.front} inline />
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleSuspend(card)}
                    title={card.suspended ? 'Reativar card' : 'Suspender card'}
                    className="rounded-lg border border-[var(--border-subtle)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {card.suspended ? (
                      <PlayCircle className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <PauseCircle className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteCard(card.id)}
                    title="Excluir card"
                    className="rounded-lg border border-[var(--border-subtle)] p-2 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
