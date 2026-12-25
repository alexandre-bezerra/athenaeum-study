import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookMarked,
  Check,
  CheckCircle2,
  FolderPlus,
  Gauge,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { db } from '../db/database';
import { inferPipelineStage } from '../lib/atomicValidator';
import { computeRetrievability } from '../lib/fsrsEngine';
import { pushToast } from '../lib/notifications';
import { addDays, daysBetween, formatMinutes, toDateKey, uid } from '../lib/utils';

const ROOT_CAUSE_LABELS: Record<string, { label: string; color: string }> = {
  knowledge_gap: { label: 'Lacuna Conceitual', color: '#f43f5e' },
  reading_error: { label: 'Erro de Leitura', color: '#f59e0b' },
  distractor_trap: { label: 'Armadilha / Distrator', color: '#a855f7' },
  calculation_error: { label: 'Erro Algébrico / Cálculo', color: '#3b82f6' },
};

const SUBJECT_PALETTE = ['#6366f1', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#ef4444'];

export const RetrospectiveView: React.FC = () => {
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.topics.toArray(), []) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.studySessions.toArray(), []) ?? [];
  const reviewLogs = useLiveQuery(() => db.reviewLogs.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const guidedSessions = useLiveQuery(() => db.guidedSessions.toArray(), []) ?? [];

  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [showNewSubject, setShowNewSubject] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [newSubCode, setNewSubCode] = useState('');
  const [newSubHours, setNewSubHours] = useState(5);

  const [addingTopicFor, setAddingTopicFor] = useState<string | null>(null);
  const [newTopicName, setNewTopicName] = useState('');
  const [newTopicImp, setNewTopicImp] = useState<1 | 2 | 3 | 4 | 5>(4);

  // Subject edit / delete confirmation state
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubName, setEditSubName] = useState('');
  const [editSubCode, setEditSubCode] = useState('');
  const [editSubHours, setEditSubHours] = useState(5);
  const [confirmDeleteSubId, setConfirmDeleteSubId] = useState<string | null>(null);

  const now = new Date();

  // Compute Retrospective Mastery Matrix
  const matrixRows = useMemo(() => {
    const subMap = new Map(subjects.map((s) => [s.id, s]));
    return topics
      .filter((t) => selectedSubject === 'all' || t.subjectId === selectedSubject)
      .map((t) => {
        const sub = subMap.get(t.subjectId);
        const tQuestions = questions.filter((q) => q.topicId === t.id);
        const attempts = tQuestions.flatMap((q) => q.attempts);
        const correctCount = attempts.filter((a) => a.isCorrect).length;
        const qAcc = attempts.length > 0 ? Math.round((correctCount / attempts.length) * 100) : null;

        const tCards = flashcards.filter((c) => c.topicId === t.id && !c.suspended);
        const cardRet =
          tCards.length > 0
            ? Math.round(
                (tCards.reduce((acc, c) => acc + computeRetrievability(c.fsrs, now), 0) /
                  tCards.length) *
                  100
              )
            : null;

        let mastery = t.manualConfidence ?? 50;
        if (qAcc !== null && cardRet !== null) mastery = Math.round(qAcc * 0.55 + cardRet * 0.45);
        else if (qAcc !== null) mastery = qAcc;
        else if (cardRet !== null) mastery = cardRet;

        const daysSince = t.lastStudiedAt ? daysBetween(t.lastStudiedAt, now) : 14;
        const band: 'red' | 'amber' | 'green' =
          mastery < 60 ? 'red' : mastery < 80 ? 'amber' : 'green';

        return {
          topic: t,
          subject: sub,
          qTotal: attempts.length,
          qAcc,
          cardCount: tCards.length,
          cardRet,
          mastery,
          band,
          daysSince,
        };
      })
      .sort((a, b) => a.mastery - b.mastery || b.daysSince - a.daysSince);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjects, topics, questions, flashcards, selectedSubject]);

  // 12-week Heatmap (84 days)
  const heatmapDays = useMemo(() => {
    const minutesByDate = new Map<string, number>();
    for (const s of sessions) {
      const k = toDateKey(new Date(s.startedAt));
      minutesByDate.set(k, (minutesByDate.get(k) || 0) + s.durationMin);
    }
    for (const r of reviewLogs) {
      const k = toDateKey(new Date(r.reviewedAt));
      minutesByDate.set(k, (minutesByDate.get(k) || 0) + 2);
    }

    const days: { dateKey: string; mins: number; level: number }[] = [];
    for (let i = 83; i >= 0; i--) {
      const d = addDays(now, -i);
      const k = toDateKey(d);
      const mins = minutesByDate.get(k) || 0;
      const level = mins === 0 ? 0 : mins < 30 ? 1 : mins < 75 ? 2 : mins < 130 ? 3 : 4;
      days.push({ dateKey: k, mins, level });
    }
    return days;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, reviewLogs]);

  // Hours by subject (last 14 days)
  const subjectHoursData = useMemo(() => {
    const cutoff = addDays(now, -14).getTime();
    return subjects.map((s) => {
      const mins = sessions
        .filter((ses) => ses.subjectId === s.id && new Date(ses.startedAt).getTime() >= cutoff)
        .reduce((acc, ses) => acc + ses.durationMin, 0);
      return {
        name: s.name.length > 15 ? s.name.slice(0, 14) + '…' : s.name,
        horas: +(mins / 60).toFixed(1),
        color: s.color,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjects, sessions]);

  // Root-cause errors breakdown
  const errorCauseData = useMemo(() => {
    const counts: Record<string, number> = {
      knowledge_gap: 0,
      reading_error: 0,
      distractor_trap: 0,
      calculation_error: 0,
    };
    for (const q of questions) {
      for (const a of q.attempts) {
        if (!a.isCorrect && a.rootCause && counts[a.rootCause] !== undefined) {
          counts[a.rootCause]++;
        }
      }
    }
    return Object.entries(ROOT_CAUSE_LABELS).map(([key, meta]) => ({
      name: meta.label,
      quantidade: counts[key] || 0,
      color: meta.color,
    }));
  }, [questions]);

  // 14-day FSRS Forecast
  const fsrsForecast = useMemo(() => {
    const buckets: { dia: string; cards: number }[] = [];
    for (let i = 0; i < 14; i++) {
      const d = addDays(now, i);
      const k = toDateKey(d);
      const count = flashcards.filter((c) => {
        if (c.suspended) return false;
        const dueKey = toDateKey(new Date(c.fsrs.due));
        if (i === 0) return dueKey <= k;
        return dueKey === k;
      }).length;
      buckets.push({
        dia: i === 0 ? 'Hoje' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
        cards: count,
      });
    }
    return buckets;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flashcards]);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubName.trim()) return;
    await db.subjects.add({
      id: uid('sub'),
      name: newSubName.trim(),
      code: newSubCode.trim().toUpperCase() || 'EST-100',
      color: SUBJECT_PALETTE[subjects.length % SUBJECT_PALETTE.length],
      description: '',
      targetHoursPerWeek: newSubHours,
      createdAt: new Date().toISOString(),
    });
    setNewSubName('');
    setNewSubCode('');
    setShowNewSubject(false);
    pushToast('Disciplina criada!', undefined, 'success');
  };

  const handleCreateTopic = async (subjectId: string) => {
    if (!newTopicName.trim()) return;
    await db.topics.add({
      id: uid('top'),
      subjectId,
      name: newTopicName.trim(),
      importance: newTopicImp,
      lastStudiedAt: new Date().toISOString(),
      manualConfidence: 50,
    });
    setNewTopicName('');
    setAddingTopicFor(null);
    pushToast('Assunto adicionado à matriz!', undefined, 'success');
  };

  const handleSaveSubjectEdit = async (subId: string) => {
    if (!editSubName.trim()) return;
    await db.subjects.update(subId, {
      name: editSubName.trim(),
      code: editSubCode.trim().toUpperCase() || 'EST-100',
      targetHoursPerWeek: Math.max(1, editSubHours),
    });
    setEditingSubId(null);
    pushToast('Disciplina atualizada!', undefined, 'success');
  };

  const handleDeleteSubject = async (subId: string, subName: string) => {
    // Delete subject + its topics one by one so Cloud Sync records tombstones cleanly
    const subTopics = await db.topics.where('subjectId').equals(subId).toArray();
    const topicIds = new Set(subTopics.map((t) => t.id));
    for (const t of subTopics) {
      await db.topics.delete(t.id);
    }

    // Safely unlink references in notes, readings, flashcards, scheduleBlocks, sessions, gaps
    const allNotes = await db.notes.where('subjectId').equals(subId).toArray();
    for (const n of allNotes) {
      await db.notes.update(n.id, { subjectId: undefined, topicId: undefined });
    }
    const allReadings = await db.readings.toArray();
    for (const r of allReadings) {
      const hasInList = r.subjectIds?.includes(subId);
      if (r.subjectId === subId || hasInList) {
        const nextIds = (r.subjectIds ?? (r.subjectId ? [r.subjectId] : [])).filter(
          (id) => id !== subId
        );
        await db.readings.update(r.id, {
          subjectId: nextIds[0],
          subjectIds: nextIds,
        });
      }
    }
    const allCards = await db.flashcards.where('subjectId').equals(subId).toArray();
    for (const c of allCards) {
      await db.flashcards.update(c.id, { subjectId: undefined, topicId: undefined });
    }
    const allBlocks = await db.scheduleBlocks.where('subjectId').equals(subId).toArray();
    for (const b of allBlocks) {
      await db.scheduleBlocks.update(b.id, { subjectId: undefined });
    }
    const allSessions = await db.studySessions.where('subjectId').equals(subId).toArray();
    for (const s of allSessions) {
      await db.studySessions.update(s.id, { subjectId: undefined, topicId: undefined });
    }
    const allGaps = await db.gaps.where('subjectId').equals(subId).toArray();
    for (const g of allGaps) {
      await db.gaps.update(g.id, { subjectId: undefined, topicId: undefined });
    }
    const allQuestions = await db.questions.where('subjectId').equals(subId).toArray();
    for (const q of allQuestions) {
      await db.questions.update(q.id, {
        subjectId: '',
        topicId: q.topicId && topicIds.has(q.topicId) ? undefined : q.topicId,
      });
    }

    await db.subjects.delete(subId);
    await db.settings.update('default', { demoSeedCompleted: true });

    if (selectedSubject === subId) setSelectedSubject('all');
    setConfirmDeleteSubId(null);
    pushToast(
      `Disciplina "${subName}" excluída!`,
      `${subTopics.length} assunto(s) removido(s). Suas notas e cards foram preservados como "Geral".`,
      'warning'
    );
  };

  const handleDeleteTopic = async (topicId: string, topicName: string) => {
    await db.topics.delete(topicId);
    pushToast(`Assunto "${topicName}" removido`, undefined, 'warning');
  };

  const logActiveRecallCheck = async (topicId: string, confidence: number) => {
    await db.topics.update(topicId, {
      manualConfidence: confidence,
      lastStudiedAt: new Date().toISOString(),
    });
    pushToast('Revisão retrospectiva registrada!', `Nível de recall atualizado para ${confidence}%.`, 'success');
  };

  const totalMinutes14d = sessions
    .filter((s) => new Date(s.startedAt).getTime() >= addDays(now, -14).getTime())
    .reduce((acc, s) => acc + s.durationMin, 0);

  // Domain Cognitive Telemetry (Anti-Vanity)
  const telemetry = useMemo(() => {
    const qAttempts = questions.flatMap((q) => q.attempts);
    const totalRecallEvents = reviewLogs.length + qAttempts.length;
    const successfulRecalls =
      reviewLogs.filter((r) => r.rating >= 3).length +
      qAttempts.filter((a) => a.isCorrect).length;
    const recallRate =
      totalRecallEvents > 0 ? Math.round((successfulRecalls / totalRecallEvents) * 100) : null;

    // Confidence calibration buckets (1=Baixa, 2=Média, 3=Alta)
    const buckets: Record<1 | 2 | 3, { total: number; correct: number }> = {
      1: { total: 0, correct: 0 },
      2: { total: 0, correct: 0 },
      3: { total: 0, correct: 0 },
    };
    let overconfidentMisses = 0;

    for (const r of reviewLogs) {
      if (r.confidence) {
        buckets[r.confidence].total++;
        if (r.rating >= 3) buckets[r.confidence].correct++;
        if (r.overconfidentMiss || (r.confidence === 3 && r.rating === 1)) {
          overconfidentMisses++;
        }
      }
    }
    for (const a of qAttempts) {
      if (a.confidence) {
        buckets[a.confidence].total++;
        if (a.isCorrect) buckets[a.confidence].correct++;
        if (a.confidence === 3 && !a.isCorrect) overconfidentMisses++;
      }
    }

    const calibrationData = [
      {
        nivel: 'Conf. Baixa',
        acerto: buckets[1].total > 0 ? Math.round((buckets[1].correct / buckets[1].total) * 100) : 0,
        esperado: 40,
        n: buckets[1].total,
      },
      {
        nivel: 'Conf. Média',
        acerto: buckets[2].total > 0 ? Math.round((buckets[2].correct / buckets[2].total) * 100) : 0,
        esperado: 70,
        n: buckets[2].total,
      },
      {
        nivel: 'Conf. Alta',
        acerto: buckets[3].total > 0 ? Math.round((buckets[3].correct / buckets[3].total) * 100) : 0,
        esperado: 92,
        n: buckets[3].total,
      },
    ];

    // Seed -> Published/Artifact Conversion Rate
    const publishedCount = notes.filter((n) => inferPipelineStage(n) === 'published').length;
    const conversionRate = notes.length > 0 ? Math.round((publishedCount / notes.length) * 100) : 0;

    // Average Time-to-First-Output (minutes) across guided 30/40/30 sessions
    const ttfoValues = guidedSessions
      .filter((s) => s.firstOutputAt && s.startedAt)
      .map((s) =>
        Math.max(
          1,
          Math.round(
            (new Date(s.firstOutputAt!).getTime() - new Date(s.startedAt).getTime()) / 60000
          )
        )
      );
    const avgTtfoMin =
      ttfoValues.length > 0
        ? Math.round(ttfoValues.reduce((a, b) => a + b, 0) / ttfoValues.length)
        : null;

    // Stagnation / Leech detector
    const leechCards = flashcards.filter(
      (c) => !c.suspended && (c.fsrs.lapses >= 2 || (c.fsrs.reps >= 4 && c.fsrs.stability < 3))
    );
    const stagnantNotes = notes.filter(
      (n) => inferPipelineStage(n) !== 'published' && daysBetween(n.updatedAt, now) >= 7
    );

    return {
      recallRate,
      totalRecallEvents,
      overconfidentMisses,
      calibrationData,
      publishedCount,
      conversionRate,
      avgTtfoMin,
      leechCards,
      stagnantNotes,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questions, reviewLogs, notes, guidedSessions, flashcards]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Matriz Retrospectiva & Analytics Cognitivos
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Domínio real baseado em <em>active recall</em> (acerto em questões + retenção FSRS), combatendo a ilusão de competência.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewSubject((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] transition cursor-pointer"
        >
          <FolderPlus className="h-4 w-4" />
          Nova Disciplina
        </button>
      </div>

      {showNewSubject && (
        <form
          onSubmit={handleCreateSubject}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:grid-cols-4"
        >
          <input
            value={newSubName}
            onChange={(e) => setNewSubName(e.target.value)}
            placeholder="Nome da disciplina (ex.: Cálculo III)"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)] sm:col-span-2"
            required
          />
          <input
            value={newSubCode}
            onChange={(e) => setNewSubCode(e.target.value)}
            placeholder="Código (ex.: MAT-210)"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={40}
              value={newSubHours}
              onChange={(e) => setNewSubHours(Number(e.target.value))}
              className="w-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none"
              title="Meta semanal em horas"
            />
            <button
              type="submit"
              className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              Salvar
            </button>
          </div>
        </form>
      )}

      {/* Manage Subjects Grid (Edit / Delete) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-indigo-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Gerenciar Disciplinas ({subjects.length})
            </h2>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">
            Clique para filtrar · use os ícones para renomear ou excluir
          </span>
        </div>

        {subjects.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Nenhuma disciplina cadastrada. Clique em <strong>Nova Disciplina</strong> acima para criar a sua.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {subjects.map((sub) => {
              const topicCount = topics.filter((t) => t.subjectId === sub.id).length;
              const isEditing = editingSubId === sub.id;
              const isConfirming = confirmDeleteSubId === sub.id;

              if (isEditing) {
                return (
                  <div
                    key={sub.id}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--accent)] bg-[var(--bg-elevated)] p-3 text-xs"
                  >
                    <input
                      value={editSubName}
                      onChange={(e) => setEditSubName(e.target.value)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none"
                      placeholder="Nome da disciplina"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        value={editSubCode}
                        onChange={(e) => setEditSubCode(e.target.value)}
                        className="w-24 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
                        placeholder="Código"
                      />
                      <input
                        type="number"
                        min={1}
                        max={40}
                        value={editSubHours}
                        onChange={(e) => setEditSubHours(Number(e.target.value))}
                        className="w-16 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs"
                        title="Meta semanal (h)"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveSubjectEdit(sub.id)}
                        className="ml-auto rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-500 cursor-pointer"
                        title="Salvar"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSubId(null)}
                        className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] cursor-pointer"
                        title="Cancelar"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={sub.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition ${
                    selectedSubject === sub.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSubject(selectedSubject === sub.id ? 'all' : sub.id)
                    }
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span className="truncate text-xs font-bold text-[var(--text-primary)]">
                        {sub.name}
                      </span>
                    </div>
                    <div className="mt-0.5 pl-4 text-[11px] text-[var(--text-muted)]">
                      {sub.code} · {topicCount} assunto{topicCount === 1 ? '' : 's'} · {sub.targetHoursPerWeek}h/sem
                    </div>
                  </button>

                  {isConfirming ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDeleteSubject(sub.id, sub.name)}
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-500 cursor-pointer"
                      >
                        Excluir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSubId(null)}
                        className="rounded-lg border border-[var(--border-subtle)] px-1.5 py-1 text-[10px] text-[var(--text-muted)] cursor-pointer"
                      >
                        Não
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSubId(sub.id);
                          setEditSubName(sub.name);
                          setEditSubCode(sub.code);
                          setEditSubHours(sub.targetHoursPerWeek);
                        }}
                        title="Editar disciplina"
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSubId(sub.id)}
                        title="Excluir disciplina"
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Domain Cognitive Telemetry (Anti-Vanity) */}
      <section className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Recuperação Sem Consulta</span>
              <Sparkles className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {telemetry.recallRate !== null ? `${telemetry.recallRate}%` : '—'}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Baseado em {telemetry.totalRecallEvents} testes (FSRS + Questões)
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Falsos Domínios (Alta Conf.)</span>
              <Gauge className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {telemetry.overconfidentMisses}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Erros cometidos com confiança declarada Alta
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Conversão p/ Publicada</span>
              <TrendingUp className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {telemetry.conversionRate}%
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              {telemetry.publishedCount} de {notes.length} notas · 1º output:{' '}
              {telemetry.avgTtfoMin !== null ? `${telemetry.avgTtfoMin}m` : '—'}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Radar de Estagnação</span>
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {telemetry.leechCards.length + telemetry.stagnantNotes.length}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              {telemetry.leechCards.length} cards leeches · {telemetry.stagnantNotes.length} notas paradas ≥7d
            </div>
          </div>
        </div>

        {/* Calibration Bar */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-indigo-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Calibração Metacognitiva (Confiança Declarada vs. Acerto Real)
              </h3>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Ideal: Conf. Baixa ~40% · Média ~70% · Alta ~92%
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {telemetry.calibrationData.map((row) => (
              <div
                key={row.nivel}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">{row.nivel}</span>
                  <span className="font-mono-code text-[11px] text-[var(--text-muted)]">
                    n={row.n}
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono-code text-lg font-bold text-[var(--accent)]">
                    {row.n > 0 ? `${row.acerto}%` : '—'}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    alvo ~{row.esperado}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                  <div
                    className="h-full rounded-full bg-indigo-500"
                    style={{ width: `${row.n > 0 ? row.acerto : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Retrospective Revision Table */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Tabela Retrospectiva por Assunto (Vermelho / Âmbar / Verde)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none"
            >
              <option value="all">Todas as disciplinas ({subjects.length})</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {subjects.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setAddingTopicFor(
                    selectedSubject === 'all' ? subjects[0].id : selectedSubject
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Novo Assunto
              </button>
            )}
          </div>
        </div>

        {addingTopicFor && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3">
            <select
              value={addingTopicFor}
              onChange={(e) => setAddingTopicFor(e.target.value)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              value={newTopicName}
              onChange={(e) => setNewTopicName(e.target.value)}
              placeholder="Nome do assunto / capítulo..."
              className="min-w-[220px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none"
            />
            <select
              value={newTopicImp}
              onChange={(e) => setNewTopicImp(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value={5}>Peso 5 (Crítico)</option>
              <option value={4}>Peso 4 (Alto)</option>
              <option value={3}>Peso 3 (Médio)</option>
              <option value={2}>Peso 2</option>
              <option value={1}>Peso 1</option>
            </select>
            <button
              type="button"
              onClick={() => handleCreateTopic(addingTopicFor)}
              className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Adicionar
            </button>
            <button
              type="button"
              onClick={() => setAddingTopicFor(null)}
              className="rounded-lg px-2 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="pb-2.5 pr-4">Assunto / Disciplina</th>
                <th className="pb-2.5 px-3">Questões</th>
                <th className="pb-2.5 px-3">Retenção FSRS</th>
                <th className="pb-2.5 px-3">Último Contato</th>
                <th className="pb-2.5 px-3">Domínio Real</th>
                <th className="pb-2.5 pl-3 text-right">Auditoria Active Recall</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {matrixRows.map((row) => (
                <tr key={row.topic.id} className="hover:bg-[var(--bg-elevated)]/60">
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-[var(--text-primary)]">{row.topic.name}</div>
                    <div
                      className="mt-0.5 inline-flex items-center gap-1.5 text-[11px]"
                      style={{ color: row.subject?.color }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: row.subject?.color }}
                      />
                      {row.subject?.name} · Peso {row.topic.importance}/5
                    </div>
                  </td>
                  <td className="px-3 py-3 font-mono-code text-[var(--text-secondary)]">
                    {row.qAcc !== null ? `${row.qAcc}% (${row.qTotal})` : '—'}
                  </td>
                  <td className="px-3 py-3 font-mono-code text-[var(--text-secondary)]">
                    {row.cardRet !== null ? `${row.cardRet}% (${row.cardCount})` : '—'}
                  </td>
                  <td className="px-3 py-3 text-[var(--text-secondary)]">
                    {row.daysSince === 0 ? 'Hoje' : `há ${row.daysSince}d`}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono-code text-xs font-bold ${
                        row.band === 'red'
                          ? 'border-rose-500/35 bg-rose-500/15 text-rose-400'
                          : row.band === 'amber'
                          ? 'border-amber-500/35 bg-amber-500/15 text-amber-400'
                          : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {row.mastery}%
                    </span>
                  </td>
                  <td className="pl-3 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => logActiveRecallCheck(row.topic.id, 40)}
                        title="Registrar recall fraco (<60%)"
                        className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                      >
                        Fraco
                      </button>
                      <button
                        type="button"
                        onClick={() => logActiveRecallCheck(row.topic.id, 72)}
                        title="Registrar recall parcial (60-80%)"
                        className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-400 hover:bg-amber-500/20 cursor-pointer"
                      >
                        Parcial
                      </button>
                      <button
                        type="button"
                        onClick={() => logActiveRecallCheck(row.topic.id, 92)}
                        title="Registrar domínio sólido (>80%)"
                        className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
                      >
                        <CheckCircle2 className="inline h-3 w-3 mr-0.5" />
                        Sólido
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTopic(row.topic.id, row.topic.name)}
                        title="Excluir assunto"
                        className="ml-1 rounded-md p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Consistency Heatmap */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Mapa de Consistência (Últimas 12 Semanas)
            </h2>
          </div>
          <span className="text-xs text-[var(--text-secondary)]">
            Últimos 14 dias: <strong className="text-[var(--text-primary)]">{formatMinutes(totalMinutes14d)}</strong>
          </span>
        </div>

        <div className="mt-4 grid grid-cols-12 gap-1.5 sm:grid-cols-21 md:grid-cols-28">
          {heatmapDays.map((d) => {
            const bg =
              d.level === 0
                ? 'bg-[var(--bg-elevated)] border-[var(--border-subtle)]'
                : d.level === 1
                ? 'bg-emerald-500/25 border-emerald-500/30'
                : d.level === 2
                ? 'bg-emerald-500/45 border-emerald-500/40'
                : d.level === 3
                ? 'bg-emerald-500/70 border-emerald-500/60'
                : 'bg-emerald-500 border-emerald-400';
            return (
              <div
                key={d.dateKey}
                title={`${d.dateKey}: ${formatMinutes(d.mins)}`}
                className={`h-5 rounded-md border transition hover:scale-110 ${bg}`}
              />
            );
          })}
        </div>
      </section>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="h-4 w-4 text-indigo-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Horas por Disciplina (14d)
            </h3>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={subjectHoursData} layout="vertical" margin={{ left: 6, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis type="number" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={105}
                  tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="horas" radius={[0, 6, 6, 0]}>
                  {subjectHoursData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="h-4 w-4 text-violet-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Previsão de Carga FSRS (14 dias)
            </h3>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fsrsForecast}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="dia" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="cards" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 mb-4">
            <Target className="h-4 w-4 text-rose-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Diagnóstico do Caderno de Erros
            </h3>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={errorCauseData} layout="vertical" margin={{ left: 6, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={120}
                  tick={{ fill: 'var(--text-secondary)', fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    borderRadius: 10,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="quantidade" radius={[0, 6, 6, 0]}>
                  {errorCauseData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
