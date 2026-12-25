import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Pause, Play, RotateCcw, Timer, Flame } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { pushToast, sendBrowserNotification } from '../lib/notifications';
import { uid } from '../lib/utils';

export const FocusTimerBar: React.FC = () => {
  const subjects = useLiveQuery(() => db.subjects.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('default'), []);

  const workMinutes = settings?.pomodoroWorkMin ?? 50;
  const breakMinutes = settings?.pomodoroBreakMin ?? 10;

  const [mode, setMode] = useState<'pomodoro' | 'stopwatch'>('pomodoro');
  const [phase, setPhase] = useState<'work' | 'break'>('work');
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(workMinutes * 60);
  const [subjectId, setSubjectId] = useState<string>('');
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const intervalRef = useRef<number | null>(null);

  // Sync default duration when settings change and timer is idle
  useEffect(() => {
    if (!running && !startedAt && mode === 'pomodoro') {
      setSeconds((phase === 'work' ? workMinutes : breakMinutes) * 60);
    }
  }, [workMinutes, breakMinutes, mode, phase, running, startedAt]);

  useEffect(() => {
    if (!running) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      return;
    }

    intervalRef.current = window.setInterval(() => {
      setSeconds((prev) => {
        if (mode === 'stopwatch') return prev + 1;
        if (prev <= 1) {
          handlePomodoroComplete();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, mode, phase, subjectId, workMinutes, breakMinutes]);

  const handlePomodoroComplete = async () => {
    setRunning(false);
    if (phase === 'work') {
      await db.studySessions.add({
        id: uid('ses'),
        subjectId: subjectId || undefined,
        mode: 'pomodoro',
        durationMin: workMinutes,
        startedAt: startedAt || new Date().toISOString(),
        endedAt: new Date().toISOString(),
        label: 'Sessão Pomodoro',
      });
      await sendBrowserNotification(
        'Ciclo Pomodoro Concluído!',
        `${workMinutes} minutos registrados. Faça uma pausa de ${breakMinutes} min.`,
        { route: 'dashboard' }
      );
      setPhase('break');
      setSeconds(breakMinutes * 60);
      setStartedAt(null);
    } else {
      await sendBrowserNotification(
        'Pausa Finalizada!',
        'Hora de voltar ao foco profundo.',
        { route: 'dashboard' }
      );
      setPhase('work');
      setSeconds(workMinutes * 60);
      setStartedAt(null);
    }
  };

  const toggleRun = () => {
    if (!running && !startedAt) {
      setStartedAt(new Date().toISOString());
    }
    setRunning((r) => !r);
  };

  const resetTimer = () => {
    setRunning(false);
    setStartedAt(null);
    if (mode === 'pomodoro') {
      setSeconds((phase === 'work' ? workMinutes : breakMinutes) * 60);
    } else {
      setSeconds(0);
    }
  };

  const saveAndFinish = async () => {
    const elapsedSec =
      mode === 'stopwatch'
        ? seconds
        : (phase === 'work' ? workMinutes * 60 : breakMinutes * 60) - seconds;
    const elapsedMin = Math.max(1, Math.round(elapsedSec / 60));

    if (elapsedSec < 30) {
      pushToast('Sessão muito curta', 'Estude pelo menos 1 minuto para registrar no histórico.', 'warning');
      return;
    }

    await db.studySessions.add({
      id: uid('ses'),
      subjectId: subjectId || undefined,
      mode,
      durationMin: elapsedMin,
      startedAt: startedAt || new Date().toISOString(),
      endedAt: new Date().toISOString(),
      label: mode === 'pomodoro' ? 'Foco Pomodoro' : 'Cronômetro Livre',
    });

    pushToast('Sessão registrada!', `+${elapsedMin} min adicionados às suas estatísticas.`, 'success');
    resetTimer();
  };

  const switchMode = (nextMode: 'pomodoro' | 'stopwatch') => {
    setRunning(false);
    setStartedAt(null);
    setMode(nextMode);
    setPhase('work');
    setSeconds(nextMode === 'pomodoro' ? workMinutes * 60 : 0);
  };

  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const display = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs">
      <div className="flex items-center rounded-lg bg-[var(--bg-surface)] p-0.5 border border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={() => switchMode('pomodoro')}
          title="Modo Pomodoro"
          className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
            mode === 'pomodoro'
              ? 'bg-[var(--accent)] text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Flame className="h-3 w-3" />
          <span className="hidden xl:inline">Pomo</span>
        </button>
        <button
          type="button"
          onClick={() => switchMode('stopwatch')}
          title="Cronômetro Livre"
          className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
            mode === 'stopwatch'
              ? 'bg-[var(--accent)] text-white'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Timer className="h-3 w-3" />
          <span className="hidden xl:inline">Livre</span>
        </button>
      </div>

      <select
        value={subjectId}
        onChange={(e) => setSubjectId(e.target.value)}
        className="hidden md:block h-7 w-36 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs leading-none text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        aria-label="Disciplina do timer"
      >
        <option value="">Geral</option>
        {subjects.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>

      <span
        className={`font-mono-code text-sm font-semibold tabular-nums px-1.5 ${
          running ? 'text-emerald-400' : 'text-[var(--text-primary)]'
        }`}
      >
        {display}
      </span>

      <button
        type="button"
        onClick={toggleRun}
        className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] transition cursor-pointer"
        title={running ? 'Pausar' : 'Iniciar Foco'}
      >
        {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
      </button>

      {(startedAt || seconds !== workMinutes * 60) && (
        <>
          <button
            type="button"
            onClick={saveAndFinish}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 transition cursor-pointer"
            title="Finalizar e registrar tempo"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetTimer}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
            title="Reiniciar"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
};
