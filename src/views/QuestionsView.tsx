import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  Gauge,
  HelpCircle,
  Layers,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { RichMathView } from '../components/RichMathView';
import { createInitialFSRSSnapshot } from '../lib/fsrsEngine';
import { buildInterleavedQueue } from '../lib/interleaving';
import { pushToast } from '../lib/notifications';
import { formatShortDate, uid } from '../lib/utils';
import type {
  ConfidenceLevel,
  ErrorRootCause,
  FeynmanGap,
  FeynmanGapCause,
  Question,
  QuestionFormat,
  RouteId,
} from '../types/study';

interface QuestionsViewProps {
  initialQuestionId?: string;
  initialErrorOnly?: boolean;
  onNavigate: (route: RouteId, payload?: { noteId?: string }) => void;
}

const CAUSE_OPTIONS: { value: ErrorRootCause; label: string }[] = [
  { value: 'knowledge_gap', label: 'Lacuna Conceitual / Teórica' },
  { value: 'reading_error', label: 'Erro de Leitura / Atenção' },
  { value: 'distractor_trap', label: 'Armadilha / Distrator' },
  { value: 'calculation_error', label: 'Erro Algébrico / Cálculo' },
];

const GAP_CAUSE_LABELS: Record<FeynmanGapCause, string> = {
  concept: 'Conceito',
  calculation: 'Execução / Cálculo',
  reading: 'Leitura de Enunciado',
  implicit_premise: 'Premissa Implícita',
};

export const QuestionsView: React.FC<QuestionsViewProps> = ({
  initialQuestionId,
  initialErrorOnly = false,
  onNavigate,
}) => {
  const questions = useLiveQuery(() => db.questions.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const gaps = useLiveQuery(() => db.gaps.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.topics.toArray(), []) ?? [];

  const [sectionTab, setSectionTab] = useState<'questions' | 'gaps'>('questions');
  const [interleaveMode, setInterleaveMode] = useState(false);
  const [search, setSearch] = useState('');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterFormat, setFilterFormat] = useState('all');
  const [filterDifficulty, setFilterDifficulty] = useState('all');
  const [errorOnly, setErrorOnly] = useState(initialErrorOnly);
  const [activeId, setActiveId] = useState<string | undefined>(initialQuestionId);

  // Solver state
  const [selectedAnswer, setSelectedAnswer] = useState('');
  const [confidence, setConfidence] = useState<ConfidenceLevel | undefined>(undefined);
  const [openDraft, setOpenDraft] = useState('');
  const [submittedResult, setSubmittedResult] = useState<{ isCorrect: boolean } | null>(null);
  const [rootCause, setRootCause] = useState<ErrorRootCause>('knowledge_gap');
  const [takeaway, setTakeaway] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);

  // Feynman Gap form state
  const [gapTitle, setGapTitle] = useState('');
  const [gapCause, setGapCause] = useState<FeynmanGapCause>('concept');
  const [gapSubjectId, setGapSubjectId] = useState('');
  const [gapAttempt, setGapAttempt] = useState('');
  const [gapClarification, setGapClarification] = useState('');

  // Create Question Modal
  const [showCreate, setShowCreate] = useState(false);
  const [qFormat, setQFormat] = useState<QuestionFormat>('multiple_choice');
  const [qSubjectId, setQSubjectId] = useState('');
  const [qTopicId, setQTopicId] = useState('');
  const [qPrompt, setQPrompt] = useState('');
  const [qOptA, setQOptA] = useState('');
  const [qOptB, setQOptB] = useState('');
  const [qOptC, setQOptC] = useState('');
  const [qOptD, setQOptD] = useState('');
  const [qCorrect, setQCorrect] = useState('A');
  const [qSolution, setQSolution] = useState('');
  const [qSource, setQSource] = useState('');
  const [qDifficulty, setQDifficulty] = useState<1 | 2 | 3 | 4 | 5>(3);

  useEffect(() => {
    if (initialQuestionId) setActiveId(initialQuestionId);
  }, [initialQuestionId]);

  useEffect(() => {
    if (initialErrorOnly) setErrorOnly(true);
  }, [initialErrorOnly]);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  const filteredQuestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = questions.filter((item) => {
      if (errorOnly && !item.inErrorNotebook) return false;
      if (filterSubject !== 'all' && item.subjectId !== filterSubject) return false;
      if (filterFormat !== 'all' && item.format !== filterFormat) return false;
      if (filterDifficulty !== 'all' && item.difficulty !== Number(filterDifficulty)) return false;
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return interleaveMode ? buildInterleavedQueue(list, topics) : list;
  }, [questions, search, errorOnly, filterSubject, filterFormat, filterDifficulty, interleaveMode, topics]);

  useEffect(() => {
    if (!activeId && filteredQuestions.length > 0) {
      setActiveId(filteredQuestions[0].id);
    }
  }, [activeId, filteredQuestions]);

  const activeQuestion = useMemo(
    () => questions.find((q) => q.id === activeId),
    [questions, activeId]
  );

  // Per-question timer
  useEffect(() => {
    setSelectedAnswer('');
    setConfidence(undefined);
    setOpenDraft('');
    setSubmittedResult(null);
    setTakeaway('');
    setElapsedSec(0);

    if (!activeQuestion) return;
    const t = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuestion?.id]);

  const submitObjectiveAnswer = async () => {
    if (!activeQuestion || !selectedAnswer) return;
    const isCorrect = selectedAnswer === activeQuestion.correctAnswer;
    await recordAttempt(activeQuestion, selectedAnswer, isCorrect);
  };

  const submitOpenSelfGrade = async (isCorrect: boolean) => {
    if (!activeQuestion) return;
    await recordAttempt(activeQuestion, openDraft || '(autoavaliação discursiva)', isCorrect);
  };

  const recordAttempt = async (q: Question, answer: string, isCorrect: boolean) => {
    const nowIso = new Date().toISOString();
    const newAttempt = {
      id: uid('att'),
      date: nowIso,
      userAnswer: answer,
      isCorrect,
      timeSpentSec: elapsedSec,
      confidence,
      rootCause: isCorrect ? ('none' as ErrorRootCause) : rootCause,
      takeaway: takeaway.trim() || undefined,
    };

    const nextAttempts = [...q.attempts, newAttempt];
    // Auto-clear from Error Notebook if answered correctly 2 times consecutively!
    const lastTwoCorrect =
      nextAttempts.length >= 2 &&
      nextAttempts[nextAttempts.length - 1].isCorrect &&
      nextAttempts[nextAttempts.length - 2].isCorrect;

    await db.questions.update(q.id, {
      attempts: nextAttempts,
      inErrorNotebook: isCorrect ? (lastTwoCorrect ? false : q.inErrorNotebook) : true,
      updatedAt: nowIso,
    });

    if (q.topicId) {
      await db.topics.update(q.topicId, { lastStudiedAt: nowIso });
    }

    setSubmittedResult({ isCorrect });
    pushToast(
      isCorrect ? 'Resposta Correta!' : 'Adicionada ao Caderno de Erros',
      isCorrect
        ? lastTwoCorrect
          ? '2 acertos seguidos — removida automaticamente do Caderno de Erros!'
          : 'Excelente resolução.'
        : 'Diagnostique a causa raiz abaixo e crie um card FSRS se necessário.',
      isCorrect ? 'success' : 'warning'
    );
  };

  const saveErrorDiagnosis = async () => {
    if (!activeQuestion || activeQuestion.attempts.length === 0) return;
    const updated = [...activeQuestion.attempts];
    const last = updated[updated.length - 1];
    updated[updated.length - 1] = {
      ...last,
      rootCause,
      takeaway: takeaway.trim() || last.takeaway,
    };
    await db.questions.update(activeQuestion.id, {
      attempts: updated,
      inErrorNotebook: true,
      updatedAt: new Date().toISOString(),
    });
    pushToast('Diagnóstico salvo no Caderno de Erros!', undefined, 'success');
  };

  const createCardFromQuestion = async (q: Question) => {
    const nowIso = new Date().toISOString();
    await db.flashcards.add({
      id: uid('fc'),
      kind: 'question_derived',
      front: q.prompt,
      back: `${q.solution}${takeaway ? `\n\n**Lição aprendida:** ${takeaway}` : ''}`,
      subjectId: q.subjectId,
      topicId: q.topicId,
      sourceQuestionId: q.id,
      tags: [...q.tags, 'caderno-de-erros'],
      fsrs: createInitialFSRSSnapshot(),
      suspended: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    pushToast(
      'Card FSRS criado a partir da questão!',
      'Ela agora aparecerá na sua fila de repetição espaçada.',
      'success'
    );
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qPrompt.trim()) return;
    const nowIso = new Date().toISOString();
    const id = uid('q');

    const options =
      qFormat === 'multiple_choice'
        ? [
            { key: 'A', text: qOptA },
            { key: 'B', text: qOptB },
            { key: 'C', text: qOptC },
            { key: 'D', text: qOptD },
          ].filter((o) => o.text.trim())
        : qFormat === 'true_false'
        ? [
            { key: 'C', text: 'Certo' },
            { key: 'E', text: 'Errado' },
          ]
        : undefined;

    const newQ: Question = {
      id,
      prompt: qPrompt.trim(),
      format: qFormat,
      options,
      correctAnswer: qFormat === 'open_latex' ? qSolution.trim() : qCorrect,
      solution: qSolution.trim(),
      subjectId: qSubjectId || subjects[0]?.id || '',
      topicId: qTopicId || undefined,
      source: qSource.trim() || 'Autoral',
      year: new Date().getFullYear(),
      difficulty: qDifficulty,
      tags: [],
      inErrorNotebook: false,
      flagged: false,
      attempts: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await db.questions.add(newQ);
    setActiveId(id);
    setShowCreate(false);
    setQPrompt('');
    setQOptA('');
    setQOptB('');
    setQOptC('');
    setQOptD('');
    setQSolution('');
    pushToast('Questão cadastrada no banco!', undefined, 'success');
  };

  const handleCreateGap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gapTitle.trim()) return;
    const nowIso = new Date().toISOString();
    await db.gaps.add({
      id: uid('gap'),
      title: gapTitle.trim(),
      cause: gapCause,
      feynmanAttempt: gapAttempt.trim(),
      clarification: gapClarification.trim() || undefined,
      subjectId: gapSubjectId || subjects[0]?.id,
      resolved: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setGapTitle('');
    setGapAttempt('');
    setGapClarification('');
    pushToast('Lacuna Feynman registrada!', undefined, 'success');
  };

  const convertGapToCard = async (gap: FeynmanGap) => {
    const nowIso = new Date().toISOString();
    const cardId = uid('fc');
    await db.flashcards.add({
      id: cardId,
      kind: 'basic',
      front: `[Lacuna Feynman · ${GAP_CAUSE_LABELS[gap.cause]}]\n\n${gap.title}`,
      back: `${gap.clarification || gap.feynmanAttempt}`,
      subjectId: gap.subjectId,
      topicId: gap.topicId,
      tags: ['feynman', gap.cause],
      fsrs: createInitialFSRSSnapshot(),
      suspended: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await db.gaps.update(gap.id, { linkedCardId: cardId, updatedAt: nowIso });
    pushToast('Card FSRS criado a partir da lacuna!', undefined, 'success');
  };

  const errorCount = questions.filter((q) => q.inErrorNotebook).length;
  const openGapCount = gaps.filter((g) => !g.resolved).length;

  return (
    <div className="space-y-4 pb-10">
      {/* Header & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <HelpCircle className="h-6 w-6 text-amber-400" />
            Banco de Questões, Erros & Lacunas Feynman
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Questões com calibração de confiança, modo intercalado, Caderno de Erros e log de lacunas Feynman.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSectionTab('questions')}
              className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                sectionTab === 'questions' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              Questões ({questions.length})
            </button>
            <button
              type="button"
              onClick={() => setSectionTab('gaps')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                sectionTab === 'gaps' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Brain className="h-3.5 w-3.5" />
              Lacunas Feynman ({openGapCount})
            </button>
          </div>

          {sectionTab === 'questions' && (
            <>
              <button
                type="button"
                onClick={() => setInterleaveMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  interleaveMode
                    ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-400'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" />
                Intercalar
              </button>

              <button
                type="button"
                onClick={() => setErrorOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  errorOnly
                    ? 'border-rose-500 bg-rose-500/20 text-rose-400'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-rose-500/40'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Caderno de Erros ({errorCount})
              </button>

              <button
                type="button"
                onClick={() => {
                  setQSubjectId(subjects[0]?.id || '');
                  setShowCreate((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova Questão
              </button>
            </>
          )}
        </div>
      </div>

      {sectionTab === 'gaps' ? (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateGap}
            className="space-y-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-400">
              <Brain className="h-4 w-4" />
              Registrar Trava / Lacuna (Técnica de Feynman)
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <input
                value={gapTitle}
                onChange={(e) => setGapTitle(e.target.value)}
                placeholder="Onde exatamente o raciocínio travou? (ex.: passagem do passo indutivo...)"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs sm:col-span-2"
                required
              />
              <select
                value={gapCause}
                onChange={(e) => setGapCause(e.target.value as FeynmanGapCause)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              >
                {Object.entries(GAP_CAUSE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    Causa: {lbl}
                  </option>
                ))}
              </select>
              <select
                value={gapSubjectId}
                onChange={(e) => setGapSubjectId(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              value={gapAttempt}
              onChange={(e) => setGapAttempt(e.target.value)}
              placeholder="Tentativa de explicação simples (Feynman) com suas próprias palavras..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs outline-none focus:border-[var(--accent)]"
              required
            />
            <div className="flex flex-wrap gap-2">
              <input
                value={gapClarification}
                onChange={(e) => setGapClarification(e.target.value)}
                placeholder="Resolução / esclarecimento após consultar a fonte (opcional)"
                className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Salvar Lacuna
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {gaps.map((g) => {
              const sub = subjectMap.get(g.subjectId || '');
              return (
                <div
                  key={g.id}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    g.resolved
                      ? 'border-emerald-500/30 bg-emerald-500/5 opacity-75'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-400">
                        {GAP_CAUSE_LABELS[g.cause]}
                      </span>
                      {sub && (
                        <span className="font-semibold" style={{ color: sub.color }}>
                          {sub.name}
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">{formatShortDate(g.createdAt)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => convertGapToCard(g)}
                        className="inline-flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-2.5 py-1 text-[11px] font-semibold text-violet-400 hover:bg-violet-500/20 cursor-pointer"
                      >
                        <Layers className="h-3 w-3" />
                        {g.linkedCardId ? 'Criar outro Card' : 'Virar Card FSRS'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          db.gaps.update(g.id, {
                            resolved: !g.resolved,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          g.resolved
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                            : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-emerald-400'
                        }`}
                      >
                        {g.resolved ? 'Resolvida ✓' : 'Marcar Resolvida'}
                      </button>
                      <button
                        type="button"
                        onClick={() => db.gaps.delete(g.id)}
                        className="rounded-lg border border-[var(--border-subtle)] p-1 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">{g.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    <strong>Explicação Feynman:</strong> {g.feynmanAttempt}
                  </p>
                  {g.clarification && (
                    <p className="rounded-xl bg-[var(--bg-elevated)] p-2.5 text-xs text-emerald-400">
                      <strong>Esclarecimento:</strong> {g.clarification}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar enunciado, banca, livro ou tag..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <select
          value={filterSubject}
          onChange={(e) => setFilterSubject(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Todas disciplinas</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={filterFormat}
          onChange={(e) => setFilterFormat(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Todos formatos</option>
          <option value="multiple_choice">Múltipla Escolha</option>
          <option value="true_false">Certo / Errado</option>
          <option value="open_latex">Discursiva / LaTeX</option>
        </select>
        <select
          value={filterDifficulty}
          onChange={(e) => setFilterDifficulty(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Dificuldade</option>
          {[1, 2, 3, 4, 5].map((d) => (
            <option key={d} value={d}>
              Nível {d}/5
            </option>
          ))}
        </select>
      </div>

      {/* Create Question Form */}
      {showCreate && (
        <form
          onSubmit={handleCreateQuestion}
          className="space-y-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Cadastrar Nova Questão</h2>
            <div className="flex flex-wrap gap-2">
              <select
                value={qFormat}
                onChange={(e) => {
                  const f = e.target.value as QuestionFormat;
                  setQFormat(f);
                  setQCorrect(f === 'true_false' ? 'C' : 'A');
                }}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
              >
                <option value="multiple_choice">Múltipla Escolha</option>
                <option value="true_false">Certo / Errado</option>
                <option value="open_latex">Discursiva / Demonstração LaTeX</option>
              </select>
              <select
                value={qSubjectId}
                onChange={(e) => setQSubjectId(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={qTopicId}
                onChange={(e) => setQTopicId(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
              >
                <option value="">Assunto (opcional)</option>
                {topics
                  .filter((t) => t.subjectId === qSubjectId)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
              <input
                value={qSource}
                onChange={(e) => setQSource(e.target.value)}
                placeholder="Fonte/Banca/Livro"
                className="w-40 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
              />
              <select
                value={qDifficulty}
                onChange={(e) => setQDifficulty(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    Dificuldade {n}/5
                  </option>
                ))}
              </select>
            </div>
          </div>

          <textarea
            rows={3}
            value={qPrompt}
            onChange={(e) => setQPrompt(e.target.value)}
            placeholder="Enunciado da questão (suporta LaTeX com $...$ e $$...$$)..."
            className="font-mono-code w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs outline-none focus:border-[var(--accent)]"
            required
          />

          {qFormat === 'multiple_choice' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input value={qOptA} onChange={(e) => setQOptA(e.target.value)} placeholder="Alternativa A" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs" required />
              <input value={qOptB} onChange={(e) => setQOptB(e.target.value)} placeholder="Alternativa B" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs" required />
              <input value={qOptC} onChange={(e) => setQOptC(e.target.value)} placeholder="Alternativa C" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs" />
              <input value={qOptD} onChange={(e) => setQOptD(e.target.value)} placeholder="Alternativa D" className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs" />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            {qFormat !== 'open_latex' && (
              <select
                value={qCorrect}
                onChange={(e) => setQCorrect(e.target.value)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold"
              >
                {qFormat === 'true_false' ? (
                  <>
                    <option value="C">Gabarito: Certo</option>
                    <option value="E">Gabarito: Errado</option>
                  </>
                ) : (
                  <>
                    <option value="A">Gabarito: A</option>
                    <option value="B">Gabarito: B</option>
                    <option value="C">Gabarito: C</option>
                    <option value="D">Gabarito: D</option>
                  </>
                )}
              </select>
            )}
            <textarea
              rows={2}
              value={qSolution}
              onChange={(e) => setQSolution(e.target.value)}
              placeholder="Resolução comentada / Demonstração gabarito (suporta LaTeX)..."
              className="font-mono-code rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs outline-none sm:col-span-3"
              required
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-xl px-3 py-1.5 text-xs text-[var(--text-secondary)] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Salvar Questão
            </button>
          </div>
        </form>
      )}

      {/* Split Workspace: List + Interactive Solver */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left List */}
        <div className="space-y-2 lg:col-span-4 max-h-[70vh] overflow-y-auto pr-1">
          {filteredQuestions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
              Nenhuma questão encontrada com os filtros atuais.
            </div>
          ) : (
            filteredQuestions.map((q) => {
              const sub = subjectMap.get(q.subjectId);
              const lastAttempt = q.attempts[q.attempts.length - 1];
              const isSelected = q.id === activeQuestion?.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setActiveId(q.id)}
                  className={`w-full rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="font-semibold" style={{ color: sub?.color }}>
                      {sub?.name || 'Geral'} · {q.source}
                    </span>
                    <div className="flex items-center gap-1">
                      {q.inErrorNotebook && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-400">
                          ERRO
                        </span>
                      )}
                      <span className="font-mono-code text-[var(--text-muted)]">
                        {'★'.repeat(q.difficulty)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-xs text-[var(--text-primary)]">
                    <RichMathView content={q.prompt} inline />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                    <span>
                      {q.format === 'open_latex'
                        ? 'Discursiva LaTeX'
                        : q.format === 'true_false'
                        ? 'Certo / Errado'
                        : 'Múltipla Escolha'}
                    </span>
                    {lastAttempt && (
                      <span className={lastAttempt.isCorrect ? 'text-emerald-400' : 'text-rose-400'}>
                        {lastAttempt.isCorrect ? 'Última: Acertou' : 'Última: Errou'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Interactive Solver */}
        <div className="lg:col-span-8">
          {activeQuestion ? (
            <div className="rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-5">
              {/* Top Meta */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-lg px-2.5 py-1 font-semibold"
                    style={{
                      backgroundColor: `${subjectMap.get(activeQuestion.subjectId)?.color || '#6366f1'}22`,
                      color: subjectMap.get(activeQuestion.subjectId)?.color || '#818cf8',
                    }}
                  >
                    {subjectMap.get(activeQuestion.subjectId)?.name}
                  </span>
                  {activeQuestion.topicId && topicMap.get(activeQuestion.topicId) && (
                    <span className="text-[var(--text-secondary)]">
                      › {topicMap.get(activeQuestion.topicId)?.name}
                    </span>
                  )}
                  <span className="text-[var(--text-muted)]">· {activeQuestion.source}</span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 font-mono-code text-[11px] text-[var(--text-secondary)]">
                    <Clock className="h-3 w-3" />
                    {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      db.questions.update(activeQuestion.id, { flagged: !activeQuestion.flagged })
                    }
                    className={`rounded-lg border border-[var(--border-subtle)] p-1.5 cursor-pointer ${
                      activeQuestion.flagged ? 'text-amber-400' : 'text-[var(--text-muted)]'
                    }`}
                    title="Marcar para revisão"
                  >
                    <Flag className="h-3.5 w-3.5" />
                  </button>

                  {activeQuestion.linkedNoteId && (
                    <button
                      type="button"
                      onClick={() => onNavigate('studio', { noteId: activeQuestion.linkedNoteId })}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                    >
                      Nota <ExternalLink className="h-3 w-3" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      await db.questions.delete(activeQuestion.id);
                      setActiveId(undefined);
                      pushToast('Questão removida', undefined, 'warning');
                    }}
                    className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Prompt */}
              <div className="text-base">
                <RichMathView content={activeQuestion.prompt} editorialSerif />
              </div>

              {/* Answer Input Area */}
              {activeQuestion.format === 'open_latex' ? (
                <div className="space-y-3">
                  <textarea
                    rows={4}
                    value={openDraft}
                    onChange={(e) => setOpenDraft(e.target.value)}
                    placeholder="Escreva seu rascunho de resolução / demonstração em LaTeX ($...$)..."
                    className="font-mono-code w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  {openDraft.trim() && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
                      <RichMathView content={openDraft} />
                    </div>
                  )}
                  {!submittedResult && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => submitOpenSelfGrade(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Ver Gabarito — Acertei
                      </button>
                      <button
                        type="button"
                        onClick={() => submitOpenSelfGrade(false)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                      >
                        <XCircle className="h-4 w-4" />
                        Ver Gabarito — Errei / Incompleta
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeQuestion.options?.map((opt) => {
                    const isPicked = selectedAnswer === opt.key;
                    const isRight = submittedResult && opt.key === activeQuestion.correctAnswer;
                    const isWrongPicked =
                      submittedResult && isPicked && opt.key !== activeQuestion.correctAnswer;

                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={Boolean(submittedResult)}
                        onClick={() => setSelectedAnswer(opt.key)}
                        className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                          isRight
                            ? 'border-emerald-500 bg-emerald-500/15'
                            : isWrongPicked
                            ? 'border-rose-500 bg-rose-500/15'
                            : isPicked
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono-code text-xs font-bold">
                          {opt.key}
                        </span>
                        <div className="text-sm text-[var(--text-primary)]">
                          <RichMathView content={opt.text} inline />
                        </div>
                      </button>
                    );
                  })}

                  {!submittedResult && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <Gauge className="h-3.5 w-3.5 text-indigo-400" />
                        <span className="text-[var(--text-muted)]">Confiança:</span>
                        {[
                          { val: 1 as ConfidenceLevel, label: 'Baixa' },
                          { val: 2 as ConfidenceLevel, label: 'Média' },
                          { val: 3 as ConfidenceLevel, label: 'Alta' },
                        ].map((c) => (
                          <button
                            key={c.val}
                            type="button"
                            onClick={() => setConfidence(confidence === c.val ? undefined : c.val)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                              confidence === c.val
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={!selectedAnswer}
                        onClick={submitObjectiveAnswer}
                        className="rounded-xl bg-[var(--accent)] px-6 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                      >
                        Responder e Corrigir
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Commented Solution & Error Notebook Diagnosis */}
              {submittedResult && (
                <div className="space-y-4 border-t border-[var(--border-subtle)] pt-5">
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                        Resolução Comentada (Gabarito: {activeQuestion.format === 'open_latex' ? 'Modelo' : activeQuestion.correctAnswer})
                      </span>
                      <button
                        type="button"
                        onClick={() => createCardFromQuestion(activeQuestion)}
                        className="inline-flex items-center gap-1 rounded-lg bg-violet-500/20 px-2.5 py-1 text-[11px] font-semibold text-violet-300 hover:bg-violet-500/30 cursor-pointer"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Transformar em Card FSRS
                      </button>
                    </div>
                    <div className="mt-2 text-sm">
                      <RichMathView content={activeQuestion.solution} />
                    </div>
                  </div>

                  {!submittedResult.isCorrect && (
                    <div className="rounded-2xl border border-rose-500/35 bg-rose-500/5 p-4 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-400">
                        <Sparkles className="h-4 w-4" />
                        Diagnóstico do Caderno de Erros
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <select
                          value={rootCause}
                          onChange={(e) => setRootCause(e.target.value as ErrorRootCause)}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
                        >
                          {CAUSE_OPTIONS.map((c) => (
                            <option key={c.value} value={c.value}>
                              Causa: {c.label}
                            </option>
                          ))}
                        </select>
                        <input
                          value={takeaway}
                          onChange={(e) => setTakeaway(e.target.value)}
                          placeholder="Lição aprendida em 1 frase para nunca mais errar..."
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={saveErrorDiagnosis}
                        className="rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                      >
                        Registrar Diagnóstico
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Past Error Takeaways History */}
              {activeQuestion.attempts.some((a) => a.takeaway) && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                    Anotações do seu Caderno de Erros
                  </div>
                  {activeQuestion.attempts
                    .filter((a) => a.takeaway)
                    .map((a) => (
                      <div key={a.id} className="text-xs text-[var(--text-secondary)]">
                        • {a.takeaway}
                      </div>
                    ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-3xl border border-dashed border-[var(--border-subtle)] text-sm text-[var(--text-muted)]">
              Selecione uma questão ao lado ou cadastre uma nova.
            </div>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
};
