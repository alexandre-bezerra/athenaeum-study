import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FileText,
  GitBranch,
  Layers,
  Link2,
  Pin,
  Plus,
  Search,
  ShieldCheck,
  Sigma,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { RichMathView } from '../components/RichMathView';
import {
  evaluateAtomicHealth,
  inferPipelineStage,
  isActiveWipNote,
  PIPELINE_STAGE_META,
} from '../lib/atomicValidator';
import { createInitialFSRSSnapshot } from '../lib/fsrsEngine';
import {
  extractHeadings,
  extractInlineCards,
  extractWikilinks,
} from '../lib/markdownMath';
import { pushToast } from '../lib/notifications';
import { countWords, downloadTextFile, formatRelativeDays, uid } from '../lib/utils';
import type { Note, NoteMaturity, NoteType, PipelineStage } from '../types/study';

interface StudioViewProps {
  initialNoteId?: string;
  onSelectNoteChange?: (id: string | undefined) => void;
}

const MATH_SNIPPETS: { label: string; insert: string; title: string }[] = [
  { label: 'Teorema', insert: '\n:::theorem Nome do Teorema\nEnunciado com $x \\in \\R$.\n:::\n', title: 'Inserir bloco de Teorema numerado' },
  { label: 'Definição', insert: '\n:::definition Conceito\nSeja $X$ um conjunto...\n:::\n', title: 'Inserir bloco de Definição' },
  { label: 'Lema', insert: '\n:::lemma Lema Auxiliar\nPara todo $n \\in \\N$...\n:::\n', title: 'Inserir bloco de Lema' },
  { label: 'Prova ◻', insert: '\n:::proof\nSuponha por absurdo que...\n:::\n', title: 'Inserir ambiente de Demonstração com Q.E.D.' },
  { label: '$$ ... $$', insert: '\n$$\n\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}\n$$\n', title: 'Bloco LaTeX Display' },
  { label: 'ε-δ', insert: '$\\forall \\eps > 0, \\exists \\delta > 0$ tal que ', title: 'Quantificadores epsilon-delta' },
  { label: 'lim', insert: '$\\lim_{n \\to \\infty} x_n = L$', title: 'Limite de sequência' },
  { label: '∫', insert: '$\\int_{a}^{b} f(x)\\,dx$', title: 'Integral definida' },
  { label: 'Matriz', insert: '\n$$\n\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}\n$$\n', title: 'Matriz 2x2' },
  { label: 'Card ::', insert: '\n- Pergunta de revisão :: Resposta concisa\n', title: 'Flashcard inline (RemNote-style)' },
  { label: '{{Cloze}}', insert: '{{termo-chave}}', title: 'Omissão Cloze para FSRS' },
];

const TYPE_LABELS: Record<NoteType, string> = {
  note: 'Nota Atômica',
  proof: 'Demonstração',
  article: 'Artigo',
  summary: 'Resumo',
  draft: 'Rascunho',
};

const MATURITY_LABELS: Record<NoteMaturity, { label: string; color: string }> = {
  draft: { label: 'Rascunho', color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
  in_progress: { label: 'Em Progresso', color: 'text-sky-400 border-sky-500/30 bg-sky-500/10' },
  evergreen: { label: 'Perene', color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
  completed: { label: 'Concluído', color: 'text-violet-400 border-violet-500/30 bg-violet-500/10' },
};

export const StudioView: React.FC<StudioViewProps> = ({
  initialNoteId,
  onSelectNoteChange,
}) => {
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('default'), []);

  const [selectedId, setSelectedId] = useState<string | undefined>(initialNoteId);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');
  const [editorialSerif, setEditorialSerif] = useState(true);
  const [tagInput, setTagInput] = useState('');
  const [sourceInput, setSourceInput] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftRepoUrl, setDraftRepoUrl] = useState('');
  const [wikiSuggest, setWikiSuggest] = useState<{ open: boolean; query: string }>({
    open: false,
    query: '',
  });

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const loadedNoteIdRef = useRef<string | undefined>(undefined);
  const lastSavedUpdatedAtRef = useRef<string | undefined>(undefined);
  const saveTimerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<{
    noteId: string;
    title?: string;
    content?: string;
    repoOrDataUrl?: string;
    baseProvenance?: Note['provenance'];
  } | null>(null);

  const flushDraftSave = () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingDraftRef.current;
    if (!pending) return;
    pendingDraftRef.current = null;

    const nowIso = new Date().toISOString();
    lastSavedUpdatedAtRef.current = nowIso;
    const patch: Partial<Note> = { updatedAt: nowIso };
    if (pending.title !== undefined) patch.title = pending.title;
    if (pending.content !== undefined) patch.content = pending.content;
    if (pending.repoOrDataUrl !== undefined) {
      patch.provenance = {
        sources: pending.baseProvenance?.sources ?? [],
        sessionId: pending.baseProvenance?.sessionId,
        repoOrDataUrl: pending.repoOrDataUrl || undefined,
      };
    }
    void db.notes.update(pending.noteId, patch);
  };

  const scheduleDraftSave = (
    note: Note,
    patch: { title?: string; content?: string; repoOrDataUrl?: string }
  ) => {
    if (pendingDraftRef.current && pendingDraftRef.current.noteId !== note.id) {
      flushDraftSave();
    }
    pendingDraftRef.current = {
      ...(pendingDraftRef.current ?? { noteId: note.id }),
      noteId: note.id,
      baseProvenance: note.provenance,
      ...patch,
    };
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      flushDraftSave();
    }, 350);
  };

  useEffect(() => {
    return () => {
      flushDraftSave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialNoteId) {
      setSelectedId(initialNoteId);
    }
  }, [initialNoteId]);

  useEffect(() => {
    if (!selectedId && notes.length > 0) {
      setSelectedId(notes[0].id);
    }
  }, [selectedId, notes]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === selectedId),
    [notes, selectedId]
  );

  // Sync local synchronous editor state when switching notes or receiving a remote cloud update
  useEffect(() => {
    if (!activeNote) {
      loadedNoteIdRef.current = undefined;
      return;
    }
    const isDifferentNote = loadedNoteIdRef.current !== activeNote.id;
    const isExternalUpdate =
      !isDifferentNote &&
      pendingDraftRef.current === null &&
      activeNote.updatedAt !== lastSavedUpdatedAtRef.current;

    if (isDifferentNote) {
      flushDraftSave();
      loadedNoteIdRef.current = activeNote.id;
      lastSavedUpdatedAtRef.current = activeNote.updatedAt;
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      setDraftRepoUrl(activeNote.provenance?.repoOrDataUrl ?? '');
    } else if (isExternalUpdate) {
      lastSavedUpdatedAtRef.current = activeNote.updatedAt;
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      setDraftRepoUrl(activeNote.provenance?.repoOrDataUrl ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNote]);

  const existingNoteTitles = useMemo(
    () => new Set(notes.map((n) => n.title.toLowerCase())),
    [notes]
  );

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (filterType !== 'all' && n.type !== filterType) return false;
      if (filterSubject !== 'all' && n.subjectId !== filterSubject) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        n.content.toLowerCase().includes(q)
      );
    });
  }, [notes, search, filterType, filterSubject]);

  // Backlinks & outgoing links for active note
  const { backlinks, outgoingLinks, headings, detectedInlineCards, linkedCards } = useMemo(() => {
    if (!activeNote) {
      return {
        backlinks: [] as Note[],
        outgoingLinks: [] as string[],
        headings: [] as { level: number; text: string }[],
        detectedInlineCards: [],
        linkedCards: [],
      };
    }
    const targetLower = draftTitle.toLowerCase();
    const bl = notes.filter(
      (n) =>
        n.id !== activeNote.id &&
        extractWikilinks(n.content).some((l) => l.toLowerCase() === targetLower)
    );
    const out = extractWikilinks(draftContent);
    const hd = extractHeadings(draftContent);
    const inlineC = extractInlineCards(draftContent);
    const lc = flashcards.filter((c) => c.sourceNoteId === activeNote.id);
    return {
      backlinks: bl,
      outgoingLinks: out,
      headings: hd,
      detectedInlineCards: inlineC,
      linkedCards: lc,
    };
  }, [activeNote, draftTitle, draftContent, notes, flashcards]);

  const selectNote = (id: string) => {
    flushDraftSave();
    setSelectedId(id);
    onSelectNoteChange?.(id);
    db.notes.update(id, { lastOpenedAt: new Date().toISOString() });
  };

  const createNote = async (type: NoteType, customTitle?: string) => {
    const now = new Date().toISOString();
    const id = uid('note');
    const title =
      customTitle ||
      (type === 'proof'
        ? 'Nova Demonstração em LaTeX'
        : type === 'article'
        ? 'Novo Artigo Acadêmico'
        : 'Nova Nota Atômica');

    const template =
      type === 'proof'
        ? `# ${title}\n\n:::definition Hipóteses\nSeja $X$ um conjunto...\n:::\n\n:::theorem Enunciado\nPara todo $\\eps > 0$, vale...\n:::\n\n:::proof\nConsidere...\n:::\n`
        : type === 'article'
        ? `# ${title}\n\n## 1. Introdução\nApresente a tese central e conecte com notas existentes via [[Teorema de Bolzano-Weierstrass]].\n\n## 2. Desenvolvimento\n\n## 3. Conclusão\n`
        : `# ${title}\n\nEscreva sua ideia atômica aqui. Use \`$f(x) = x^2$\` para LaTeX, \`[[Título]]\` para conectar notas e \`Pergunta :: Resposta\` para criar cards FSRS.\n`;

    const newNote: Note = {
      id,
      title,
      content: template,
      type,
      maturity: 'draft',
      subjectId: filterSubject !== 'all' ? filterSubject : subjects[0]?.id,
      tags: type === 'proof' ? ['demonstracao', 'latex'] : [],
      pinned: false,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };
    await db.notes.add(newNote);
    selectNote(id);
    pushToast('Documento criado!', title, 'success');
  };

  const updateActive = async (patch: Partial<Note>) => {
    if (!activeNote) return;
    const nowIso = new Date().toISOString();
    lastSavedUpdatedAtRef.current = nowIso;
    await db.notes.update(activeNote.id, {
      ...patch,
      updatedAt: nowIso,
    });
  };

  const deleteActive = async () => {
    if (!activeNote) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingDraftRef.current = null;
    const idToDelete = activeNote.id;
    const next = notes.find((n) => n.id !== idToDelete);
    await db.notes.delete(idToDelete);
    setSelectedId(next?.id);
    pushToast('Nota removida', activeNote.title, 'warning');
  };

  const insertAtCursor = (snippet: string) => {
    if (!activeNote) return;
    const el = textareaRef.current;
    if (!el) {
      const next = draftContent + snippet;
      setDraftContent(next);
      scheduleDraftSave(activeNote, { content: next });
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const nextContent = draftContent.slice(0, start) + snippet + draftContent.slice(end);
    setDraftContent(nextContent);
    scheduleDraftSave(activeNote, { content: nextContent });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleTitleChange = (val: string) => {
    setDraftTitle(val);
    if (activeNote) scheduleDraftSave(activeNote, { title: val });
  };

  const handleContentChange = (val: string) => {
    setDraftContent(val);
    if (activeNote) scheduleDraftSave(activeNote, { content: val });
    const el = textareaRef.current;
    if (!el) return;
    const beforeCursor = val.slice(0, el.selectionStart);
    const wikiMatch = beforeCursor.match(/\[\[([^\]\n]*)$/);
    if (wikiMatch) {
      setWikiSuggest({ open: true, query: wikiMatch[1] });
    } else if (wikiSuggest.open) {
      setWikiSuggest({ open: false, query: '' });
    }
  };

  const applyWikiSuggestion = (title: string) => {
    if (!activeNote || !textareaRef.current) return;
    const el = textareaRef.current;
    const pos = el.selectionStart;
    const before = draftContent.slice(0, pos);
    const after = draftContent.slice(pos);
    const replaced = before.replace(/\[\[([^\]\n]*)$/, `[[${title}]]`);
    const nextContent = replaced + after;
    setDraftContent(nextContent);
    scheduleDraftSave(activeNote, { content: nextContent });
    setWikiSuggest({ open: false, query: '' });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(replaced.length, replaced.length);
    });
  };

  const handleWikilinkClick = async (title: string) => {
    const existing = notes.find((n) => n.title.toLowerCase() === title.toLowerCase());
    if (existing) {
      selectNote(existing.id);
    } else {
      await createNote('note', title);
    }
  };

  const syncInlineCardsToFSRS = async () => {
    if (!activeNote) return;
    if (detectedInlineCards.length === 0) {
      pushToast(
        'Nenhum card inline detectado',
        'Use "Pergunta :: Resposta" ou "{{cloze}}" no texto para gerar cards FSRS automaticamente.',
        'warning'
      );
      return;
    }

    const existingFronts = new Set(linkedCards.map((c) => c.front.trim()));
    let created = 0;
    const now = new Date().toISOString();

    for (const ic of detectedInlineCards) {
      if (existingFronts.has(ic.front.trim())) continue;
      await db.flashcards.add({
        id: uid('fc'),
        kind: ic.kind,
        front: ic.front,
        back: ic.back,
        subjectId: activeNote.subjectId,
        topicId: activeNote.topicId,
        sourceNoteId: activeNote.id,
        tags: [...activeNote.tags, 'inline-note'],
        fsrs: createInitialFSRSSnapshot(),
        suspended: false,
        createdAt: now,
        updatedAt: now,
      });
      created++;
    }

    if (created > 0) {
      pushToast(
        `${created} flashcard${created > 1 ? 's' : ''} FSRS criado${created > 1 ? 's' : ''}!`,
        'Vinculados permanentemente a esta nota.',
        'success'
      );
    } else {
      pushToast('Todos os cards inline já estão sincronizados no FSRS.', undefined, 'info');
    }
  };

  const exportMarkdown = () => {
    if (!activeNote) return;
    flushDraftSave();
    const frontmatter = [
      '---',
      `title: "${draftTitle.replace(/"/g, '\\"')}"`,
      `type: ${activeNote.type}`,
      `maturity: ${activeNote.maturity}`,
      `tags: [${activeNote.tags.join(', ')}]`,
      `updated: ${activeNote.updatedAt}`,
      '---',
      '',
    ].join('\n');
    const safeName = draftTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '');
    downloadTextFile(`${safeName || 'nota'}.md`, frontmatter + draftContent, 'text/markdown;charset=utf-8');
    pushToast('Exportado em Markdown (.md)', 'Compatível com Obsidian e editores locais.', 'success');
  };

  const addTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !tagInput.trim()) return;
    const clean = tagInput.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    if (!activeNote.tags.includes(clean)) {
      updateActive({ tags: [...activeNote.tags, clean] });
    }
    setTagInput('');
  };

  const wikiMatches = useMemo(() => {
    if (!wikiSuggest.open) return [];
    const q = wikiSuggest.query.toLowerCase();
    return notes
      .filter((n) => n.id !== activeNote?.id && n.title.toLowerCase().includes(q))
      .slice(0, 6);
  }, [wikiSuggest, notes, activeNote]);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const wipLimit = settings?.wipLimit ?? 5;
  const activeWipCount = useMemo(() => notes.filter(isActiveWipNote).length, [notes]);
  const atomicHealth = useMemo(
    () =>
      activeNote
        ? evaluateAtomicHealth(
            { ...activeNote, title: draftTitle, content: draftContent },
            backlinks.length
          )
        : null,
    [activeNote, draftTitle, draftContent, backlinks.length]
  );

  const handlePipelineChange = async (stage: PipelineStage) => {
    if (!activeNote) return;
    const mappedMaturity: NoteMaturity =
      stage === 'published'
        ? 'evergreen'
        : stage === 'tested' || stage === 'artifact'
        ? 'in_progress'
        : 'draft';
    await updateActive({ pipelineStage: stage, maturity: mappedMaturity });
  };

  const addProvenanceSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !sourceInput.trim()) return;
    const prev = activeNote.provenance ?? { sources: [] };
    await updateActive({
      provenance: {
        ...prev,
        sources: [...prev.sources, sourceInput.trim()],
      },
    });
    setSourceInput('');
  };

  return (
    <div className="flex h-[calc(100vh-5.5rem)] gap-4 overflow-hidden">
      {/* Left Explorer Panel */}
      <aside className="hidden w-72 shrink-0 flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:flex">
        <div className="border-b border-[var(--border-subtle)] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Cofre ({filteredNotes.length})
            </span>
            <span
              title="Limite de Trabalho em Progresso (Sementes/Rascunhos ativos)"
              className={`rounded-md px-1.5 py-0.5 font-mono-code text-[10px] font-bold ${
                activeWipCount > wipLimit
                  ? 'bg-amber-500/20 text-amber-400'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
              }`}
            >
              WIP {activeWipCount}/{wipLimit}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => createNote('proof')}
                title="Nova Demonstração LaTeX"
                className="rounded-lg bg-[var(--accent-soft)] p-1.5 text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition cursor-pointer"
              >
                <Sigma className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => createNote('note')}
                title="Nova Nota"
                className="rounded-lg bg-[var(--bg-elevated)] p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar notas ou #tags..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex gap-1.5">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none"
            >
              <option value="all">Todos tipos</option>
              <option value="proof">Demonstrações</option>
              <option value="note">Notas</option>
              <option value="article">Artigos</option>
              <option value="summary">Resumos</option>
            </select>
            <select
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
              className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none"
            >
              <option value="all">Disciplinas</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredNotes.map((n) => {
            const sub = subjectMap.get(n.subjectId || '');
            const isSelected = n.id === activeNote?.id;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => selectNote(n.id)}
                className={`w-full rounded-xl p-2.5 text-left transition cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--accent-soft)] border border-[var(--accent)]/40'
                    : 'border border-transparent hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {n.pinned && '📌 '}
                    {n.title}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span className="truncate" style={{ color: sub?.color }}>
                    {TYPE_LABELS[n.type]} · {sub?.code || 'Geral'}
                  </span>
                  <span>{formatRelativeDays(n.updatedAt)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Center Editor / Preview */}
      {activeNote ? (
        <main className="flex min-w-0 flex-1 flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          {/* Document Header & Metadata */}
          <div className="border-b border-[var(--border-subtle)] px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={draftTitle}
                onChange={(e) => handleTitleChange(e.target.value)}
                onBlur={flushDraftSave}
                className="min-w-[200px] flex-1 bg-transparent text-lg font-bold tracking-tight text-[var(--text-primary)] outline-none"
                placeholder="Título do documento..."
              />

              <div className="flex items-center gap-1.5">
                <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setViewMode('edit')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                      viewMode === 'edit' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('split')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                      viewMode === 'split' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    Split
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('preview')}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                      viewMode === 'preview' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Leitura
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setEditorialSerif((v) => !v)}
                  title="Alternar tipografia serifada acadêmica"
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-serif-editorial font-semibold cursor-pointer ${
                    editorialSerif
                      ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  Aa
                </button>

                <button
                  type="button"
                  onClick={syncInlineCardsToFSRS}
                  title="Sincronizar cards inline (:: e {{cloze}}) para o FSRS"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-500 dark:text-emerald-400 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Extrair Cards ({detectedInlineCards.length})</span>
                </button>

                <button
                  type="button"
                  onClick={exportMarkdown}
                  title="Exportar como .md (Obsidian)"
                  className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => updateActive({ pinned: !activeNote.pinned })}
                  title="Fixar nota"
                  className={`rounded-lg border border-[var(--border-subtle)] p-1.5 cursor-pointer ${
                    activeNote.pinned ? 'text-amber-400' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={deleteActive}
                  title="Excluir documento"
                  className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Metadata Controls */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={activeNote.type}
                onChange={(e) => updateActive({ type: e.target.value as NoteType })}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {Object.entries(TYPE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={activeNote.maturity}
                onChange={(e) => updateActive({ maturity: e.target.value as NoteMaturity })}
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                  MATURITY_LABELS[activeNote.maturity].color
                }`}
              >
                <option value="draft">Rascunho (lembrar de retomar)</option>
                <option value="in_progress">Em Progresso (lembrar de retomar)</option>
                <option value="evergreen">Perene (Evergreen)</option>
                <option value="completed">Concluído</option>
              </select>

              <select
                value={inferPipelineStage(activeNote)}
                onChange={(e) => handlePipelineChange(e.target.value as PipelineStage)}
                title="Estágio no Pipeline de Produção Intelectual"
                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                  PIPELINE_STAGE_META[inferPipelineStage(activeNote)].color
                }`}
              >
                {Object.entries(PIPELINE_STAGE_META).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
              </select>

              <select
                value={activeNote.subjectId || ''}
                onChange={(e) => updateActive({ subjectId: e.target.value || undefined })}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
              >
                <option value="">Sem disciplina</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center gap-1">
                {activeNote.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                  >
                    #{tag}
                    <button
                      type="button"
                      onClick={() =>
                        updateActive({ tags: activeNote.tags.filter((t) => t !== tag) })
                      }
                      className="text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <form onSubmit={addTag} className="inline-flex">
                  <input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="+ tag"
                    className="w-20 rounded-md border border-dashed border-[var(--border-subtle)] bg-transparent px-1.5 py-0.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                </form>
              </div>

              <span className="ml-auto text-[11px] text-[var(--text-muted)]">
                {countWords(draftContent)} palavras
              </span>
            </div>

            {/* LaTeX & Math Callout Snippet Bar */}
            {viewMode !== 'preview' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] shrink-0 mr-1">
                  LaTeX & Blocos:
                </span>
                {MATH_SNIPPETS.map((sn) => (
                  <button
                    key={sn.label}
                    type="button"
                    title={sn.title}
                    onClick={() => insertAtCursor(sn.insert)}
                    className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono-code text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition cursor-pointer"
                  >
                    {sn.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Workspace Body: Editor + Live Preview */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {viewMode !== 'preview' && (
              <div
                className={`relative flex flex-col ${
                  viewMode === 'split'
                    ? 'w-1/2 border-r border-[var(--border-subtle)]'
                    : 'w-full'
                }`}
              >
                <textarea
                  ref={textareaRef}
                  value={draftContent}
                  onChange={(e) => handleContentChange(e.target.value)}
                  onBlur={flushDraftSave}
                  spellCheck={false}
                  placeholder="Escreva em Markdown + LaTeX ($...$, $$...$$), :::theorem, :::proof, [[Wikilinks]]..."
                  className="font-mono-code h-full w-full resize-none bg-transparent p-5 text-[13px] leading-relaxed text-[var(--text-primary)] outline-none"
                />

                {wikiSuggest.open && wikiMatches.length > 0 && (
                  <div className="absolute bottom-4 left-5 z-20 w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 shadow-2xl">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Conectar nota via [[Wikilink]]
                    </div>
                    {wikiMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => applyWikiSuggestion(m.title)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--accent-soft)] cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span className="truncate">{m.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {viewMode !== 'edit' && (
              <div
                className={`overflow-y-auto p-6 ${
                  viewMode === 'split' ? 'w-1/2' : 'mx-auto w-full max-w-4xl'
                }`}
              >
                <RichMathView
                  content={draftContent}
                  editorialSerif={editorialSerif}
                  existingNoteTitles={existingNoteTitles}
                  onWikilinkClick={handleWikilinkClick}
                />
              </div>
            )}
          </div>
        </main>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
          <Sparkles className="h-8 w-8 text-[var(--accent)]" />
          <h2 className="mt-3 text-lg font-bold">Seu Estúdio de Notas & Demonstrações</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Crie uma nota atômica, artigo ou demonstração matemática em LaTeX para começar.
          </p>
          <button
            type="button"
            onClick={() => createNote('proof')}
            className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Criar Primeira Demonstração
          </button>
        </div>
      )}

      {/* Right Context Inspector: Atomic Coach, Backlinks, Provenance, TOC & Linked Cards */}
      {activeNote && (
        <aside className="hidden w-64 shrink-0 flex-col gap-4 overflow-y-auto xl:flex">
          {/* Non-blocking Atomic Note Coach */}
          {atomicHealth && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Saúde Atômica
                </span>
                <span
                  className={`font-mono-code text-xs font-bold ${
                    atomicHealth.score >= 75
                      ? 'text-emerald-400'
                      : atomicHealth.score >= 50
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  {atomicHealth.score}%
                </span>
              </div>
              <div className="mt-2.5 space-y-1.5">
                {atomicHealth.checks.map((ck) => (
                  <div key={ck.id} title={ck.hint} className="flex items-start gap-1.5 text-[11px]">
                    {ck.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <div className="min-w-0">
                      <div className={ck.passed ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)] font-medium'}>
                        {ck.label}
                      </div>
                      {!ck.passed && (
                        <div className="text-[10px] text-[var(--text-muted)] leading-snug">{ck.hint}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Provenance / Traceability */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <GitBranch className="h-3.5 w-3.5 text-sky-400" />
              <span>Rastreabilidade</span>
            </div>
            {(activeNote.provenance?.sources ?? []).length > 0 && (
              <div className="space-y-1">
                {activeNote.provenance!.sources.map((src, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)]"
                  >
                    <span className="truncate">{src}</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateActive({
                          provenance: {
                            ...(activeNote.provenance ?? { sources: [] }),
                            sources: (activeNote.provenance?.sources ?? []).filter((_, idx) => idx !== i),
                          },
                        })
                      }
                      className="text-[var(--text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={addProvenanceSource} className="flex gap-1">
              <input
                value={sourceInput}
                onChange={(e) => setSourceInput(e.target.value)}
                placeholder="+ fonte, livro, URL..."
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2 text-xs hover:border-[var(--accent)] cursor-pointer"
              >
                +
              </button>
            </form>
            <input
              value={draftRepoUrl}
              onChange={(e) => {
                setDraftRepoUrl(e.target.value);
                scheduleDraftSave(activeNote, { repoOrDataUrl: e.target.value });
              }}
              onBlur={flushDraftSave}
              placeholder="URL de código / dados (opcional)"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] outline-none"
            />
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <Link2 className="h-3.5 w-3.5 text-indigo-400" />
              <span>Backlinks ({backlinks.length})</span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {backlinks.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Nenhuma outra nota aponta para este documento ainda.
                </p>
              ) : (
                backlinks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => selectNote(b.id)}
                    className="block w-full truncate rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    ← {b.title}
                  </button>
                ))
              )}
            </div>

            {outgoingLinks.length > 0 && (
              <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Links de Saída ({outgoingLinks.length})
                </div>
                <div className="mt-2 space-y-1">
                  {outgoingLinks.map((target) => {
                    const exists = existingNoteTitles.has(target.toLowerCase());
                    return (
                      <button
                        key={target}
                        type="button"
                        onClick={() => handleWikilinkClick(target)}
                        className={`block w-full truncate rounded-lg px-2 py-1 text-left text-xs cursor-pointer ${
                          exists
                            ? 'text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                            : 'text-rose-400 hover:bg-rose-500/10'
                        }`}
                      >
                        → {target} {!exists && '(criar)'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <BookOpen className="h-3.5 w-3.5 text-emerald-400" />
              <span>Estrutura ({headings.length})</span>
            </div>
            <div className="mt-2.5 space-y-1">
              {headings.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">Use # ou ## para gerar sumário.</p>
              ) : (
                headings.map((h, i) => (
                  <div
                    key={i}
                    style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                    className="truncate text-xs text-[var(--text-secondary)]"
                  >
                    {h.text}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <Layers className="h-3.5 w-3.5 text-violet-400" />
              <span>Cards FSRS ({linkedCards.length})</span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {linkedCards.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Adicione linhas <code>Pergunta :: Resposta</code> e clique em "Extrair Cards".
                </p>
              ) : (
                linkedCards.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-[11px] text-[var(--text-secondary)] line-clamp-2"
                  >
                    <RichMathView content={c.front} inline />
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
