import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  BookOpenCheck,
  Brain,
  Calendar,
  Compass,
  FileText,
  HelpCircle,
  Home,
  Layers,
  Menu,
  Moon,
  Network,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/database';
import { ensureSeedData } from './db/seed';
import { isCardDue } from './lib/fsrsEngine';
import {
  getNotificationPermission,
  registerServiceWorker,
  requestBrowserNotificationPermission,
  runReminderTick,
} from './lib/notifications';
import { daysBetween, uid } from './lib/utils';
import { initCloudSync } from './lib/syncEngine';
import { CloudSyncButton } from './components/CloudSyncButton';
import { CommandPalette } from './components/CommandPalette';
import { FocusTimerBar } from './components/FocusTimerBar';
import { ToastHub } from './components/ToastHub';
import { CalendarView } from './views/CalendarView';
import { DashboardView } from './views/DashboardView';
import { FlashcardsView } from './views/FlashcardsView';
import { GraphView } from './views/GraphView';
import { GuidedSessionView } from './views/GuidedSessionView';
import { ManualView } from './views/ManualView';
import { QuestionsView } from './views/QuestionsView';
import { ReadingsView } from './views/ReadingsView';
import { RetrospectiveView } from './views/RetrospectiveView';
import { RitualsView } from './views/RitualsView';
import { SettingsView } from './views/SettingsView';
import { StudioView } from './views/StudioView';
import type { Note, NoteType, RouteId } from './types/study';

export default function App() {
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<RouteId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  // Contextual deep-link targets
  const [activeNoteId, setActiveNoteId] = useState<string | undefined>();
  const [activeReadingId, setActiveReadingId] = useState<string | undefined>();
  const [activeQuestionId, setActiveQuestionId] = useState<string | undefined>();
  const [questionErrorOnly, setQuestionErrorOnly] = useState(false);

  const settings = useLiveQuery(() => db.settings.get('default'), []);
  const flashcards = useLiveQuery(() => db.flashcards.toArray(), []) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const notes = useLiveQuery(() => db.notes.toArray(), []) ?? [];

  useEffect(() => {
    let cleanupSync: (() => void) | undefined;
    ensureSeedData().then(() => {
      setReady(true);
      cleanupSync = initCloudSync();
    });
    registerServiceWorker();

    // Background reminder ticker (every 30s)
    const tick = window.setInterval(() => {
      runReminderTick();
    }, 30000);

    // Handle click on OS notification sent by Service Worker
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_ROUTE' && event.data?.payload?.route) {
        setRoute(event.data.payload.route as RouteId);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      clearInterval(tick);
      cleanupSync?.();
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, []);

  // Theme sync
  useEffect(() => {
    const theme = settings?.theme ?? 'dark';
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [settings?.theme]);

  // Global Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const dueCount = flashcards.filter((c) => !c.suspended && isCardDue(c.fsrs)).length;
  const errorCount = questions.filter((q) => q.inErrorNotebook).length;
  const staleThreshold = settings?.staleDraftDays ?? 3;
  const staleCount = notes.filter(
    (n) =>
      (n.maturity === 'draft' || n.maturity === 'in_progress') &&
      daysBetween(n.updatedAt) >= staleThreshold
  ).length;

  const navigate = (
    next: RouteId,
    payload?: { noteId?: string; readingId?: string; questionId?: string; errorOnly?: boolean }
  ) => {
    if (payload?.noteId) setActiveNoteId(payload.noteId);
    if (payload?.readingId) setActiveReadingId(payload.readingId);
    if (payload?.questionId) setActiveQuestionId(payload.questionId);
    setQuestionErrorOnly(Boolean(payload?.errorOnly));
    setRoute(next);
    setMobileOpen(false);
  };

  const quickCreateNote = async (type: NoteType) => {
    const now = new Date().toISOString();
    const id = uid('note');
    const title =
      type === 'proof'
        ? 'Nova Demonstração em LaTeX'
        : type === 'article'
        ? 'Novo Artigo em Rascunho'
        : 'Nova Nota Atômica';

    const content =
      type === 'proof'
        ? `# ${title}\n\n:::theorem Enunciado\nPara todo $\\eps > 0$, existe $N \\in \\N$ tal que...\n:::\n\n:::proof\nConsidere...\n:::\n`
        : `# ${title}\n\nComece a escrever usando Markdown, LaTeX ($a^2 + b^2 = c^2$) e [[Wikilinks]].\n`;

    const newNote: Note = {
      id,
      title,
      content,
      type,
      maturity: 'draft',
      tags: type === 'proof' ? ['demonstracao', 'latex'] : [],
      pinned: false,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };
    await db.notes.add(newNote);
    navigate('studio', { noteId: id });
  };

  const toggleTheme = () => {
    const next = (settings?.theme ?? 'dark') === 'dark' ? 'light' : 'dark';
    db.settings.update('default', { theme: next });
  };

  const navItems: { id: RouteId; label: string; icon: React.ReactNode; badge?: number; badgeTone?: string }[] = [
    { id: 'dashboard', label: 'Hoje & Retomada', icon: <Home className="h-4 w-4" />, badge: staleCount || undefined, badgeTone: 'bg-amber-500/20 text-amber-400' },
    { id: 'session', label: 'Sessão 30/40/30', icon: <Brain className="h-4 w-4" /> },
    { id: 'studio', label: 'Notas & LaTeX', icon: <FileText className="h-4 w-4" /> },
    { id: 'graph', label: 'Grafo de Ideias', icon: <Network className="h-4 w-4" /> },
    { id: 'flashcards', label: 'Revisão FSRS', icon: <Layers className="h-4 w-4" />, badge: dueCount || undefined, badgeTone: 'bg-violet-500/20 text-violet-400' },
    { id: 'questions', label: 'Questões & Lacunas', icon: <HelpCircle className="h-4 w-4" />, badge: errorCount || undefined, badgeTone: 'bg-rose-500/20 text-rose-400' },
    { id: 'readings', label: 'Leituras & Livros', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'calendar', label: 'Calendário', icon: <Calendar className="h-4 w-4" /> },
    { id: 'retrospective', label: 'Matriz & Telemetria', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'rituals', label: 'Rituais', icon: <Compass className="h-4 w-4" /> },
    { id: 'manual', label: 'Manual do Sistema', icon: <BookOpenCheck className="h-4 w-4" /> },
    { id: 'settings', label: 'Configurações', icon: <Settings className="h-4 w-4" /> },
  ];

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--bg-app)] text-sm text-[var(--text-secondary)]">
        Carregando Athenaeum Studio...
      </div>
    );
  }

  const notifGranted = getNotificationPermission() === 'granted';

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] md:flex">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 font-serif-editorial text-lg font-bold text-white shadow-md">
            A
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
              Athenaeum
            </div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Study OS · Local-First
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {navItems.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono-code text-[10px] font-bold ${
                      item.badgeTone || 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] p-3 text-[11px] text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="flex w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              Busca Rápida
            </span>
            <kbd className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-code text-[10px]">
              Ctrl+K
            </kbd>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="flex h-full w-64 flex-col bg-[var(--bg-surface)] p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3 mb-2">
              <span className="font-bold text-sm">Athenaeum</span>
              <button type="button" onClick={() => setMobileOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold ${
                    route === item.id
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px]">
                      {item.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden sm:flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Pesquisar em tudo...</span>
              <kbd className="ml-4 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono-code text-[10px]">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <FocusTimerBar />
            <CloudSyncButton />

            <button
              type="button"
              onClick={() =>
                notifGranted ? navigate('settings') : requestBrowserNotificationPermission()
              }
              title={
                notifGranted
                  ? 'Notificações do navegador ativas'
                  : 'Clique para ativar notificações do navegador'
              }
              className={`flex h-9 w-9 items-center justify-center rounded-xl border transition cursor-pointer ${
                notifGranted
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-amber-400'
              }`}
            >
              <Bell className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title="Alternar tema Dark / Light Papel Acadêmico"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              {(settings?.theme ?? 'dark') === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-500" />
              )}
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6">
          {route === 'dashboard' && (
            <DashboardView onNavigate={navigate} onQuickCreateNote={quickCreateNote} />
          )}
          {route === 'session' && <GuidedSessionView onNavigate={navigate} />}
          {route === 'studio' && (
            <StudioView initialNoteId={activeNoteId} onSelectNoteChange={setActiveNoteId} />
          )}
          {route === 'graph' && <GraphView onNavigate={navigate} />}
          {route === 'flashcards' && <FlashcardsView onNavigate={navigate} />}
          {route === 'questions' && (
            <QuestionsView
              initialQuestionId={activeQuestionId}
              initialErrorOnly={questionErrorOnly}
              onNavigate={navigate}
            />
          )}
          {route === 'readings' && (
            <ReadingsView initialReadingId={activeReadingId} onNavigate={navigate} />
          )}
          {route === 'calendar' && <CalendarView onNavigate={navigate} />}
          {route === 'retrospective' && <RetrospectiveView />}
          {route === 'rituals' && <RitualsView onNavigate={navigate} />}
          {route === 'manual' && <ManualView />}
          {route === 'settings' && <SettingsView />}
        </div>
      </div>

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={navigate}
        onQuickCreateNote={quickCreateNote}
      />
      <ToastHub />
    </div>
  );
}
