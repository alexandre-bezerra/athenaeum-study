import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  FileText,
  HelpCircle,
  Layers,
  Network,
  Plus,
  Search,
  Sigma,
  Sparkles,
  X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import type { RouteId } from '../types/study';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: RouteId, payload?: { noteId?: string; readingId?: string; questionId?: string }) => void;
  onQuickCreateNote: (type: 'note' | 'proof' | 'article') => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  onQuickCreateNote,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];
  const readings = useLiveQuery(() => db.readings.toArray(), []) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const results: {
      id: string;
      group: string;
      title: string;
      subtitle: string;
      icon: React.ReactNode;
      action: () => void;
    }[] = [];

    const quickActions = [
      {
        id: 'act_proof',
        group: 'Ações Rápidas',
        title: 'Nova Demonstração Matemática (LaTeX)',
        subtitle: 'Abre no Estúdio com template de Teorema & Prova',
        icon: <Sigma className="h-4 w-4 text-indigo-400" />,
        action: () => onQuickCreateNote('proof'),
      },
      {
        id: 'act_note',
        group: 'Ações Rápidas',
        title: 'Nova Nota Atômica (Obsidian)',
        subtitle: 'Criar nota conectável com [[wikilinks]] e LaTeX',
        icon: <Plus className="h-4 w-4 text-emerald-400" />,
        action: () => onQuickCreateNote('note'),
      },
      {
        id: 'act_article',
        group: 'Ações Rápidas',
        title: 'Novo Rascunho de Artigo',
        subtitle: 'Inicia artigo longo monitorado pelo radar de continuidade',
        icon: <Sparkles className="h-4 w-4 text-amber-400" />,
        action: () => onQuickCreateNote('article'),
      },
      {
        id: 'act_fsrs',
        group: 'Navegação',
        title: 'Iniciar Sessão de Revisão FSRS',
        subtitle: 'Revisar flashcards vencidos hoje',
        icon: <Layers className="h-4 w-4 text-violet-400" />,
        action: () => onNavigate('flashcards'),
      },
      {
        id: 'act_graph',
        group: 'Navegação',
        title: 'Abrir Grafo de Conhecimento',
        subtitle: 'Visualizar conexões entre notas, teoremas e leituras',
        icon: <Network className="h-4 w-4 text-cyan-400" />,
        action: () => onNavigate('graph'),
      },
      {
        id: 'act_cal',
        group: 'Navegação',
        title: 'Abrir Calendário & Lembretes',
        subtitle: 'Planejar blocos de estudo e notificações',
        icon: <Calendar className="h-4 w-4 text-rose-400" />,
        action: () => onNavigate('calendar'),
      },
    ];

    for (const a of quickActions) {
      if (!q || a.title.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q)) {
        results.push(a);
      }
    }

    const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));

    for (const n of notes) {
      if (
        !q ||
        n.title.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)) ||
        n.content.toLowerCase().includes(q)
      ) {
        results.push({
          id: n.id,
          group: 'Notas, Artigos & Demonstrações',
          title: n.title,
          subtitle: `${n.type.toUpperCase()} · ${subjectMap.get(n.subjectId || '') || 'Geral'} · ${n.maturity}`,
          icon: <FileText className="h-4 w-4 text-indigo-400" />,
          action: () => onNavigate('studio', { noteId: n.id }),
        });
      }
    }

    for (const r of readings) {
      if (!q || r.title.toLowerCase().includes(q) || r.author.toLowerCase().includes(q)) {
        results.push({
          id: r.id,
          group: 'Leituras',
          title: r.title,
          subtitle: `${r.author} · ${r.currentUnit}/${r.totalUnits} ${r.unitLabel}`,
          icon: <BookOpen className="h-4 w-4 text-emerald-400" />,
          action: () => onNavigate('readings', { readingId: r.id }),
        });
      }
    }

    for (const quest of questions) {
      if (
        !q ||
        quest.prompt.toLowerCase().includes(q) ||
        quest.source.toLowerCase().includes(q) ||
        quest.tags.some((t) => t.toLowerCase().includes(q))
      ) {
        results.push({
          id: quest.id,
          group: 'Banco de Questões',
          title: quest.prompt.slice(0, 80) + (quest.prompt.length > 80 ? '...' : ''),
          subtitle: `${quest.source} · ${subjectMap.get(quest.subjectId) || 'Geral'}${
            quest.inErrorNotebook ? ' · Caderno de Erros' : ''
          }`,
          icon: <HelpCircle className="h-4 w-4 text-amber-400" />,
          action: () => onNavigate('questions', { questionId: quest.id }),
        });
      }
    }

    return results.slice(0, 18);
  }, [query, notes, readings, questions, subjects, onNavigate, onQuickCreateNote]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[selectedIndex]) {
      e.preventDefault();
      items[selectedIndex].action();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
          <Search className="h-5 w-5 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar notas, teoremas, leituras, questões ou executar ação..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">
              Nenhum resultado encontrado para "{query}".
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  item.action();
                  onClose();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  {item.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                    {item.title}
                  </div>
                  <div className="truncate text-xs text-[var(--text-muted)]">
                    {item.group} · {item.subtitle}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[11px] text-[var(--text-muted)]">
          <span>↑↓ navegar · Enter abrir · Esc fechar</span>
          <span>Atalho global: Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
