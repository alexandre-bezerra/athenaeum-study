import React, { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  Pencil,
  Plus,
  Quote,
  Repeat,
  Star,
  Trash2,
  X,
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

export function getReadingSubjectIds(r: Reading): string[] {
  if (r.subjectIds && r.subjectIds.length > 0) return r.subjectIds;
  return r.subjectId ? [r.subjectId] : [];
}

export const ReadingsView: React.FC<ReadingsViewProps> = ({
  initialReadingId,
  onNavigate,
}) => {
  const readings = useLiveQuery(() => db.readings.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];

  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | undefined>(initialReadingId);
  const [showAdd, setShowAdd] = useState(false);

  // Add reading state
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [kind, setKind] = useState<ReadingKind>('book');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [totalUnits, setTotalUnits] = useState(300);
  const [unitLabel, setUnitLabel] = useState('págs');
  const [year, setYear] = useState(new Date().getFullYear());
  const [url, setUrl] = useState('');
  const [doi, setDoi] = useState('');

  // Edit active reading state
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editKind, setEditKind] = useState<ReadingKind>('book');
  const [editStatus, setEditStatus] = useState<ReadingStatus>('reading');
  const [editSubjectIds, setEditSubjectIds] = useState<string[]>([]);
  const [editTotalUnits, setEditTotalUnits] = useState(300);
  const [editCurrentUnit, setEditCurrentUnit] = useState(0);
  const [editUnitLabel, setEditUnitLabel] = useState('págs');
  const [editYear, setEditYear] = useState<string>('');
  const [editUrl, setEditUrl] = useState('');
  const [editDoi, setEditDoi] = useState('');
  const [editRating, setEditRating] = useState<number>(0);

  // Highlight state
  const [hlText, setHlText] = useState('');
  const [hlLocation, setHlLocation] = useState('');
  const [hlComment, setHlComment] = useState('');

  useEffect(() => {
    if (initialReadingId) setSelectedId(initialReadingId);
  }, [initialReadingId]);

  useEffect(() => {
    setEditing(false);
  }, [selectedId]);

  const filtered = useMemo(() => {
    return readings.filter((r) => {
      if (filterStatus === 'incremental' && !r.incrementalQueue) return false;
      if (filterStatus !== 'all' && filterStatus !== 'incremental' && r.status !== filterStatus) {
        return false;
      }
      if (filterSubject !== 'all') {
        const ids = getReadingSubjectIds(r);
        if (!ids.includes(filterSubject)) return false;
      }
      return true;
    });
  }, [readings, filterStatus, filterSubject]);

  useEffect(() => {
    if (!selectedId && filtered.length > 0) setSelectedId(filtered[0].id);
  }, [selectedId, filtered]);

  const activeReading = useMemo(
    () => readings.find((r) => r.id === selectedId),
    [readings, selectedId]
  );

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const toggleIdInList = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleAddReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const nowIso = new Date().toISOString();
    const id = uid('read');
    const cleanSubjectIds = selectedSubjectIds.filter((sid) => subjectMap.has(sid));
    const rec: Reading = {
      id,
      title: title.trim(),
      author: author.trim() || 'Desconhecido',
      kind,
      status: 'reading',
      subjectId: cleanSubjectIds[0],
      subjectIds: cleanSubjectIds,
      totalUnits: Math.max(1, totalUnits),
      currentUnit: 0,
      unitLabel: unitLabel || 'págs',
      incrementalQueue: true,
      nextIncrementalDate: toDateKey(),
      year: year || undefined,
      url: url.trim() || undefined,
      doi: doi.trim() || undefined,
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
    setDoi('');
    setSelectedSubjectIds([]);
    pushToast('Leitura adicionada à biblioteca!', rec.title, 'success');
  };

  const openEditMode = (r: Reading) => {
    setEditTitle(r.title);
    setEditAuthor(r.author);
    setEditKind(r.kind);
    setEditStatus(r.status);
    setEditSubjectIds(getReadingSubjectIds(r));
    setEditTotalUnits(r.totalUnits);
    setEditCurrentUnit(r.currentUnit);
    setEditUnitLabel(r.unitLabel);
    setEditYear(r.year ? String(r.year) : '');
    setEditUrl(r.url || '');
    setEditDoi(r.doi || '');
    setEditRating(r.rating || 0);
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReading || !editTitle.trim()) return;
    const total = Math.max(1, editTotalUnits);
    const current = Math.max(0, Math.min(total, editCurrentUnit));
    const cleanSubjectIds = editSubjectIds.filter((sid) => subjectMap.has(sid));
    const parsedYear = editYear.trim() ? Number(editYear.trim()) : undefined;

    await db.readings.update(activeReading.id, {
      title: editTitle.trim(),
      author: editAuthor.trim() || 'Desconhecido',
      kind: editKind,
      status: editStatus,
      subjectId: cleanSubjectIds[0],
      subjectIds: cleanSubjectIds,
      totalUnits: total,
      currentUnit: current,
      unitLabel: editUnitLabel.trim() || 'págs',
      year: parsedYear && !Number.isNaN(parsedYear) ? parsedYear : undefined,
      url: editUrl.trim() || undefined,
      doi: editDoi.trim() || undefined,
      rating: editRating > 0 ? editRating : undefined,
      updatedAt: new Date().toISOString(),
    });
    setEditing(false);
    pushToast('Leitura atualizada!', editTitle.trim(), 'success');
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
    const primarySubId = getReadingSubjectIds(r)[0];
    await db.notes.add({
      id: noteId,
      title: `Nota: ${r.title} (${hl.location})`,
      type: 'summary',
      maturity: 'draft',
      subjectId: primarySubId,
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
    const primarySubId = getReadingSubjectIds(r)[0];
    await db.flashcards.add({
      id: cardId,
      kind: 'basic',
      front: `Explique o conceito de *${r.title}* (${hl.location}):\n\n${
        hl.comment || 'Qual a ideia central deste trecho?'
      }`,
      back: `> "${hl.text}"\n\n— *${r.author}*`,
      subjectId: primarySubId,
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
  year={${r.year || ''}}${r.doi ? `,\n  doi={${r.doi}}` : ''}${r.url ? `,\n  url={${r.url}}` : ''}
}`;
    navigator.clipboard?.writeText(bib);
    pushToast('BibTeX copiado!', 'Pronto para colar em LaTeX / Zotero.', 'success');
  };

  const renderSubjectMultiPicker = (
    selected: string[],
    onToggle: (id: string) => void
  ) => (
    <div className="space-y-1.5 sm:col-span-3">
      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
        <span>Disciplinas / Matérias (selecione uma ou mais)</span>
        <span className="text-[var(--text-muted)]">
          {selected.length === 0 ? 'Geral' : `${selected.length} selecionada${selected.length > 1 ? 's' : ''}`}
        </span>
      </div>
      {subjects.length === 0 ? (
        <p className="text-[11px] text-[var(--text-muted)]">
          Nenhuma disciplina cadastrada (crie em Matriz & Telemetria).
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {subjects.map((s) => {
            const active = selected.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onToggle(s.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'border-transparent text-white shadow-sm'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
                style={active ? { backgroundColor: s.color } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: active ? '#ffffff' : s.color }}
                />
                {s.name}
                {active && <Check className="h-3 w-3" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <BookOpen className="h-6 w-6 text-emerald-400" />
            Biblioteca, Leituras & Leitura Incremental
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Controle livros, papers e cursos, associe a múltiplas matérias, edite metadados e promova highlights para notas ou flashcards FSRS.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedSubjectIds(
              filterSubject !== 'all' ? [filterSubject] : subjects[0] ? [subjects[0].id] : []
            );
            setShowAdd((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Nova Leitura
        </button>
      </div>

      {/* Status & Subject Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-2">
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

        <select
          value={filterSubject}
          onChange={(e) => setFilterSubject(e.target.value)}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
        >
          <option value="all">Todas as matérias</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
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
          <div className="flex gap-2 sm:col-span-2">
            <input
              type="number"
              min={1}
              value={totalUnits}
              onChange={(e) => setTotalUnits(Number(e.target.value))}
              className="w-24 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              placeholder="Total"
              title="Total de páginas/unidades"
            />
            <input
              value={unitLabel}
              onChange={(e) => setUnitLabel(e.target.value)}
              className="w-28 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              placeholder="págs / caps"
            />
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="w-24 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
              placeholder="Ano"
            />
            <input
              value={doi}
              onChange={(e) => setDoi(e.target.value)}
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
              placeholder="DOI (opcional)"
            />
          </div>

          {renderSubjectMultiPicker(selectedSubjectIds, (id) =>
            setSelectedSubjectIds((prev) => toggleIdInList(prev, id))
          )}

          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Link / URL (opcional)"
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
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-muted)]">
              Nenhuma leitura encontrada para esse filtro.
            </div>
          ) : (
            filtered.map((r) => {
              const rSubjects = getReadingSubjectIds(r)
                .map((id) => subjectMap.get(id))
                .filter(Boolean);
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
                    <span className="font-semibold text-[var(--text-secondary)]">
                      {KIND_LABELS[r.kind]}
                    </span>
                    <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                      {STATUS_LABELS[r.status]}
                    </span>
                  </div>
                  <div className="mt-1.5 font-semibold text-sm text-[var(--text-primary)]">{r.title}</div>
                  <div className="text-xs text-[var(--text-muted)]">
                    {r.author} {r.year ? `(${r.year})` : ''}
                  </div>

                  {/* Multi-subject pills */}
                  <div className="mt-2 flex flex-wrap gap-1">
                    {rSubjects.length === 0 ? (
                      <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        Geral
                      </span>
                    ) : (
                      rSubjects.map((s) => (
                        <span
                          key={s!.id}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                          style={{
                            backgroundColor: `${s!.color}22`,
                            color: s!.color,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: s!.color }}
                          />
                          {s!.name}
                        </span>
                      ))
                    )}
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
            })
          )}
        </div>

        {/* Right Detail & Highlights Workspace */}
        <div className="lg:col-span-7">
          {activeReading ? (
            <div className="space-y-5 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
              {editing ? (
                <form onSubmit={handleSaveEdit} className="space-y-3 border-b border-[var(--border-subtle)] pb-5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                      <Pencil className="h-3.5 w-3.5" />
                      Editar Dados da Leitura
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Título</span>
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                        required
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Autor(es)</span>
                      <input
                        value={editAuthor}
                        onChange={(e) => setEditAuthor(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Tipo</span>
                      <select
                        value={editKind}
                        onChange={(e) => setEditKind(e.target.value as ReadingKind)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      >
                        {Object.entries(KIND_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Status</span>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as ReadingStatus)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      >
                        {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Ano</span>
                      <input
                        type="number"
                        value={editYear}
                        onChange={(e) => setEditYear(e.target.value)}
                        placeholder="Ex.: 2024"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Atual</span>
                      <input
                        type="number"
                        min={0}
                        value={editCurrentUnit}
                        onChange={(e) => setEditCurrentUnit(Number(e.target.value))}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Total</span>
                      <input
                        type="number"
                        min={1}
                        value={editTotalUnits}
                        onChange={(e) => setEditTotalUnits(Number(e.target.value))}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Unidade</span>
                      <input
                        value={editUnitLabel}
                        onChange={(e) => setEditUnitLabel(e.target.value)}
                        placeholder="págs, caps, min..."
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      />
                    </label>

                    {renderSubjectMultiPicker(editSubjectIds, (id) =>
                      setEditSubjectIds((prev) => toggleIdInList(prev, id))
                    )}

                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">URL / Link</span>
                      <input
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)]">DOI</span>
                      <input
                        value={editDoi}
                        onChange={(e) => setEditDoi(e.target.value)}
                        placeholder="10.1000/..."
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs"
                      />
                    </label>
                  </div>

                  {/* Rating + Action Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-1 text-xs">
                      <span className="text-[11px] font-semibold text-[var(--text-secondary)] mr-1">
                        Avaliação:
                      </span>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setEditRating(editRating === star ? 0 : star)}
                          className="p-0.5 cursor-pointer"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              star <= editRating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-[var(--text-muted)]'
                            }`}
                          />
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        className="rounded-xl px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Salvar Alterações
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                      <BookMarked className="h-4 w-4 text-emerald-400" />
                      <span>{KIND_LABELS[activeReading.kind]}</span>
                      {activeReading.year && <span>· {activeReading.year}</span>}
                      {activeReading.rating ? (
                        <span className="inline-flex items-center gap-0.5 text-amber-400">
                          · {'★'.repeat(activeReading.rating)}
                        </span>
                      ) : null}
                    </div>
                    <h2 className="text-xl font-bold text-[var(--text-primary)]">
                      {activeReading.title}
                    </h2>
                    <p className="text-sm text-[var(--text-secondary)]">{activeReading.author}</p>

                    {/* Multi-subject badges + optional URL/DOI */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {getReadingSubjectIds(activeReading)
                        .map((id) => subjectMap.get(id))
                        .filter(Boolean)
                        .map((s) => (
                          <span
                            key={s!.id}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              backgroundColor: `${s!.color}22`,
                              color: s!.color,
                            }}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: s!.color }}
                            />
                            {s!.name}
                          </span>
                        ))}
                      {activeReading.url && (
                        <a
                          href={activeReading.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] text-[var(--accent)] hover:underline"
                        >
                          Link <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {activeReading.doi && (
                        <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                          DOI: {activeReading.doi}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditMode(activeReading)}
                      title="Editar metadados e disciplinas"
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Editar
                    </button>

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
              )}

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
