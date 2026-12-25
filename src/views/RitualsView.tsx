import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarCheck,
  CheckCircle2,
  Circle,
  Compass,
  PauseCircle,
  Sparkles,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { inferPipelineStage } from '../lib/atomicValidator';
import { isCardDue } from '../lib/fsrsEngine';
import { pushToast } from '../lib/notifications';
import { daysBetween, formatRelativeDays, uid } from '../lib/utils';
import type { RitualKind, RouteId } from '../types/study';

interface RitualsViewProps {
  onNavigate: (route: RouteId, payload?: { noteId?: string }) => void;
}

const RITUAL_META: {
  kind: RitualKind;
  title: string;
  cadence: string;
  duration: string;
  desc: string;
  steps: string[];
}[] = [
  {
    kind: 'daily_triage',
    title: 'Triagem Diária',
    cadence: 'Todo dia',
    duration: '5 min',
    desc: 'Alinhar energia do dia, limpar pendências críticas e definir 1 pergunta Problem-First.',
    steps: [
      'Definir nível de Energia do Dia (Leve / Normal / Profundo) no Dashboard.',
      'Checar a fila FSRS vencida e os blocos agendados no Calendário.',
      'Escolher 1 rascunho parado ou 1 lacuna aberta para atacar primeiro.',
      'Definir 1–3 perguntas-alvo antes de iniciar a primeira sessão.',
    ],
  },
  {
    kind: 'session_close',
    title: 'Fechamento de Sessão',
    cadence: 'Fim de bloco',
    duration: '3 min',
    desc: 'Transformar estudo em memória de longo prazo sem deixar pontas soltas.',
    steps: [
      'Validar que existe pelo menos 1 artefato produzido (nota, card ou lacuna).',
      'Converter travas da sessão em Lacunas Feynman ou cards FSRS.',
      'Atualizar o estágio no Pipeline se a nota conectou com ≥ 2 conceitos.',
      'Anotar qual será o próximo passo exato ao retomar o rascunho.',
    ],
  },
  {
    kind: 'weekly_calibration',
    title: 'Calibração Semanal',
    cadence: '1x por semana',
    duration: '15–20 min',
    desc: 'Auditar lacunas abertas, podar cards estagnados (leeches) e promover notas maduras.',
    steps: [
      'Revisar e esclarecer Lacunas Feynman abertas há mais de 3 dias.',
      'Podar ou reformular cards Leeches (muitos lapsos sem ganho de estabilidade).',
      'Promover notas conectadas/testadas para Publicada e respeitar o WIP Limit.',
      'Checar o índice de Calibração (Confiança × Acerto) na Matriz.',
    ],
  },
  {
    kind: 'monthly_transfer',
    title: 'Auditoria Mensal de Transferência',
    cadence: '1x por mês',
    duration: '30 min',
    desc: 'Testar retenção real sem consulta em 3 tópicos antigos para provar transferência.',
    steps: [
      'Pegar os 3 tópicos sorteados abaixo (mais antigos sem revisão).',
      'Folha em branco: reconstruir definições, teoremas ou aplicações sem olhar notas.',
      'Registrar novas Lacunas Feynman para qualquer ponto nebuloso.',
      'Atualizar a auditoria Active Recall (Fraco/Parcial/Sólido) na Matriz Retrospectiva.',
    ],
  },
];

export const RitualsView: React.FC<RitualsViewProps> = ({ onNavigate }) => {
  const ritualLogs = useLiveQuery(() => db.ritualLogs.orderBy('completedAt').reverse().toArray(), []) ?? [];
  const gaps = useLiveQuery(() => db.gaps.toArray(), []) ?? [];
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const topics = useLiveQuery(() => db.topics.toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];

  const [selectedKind, setSelectedKind] = useState<RitualKind>('daily_triage');
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [ritualNote, setRitualNote] = useState('');

  const activeMeta = RITUAL_META.find((r) => r.kind === selectedKind)!;
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Live actionable data for rituals
  const dueCardsCount = flashcards.filter((c) => !c.suspended && isCardDue(c.fsrs)).length;
  const openGaps = gaps.filter((g) => !g.resolved);
  const leechCards = flashcards.filter(
    (c) => !c.suspended && (c.fsrs.lapses >= 2 || (c.fsrs.reps >= 4 && c.fsrs.stability < 3))
  );
  const promotableNotes = notes.filter((n) => {
    const st = inferPipelineStage(n);
    return st === 'connected' || st === 'tested' || st === 'artifact';
  });
  const oldestTopics = useMemo(
    () =>
      [...topics]
        .sort(
          (a, b) =>
            daysBetween(b.lastStudiedAt || '2020-01-01') -
            daysBetween(a.lastStudiedAt || '2020-01-01')
        )
        .slice(0, 3),
    [topics]
  );

  const toggleStep = (idx: number) => {
    const key = `${selectedKind}_${idx}`;
    setCheckedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const completedCount = activeMeta.steps.filter((_, i) => checkedSteps[`${selectedKind}_${i}`]).length;

  const completeRitual = async () => {
    await db.ritualLogs.add({
      id: uid('rit'),
      kind: selectedKind,
      completedAt: new Date().toISOString(),
      notes: ritualNote.trim() || undefined,
      itemsProcessed: completedCount,
    });
    setRitualNote('');
    // Reset checkmarks for this ritual
    const next = { ...checkedSteps };
    activeMeta.steps.forEach((_, i) => delete next[`${selectedKind}_${i}`]);
    setCheckedSteps(next);
    pushToast(`Ritual "${activeMeta.title}" concluído!`, 'Registrado no seu histórico operacional.', 'success');
  };

  const lastLogFor = (kind: RitualKind) => ritualLogs.find((l) => l.kind === kind);

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          <Compass className="h-6 w-6 text-emerald-400" />
          Rituais Operacionais de Estudo
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Fluxos curtos e guiados conectados diretamente aos seus dados para manter o sistema calibrado sem sobrecarga.
        </p>
      </div>

      {/* 4 Ritual Selector Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {RITUAL_META.map((r) => {
          const last = lastLogFor(r.kind);
          const isSel = selectedKind === r.kind;
          return (
            <button
              key={r.kind}
              type="button"
              onClick={() => setSelectedKind(r.kind)}
              className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
                isSel
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <span>{r.cadence}</span>
                <span className="font-mono-code text-[var(--accent)]">{r.duration}</span>
              </div>
              <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">{r.title}</div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                {last ? `Último: ${formatRelativeDays(last.completedAt)}` : 'Ainda não realizado'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Ritual Interactive Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">{activeMeta.title}</h2>
              <p className="text-xs text-[var(--text-secondary)]">{activeMeta.desc}</p>
            </div>
            <span className="rounded-xl bg-[var(--bg-elevated)] px-3 py-1 font-mono-code text-xs font-bold text-[var(--accent)]">
              {completedCount}/{activeMeta.steps.length}
            </span>
          </div>

          <div className="space-y-2.5">
            {activeMeta.steps.map((step, idx) => {
              const done = Boolean(checkedSteps[`${selectedKind}_${idx}`]);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleStep(idx)}
                  className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left text-xs transition cursor-pointer ${
                    done
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-[var(--text-secondary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  )}
                  <span className={done ? 'line-through opacity-80' : ''}>{step}</span>
                </button>
              );
            })}
          </div>

          <textarea
            rows={2}
            value={ritualNote}
            onChange={(e) => setRitualNote(e.target.value)}
            placeholder="Nota breve do ritual (ex.: ajustes no plano, decisões de poda)..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />

          <button
            type="button"
            onClick={completeRitual}
            className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
          >
            <CalendarCheck className="h-4 w-4" />
            Registrar Conclusão do Ritual
          </button>
        </div>

        {/* Live Actionable Context Panel */}
        <div className="space-y-4 lg:col-span-5">
          {selectedKind === 'daily_triage' && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                Estado Vivo para Triagem
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between rounded-xl bg-[var(--bg-elevated)] p-3">
                  <span>Cards FSRS vencidos hoje</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('flashcards')}
                    className="font-bold text-violet-400 hover:underline cursor-pointer"
                  >
                    {dueCardsCount} cards →
                  </button>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[var(--bg-elevated)] p-3">
                  <span>Lacunas Feynman abertas</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('questions')}
                    className="font-bold text-amber-400 hover:underline cursor-pointer"
                  >
                    {openGaps.length} abertas →
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('session')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Abrir Sessão Guiada 30/40/30
                </button>
              </div>
            </div>
          )}

          {selectedKind === 'weekly_calibration' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                  Cards Estagnados / Leeches ({leechCards.length})
                </h3>
                {leechCards.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">Nenhum card estagnado no momento!</p>
                ) : (
                  leechCards.slice(0, 4).map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-elevated)] p-2.5 text-xs"
                    >
                      <span className="truncate text-[var(--text-primary)]">{c.front}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await db.flashcards.update(c.id, { suspended: true });
                          pushToast('Card suspenso para reformulação', undefined, 'info');
                        }}
                        title="Suspender/podar card"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-400 cursor-pointer"
                      >
                        <PauseCircle className="h-3 w-3" /> Podar
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Notas Prontas para Promover ({promotableNotes.length})
                </h3>
                {promotableNotes.slice(0, 4).map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-elevated)] p-2.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate('studio', { noteId: n.id })}
                      className="truncate text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      {n.title}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await db.notes.update(n.id, {
                          pipelineStage: 'published',
                          maturity: 'evergreen',
                          updatedAt: new Date().toISOString(),
                        });
                        pushToast('Nota promovida para Publicada / Perene!', n.title, 'success');
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-400 cursor-pointer"
                    >
                      <ArrowUpRight className="h-3 w-3" /> Promover
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(selectedKind === 'monthly_transfer' || selectedKind === 'session_close') && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-violet-400">
                {selectedKind === 'monthly_transfer'
                  ? '3 Tópicos Mais Antigos (Teste Sem Consulta)'
                  : 'Lacunas Abertas Recentes'}
              </h3>
              {selectedKind === 'monthly_transfer' ? (
                oldestTopics.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs"
                  >
                    <div className="font-semibold text-[var(--text-primary)]">{t.name}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {subjectMap.get(t.subjectId)?.name} · último contato{' '}
                      {t.lastStudiedAt ? formatRelativeDays(t.lastStudiedAt) : 'nunca'}
                    </div>
                  </div>
                ))
              ) : openGaps.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">Nenhuma lacuna aberta.</p>
              ) : (
                openGaps.slice(0, 4).map((g) => (
                  <div
                    key={g.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)]"
                  >
                    {g.title}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
