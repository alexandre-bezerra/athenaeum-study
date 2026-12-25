import React, { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Copy,
  FileText,
  Layers,
  Plus,
  Quote,
  Repeat,
  Trash2,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { createInitialFSRSSnapshot } from '../lib/fsrsEngine';
import { pushToast } from '../lib/notifications';
import { toDateKey, uid } from '../lib/utils';
import type {
  Reading,
  ReadingHighlight,
  ReadingKind,
  ReadingStatus,
  RouteId,
} from '../types/study';

interface ReadingsViewProps {
  initialReadingId?: string;
  onNavigate: (route: RouteId, payload?: { noteId?: string }) => void;
}

const STATUS_LABELS: Record<ReadingStatus, string> = {
  reading: 'Lendo',
  queue: 'Na Fila',
  paused: 'Pausado',
  completed: 'Concluído',
};

const KIND_LABELS: Record<ReadingKind, string> = {
  book: 'Livro',
  paper: 'Artigo / Paper',
  article: 'Artigo Web',
  course: 'Curso',
  video: 'Aula / Vídeo',
};

export const ReadingsView: React.FC<ReadingsViewProps> = ({
  initialReadingId,
  onNavigate,
}) => {
  const readings = useLiveQuery(() => db.readings.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];

  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | undefined>(initialReadingId);
  const [showAdd, setShowAdd] = useState(false);

  // Add reading state
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [kind, setKind] = useState<ReadingKind>('book');
  const [subjectId, setSubjectId] = useState('');
  const [totalUnits, setTotalUnits] = useState(300);
  const [unitLabel, setUnitLabel] = useState('págs');
  const [year, setYear] = useState(new Date().getFullYear());
  const [url, setUrl] = useState('');

  // Highlight state
  const [hlText, setHlText] = useState('');
  const [hlLocation, setHlLocation] = useState('');
  const [hlComment, setHlComment] = useState('');

  useEffect(() => {
    if (initialReadingId) setSelectedId(initialReadingId);
  }, [initialReadingId]);

  const filtered = useMemo(() => {
    return readings.filter((r) => {
      if (filterStatus === 'incremental') return r.incrementalQueue;
      if (filterStatus !== 'all' && r.status !== filterStatus) return false;
      return true;
    });
  }, [readings, filterStatus]);

  useEffect(() => {
    if (!selectedId && filtered.length > 0) setSelectedId(filtered[0].id);
  }, [selectedId, filtered]);

  const activeReading = useMemo(
    () => readings.find((r) => r.id === selectedId),
    [readings, selectedId]
  );

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const handleAddReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const nowIso = new Date().toISOString();
    const id = uid('read');
    const rec: Reading = {
      id,
      title: title.trim(),
      author: author.trim() || 'Desconhecido',
      kind,
      status: 'reading',
      subjectId: subjectId || subjects[0]?.id,
      totalUnits: Math.max(1, totalUnits),
      currentUnit: 0,
      unitLabel: unitLabel || 'págs',
      incrementalQueue: true,
      nextIncrementalDate: toDateKey(),
      year,
      url: url.trim() || undefined,
      highlights: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await db.readings.add(rec);
    setSelectedId(id);
    setShowAdd(false);
    setTitle('');
    setAuthor('');
    setUrl('');
    pushToast('Leitura adicionada à biblioteca!', rec.title, 'success');
  };

  const updateProgress = async (r: Reading, nextUnit: number) => {
    const clamped = Math.max(0, Math.min(r.totalUnits, nextUnit));
    const nextStatus: ReadingStatus =
      clamped >= r.totalUnits ? 'completed' : clamped > 0 ? 'reading' : r.status;
    await db.readings.update(r.id, {
      currentUnit: clamped,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
  };

  const addHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReading || !hlText.trim()) return;
    const newHl: ReadingHighlight = {
      id: uid('hl'),
      text: hlText.trim(),
      location: hlLocation.trim() || `${activeReading.currentUnit} ${activeReading.unitLabel}`,
      comment: hlComment.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    await db.readings.update(activeReading.id, {
      highlights: [newHl, ...activeReading.highlights],
      updatedAt: new Date().toISOString(),
    });
    setHlText('');
    setHlLocation('');
    setHlComment('');
    pushToast('Highlight salvo!', 'Você pode promovê-lo a Nota ou Flashcard com 1 clique.', 'success');
  };

  const promoteHighlightToNote = async (r: Reading, hl: ReadingHighlight) => {
    const nowIso = new Date().toISOString();
    const noteId = uid('note');
    await db.notes.add({
      id: noteId,
      title: `Nota: ${r.title} (${hl.location})`,
      type: 'summary',
      maturity: 'draft',
      subjectId: r.subjectId,
      readingId: r.id,
      tags: ['leitura', 'highlight'],
      pinned: false,
      content: `# ${r.title} — ${hl.location}\n\n> "${hl.text}"\n> — *${r.author}* (${r.year || ''})\n\n## Síntese & Conexões\n${
        hl.comment || 'Desenvolva sua interpretação com suas próprias palavras aqui.'
      }\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastOpenedAt: nowIso,
    });
    const updatedHls = r.highlights.map((h) =>
      h.id === hl.id ? { ...h, linkedNoteId: noteId } : h
    );
    await db.readings.update(r.id, { highlights: updatedHls });
    pushToast('Nota criada a partir do highlight!', 'Abrindo no Estúdio...', 'success');
    onNavigate('studio', { noteId });
  };

  const promoteHighlightToCard = async (r: Reading, hl: ReadingHighlight) => {
    const nowIso = new Date().toISOString();
    const cardId = uid('fc');
    await db.flashcards.add({
      id: cardId,
      kind: 'basic',
      front: `Explique o conceito de *${r.title}* (${hl.location}):\n\n${
        hl.comment || 'Qual a ideia central deste trecho?'
      }`,
      back: `> "${hl.text}"\n\n— *${r.author}*`,
      subjectId: r.subjectId,
      sourceReadingId: r.id,
      tags: ['leitura-incremental'],
      fsrs: createInitialFSRSSnapshot(),
      suspended: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const updatedHls = r.highlights.map((h) =>
      h.id === hl.id ? { ...h, linkedCardId: cardId } : h
    );
    await db.readings.update(r.id, { highlights: updatedHls });
    pushToast('Flashcard FSRS criado do highlight!', undefined, 'success');
  };

  const copyBibTeX = (r: Reading) => {
    const key = `${r.author.split(' ')[0].toLowerCase()}${r.year || '2025'}`;
    const bib = `@${r.kind === 'paper' ? 'article' : 'book'}{${key},
  title={${r.title}},
  author={${r.author}},
  year={${r.year || ''}}${r.url ? `,\n  url={${r.url}}` : ''}
}`;
    navigator.clipboard?.writeText(bib);
    pushToast('BibTeX copiado!', 'Pronto para colar em LaTeX / Zotero.', 'success');
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <BookOpen className="h-6 w-6 text-emerald-400" />
            Biblioteca, Leituras & Leitura Incremental
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Controle livros, papers e cursos, capture highlights e promova trechos diretamente para notas Obsidian ou flashcards FSRS.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setSubjectId(subjects[0]?.id || '');
            setShowAdd((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Nova Leitura
        </button>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          { id: 'all', label: `Todas (${readings.length})` },
          { id: 'reading', label: 'Lendo' },
          { id: 'incremental', label: 'Fila Incremental' },
          { id: 'queue', label: 'Na Fila' },
          { id: 'completed', label: 'Concluídas' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilterStatus(t.id)}
            className={`rounded-xl border px-3 py-1.5 font-semibold transition cursor-pointer ${
              filterStatus === t.id
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {showAdd && (
        <form
          onSubmit={handleAddReading}
          className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 sm:grid-cols-3"
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título do livro, paper ou curso..."
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs sm:col-span-2"
            required
          />
          <input
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="Autor(es)"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ReadingKind)}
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
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              value={totalUnits}
              onChange={(e) => setTotalUnits(Number(e.target.value))}
              className="w-24 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              placeholder="Total"
            />
            <input
              value={unitLabel}
              onChange={(e) => setUnitLabel(e.target.value)}
              className="w-24 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              placeholder="págs"
            />
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-2 text-xs"
            />
          </div>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Link / DOI (opcional)"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs sm:col-span-2"
          />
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
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Adicionar
            </button>
          </div>
        </form>
      )}

      {/* Split Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          {filtered.map((r) => {
            const sub = subjectMap.get(r.subjectId || '');
            const pct = Math.min(100, Math.round((r.currentUnit / Math.max(1, r.totalUnits)) * 100));
            const isSel = r.id === activeReading?.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={`w-full rounded-2xl border p-4 text-left transition cursor-pointer ${
                  isSel
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold" style={{ color: sub?.color }}>
                    {KIND_LABELS[r.kind]} · {sub?.name || 'Geral'}
                  </span>
                  <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                    {STATUS_LABELS[r.status]}
                  </span>
                </div>
                <div className="mt-1.5 font-semibold text-sm text-[var(--text-primary)]">{r.title}</div>
                <div className="text-xs text-[var(--text-muted)]">
                  {r.author} {r.year ? `(${r.year})` : ''}
                </div>
                <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>
                    {r.currentUnit} / {r.totalUnits} {r.unitLabel} ({pct}%)
                  </span>
                  <span>{r.highlights.length} highlights</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {/* Right Detail & Highlights Workspace */}
        <div className="lg:col-span-7">
          {activeReading ? (
            <div className="space-y-5 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <BookMarked className="h-4 w-4 text-emerald-400" />
                    <span>{KIND_LABELS[activeReading.kind]}</span>
                    {activeReading.year && <span>· {activeReading.year}</span>}
                  </div>
                  <h2 className="mt-1 text-xl font-bold text-[var(--text-primary)]">
                    {activeReading.title}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">{activeReading.author}</p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={activeReading.status}
                    onChange={(e) =>
                      db.readings.update(activeReading.id, {
                        status: e.target.value as ReadingStatus,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs"
                  >
                    {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() =>
                      db.readings.update(activeReading.id, {
                        incrementalQueue: !activeReading.incrementalQueue,
                      })
                    }
                    title="Leitura Incremental: ressurge no painel Hoje"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      activeReading.incrementalQueue
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                        : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    Incremental
                  </button>

                  <button
                    type="button"
                    onClick={() => copyBibTeX(activeReading)}
                    title="Copiar citação BibTeX"
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    BibTeX
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await db.readings.delete(activeReading.id);
                      setSelectedId(undefined);
                      pushToast('Leitura removida', undefined, 'warning');
                    }}
                    className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Progress Control */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Progresso: {activeReading.currentUnit} / {activeReading.totalUnits}{' '}
                    {activeReading.unitLabel} (
                    {Math.round(
                      (activeReading.currentUnit / Math.max(1, activeReading.totalUnits)) * 100
                    )}
                    %)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateProgress(activeReading, activeReading.currentUnit + 5)}
                      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold hover:border-emerald-500 cursor-pointer"
                    >
                      +5
                    </button>
                    <button
                      type="button"
                      onClick={() => updateProgress(activeReading, activeReading.currentUnit + 15)}
                      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold hover:border-emerald-500 cursor-pointer"
                    >
                      +15
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={activeReading.totalUnits}
                  value={activeReading.currentUnit}
                  onChange={(e) => updateProgress(activeReading, Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>

              {/* Capture Highlight Form */}
              <form onSubmit={addHighlight} className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-4">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Quote className="h-3.5 w-3.5 text-amber-400" />
                  Capturar Destaque / Citação
                </div>
                <textarea
                  rows={2}
                  value={hlText}
                  onChange={(e) => setHlText(e.target.value)}
                  placeholder="Cole ou transcreva o trecho importante..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  required
                />
                <div className="flex flex-wrap gap-2">
                  <input
                    value={hlLocation}
                    onChange={(e) => setHlLocation(e.target.value)}
                    placeholder="Localização (ex.: Cap. 5, p. 158)"
                    className="w-48 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                  />
                  <input
                    value={hlComment}
                    onChange={(e) => setHlComment(e.target.value)}
                    placeholder="Comentário / insight pessoal..."
                    className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Salvar
                  </button>
                </div>
              </form>

              {/* Highlights List */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Destaques Salvos ({activeReading.highlights.length})
                </h3>
                {activeReading.highlights.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Nenhum highlight capturado ainda.
                  </p>
                ) : (
                  activeReading.highlights.map((hl) => (
                    <div
                      key={hl.id}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2"
                    >
                      <blockquote className="border-l-2 border-amber-400 pl-3 font-serif-editorial text-sm italic text-[var(--text-primary)]">
                        "{hl.text}"
                      </blockquote>
                      {hl.comment && (
                        <p className="text-xs text-[var(--text-secondary)]">{hl.comment}</p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                        <span className="text-[var(--text-muted)]">{hl.location}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              hl.linkedNoteId
                                ? onNavigate('studio', { noteId: hl.linkedNoteId })
                                : promoteHighlightToNote(activeReading, hl)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--accent)] hover:border-[var(--accent)] cursor-pointer"
                          >
                            <FileText className="h-3 w-3" />
                            {hl.linkedNoteId ? 'Abrir Nota' : 'Promover p/ Nota'}
                          </button>
                          <button
                            type="button"
                            onClick={() => promoteHighlightToCard(activeReading, hl)}
                            className="inline-flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 font-medium text-violet-400 hover:bg-violet-500/20 cursor-pointer"
                          >
                            <Layers className="h-3 w-3" />
                            {hl.linkedCardId ? 'Criar outro Card' : 'Criar Card FSRS'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-3xl border border-dashed border-[var(--border-subtle)] text-sm text-[var(--text-muted)]">
              Selecione uma leitura ao lado ou adicione seu primeiro livro/paper.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
