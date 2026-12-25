import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudDownload,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  forcePullFromCloud,
  getSyncStatus,
  signInWithEmail,
  signOutCloud,
  signUpWithEmail,
  subscribeSyncStatus,
  syncNow,
  type SyncStatusState,
} from '../lib/syncEngine';

export const CloudSyncButton: React.FC = () => {
  const [status, setStatus] = useState<SyncStatusState>(getSyncStatus());
  const [open, setOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    return subscribeSyncStatus(setStatus);
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    if (authMode === 'login') {
      const res = await signInWithEmail(email, password);
      if (res.error) setFeedback({ kind: 'error', text: res.error });
      else {
        setPassword('');
        setOpen(false);
      }
    } else {
      const res = await signUpWithEmail(email, password);
      if (res.error) setFeedback({ kind: 'error', text: res.error });
      else if (res.needsConfirm) {
        setFeedback({
          kind: 'info',
          text: 'Conta criada! Verifique seu e-mail para confirmar e depois faça login.',
        });
      } else {
        setPassword('');
        setOpen(false);
      }
    }
    setBusy(false);
  };

  const pillClasses =
    status.phase === 'syncing'
      ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-400'
      : status.phase === 'idle'
      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
      : status.phase === 'offline'
      ? 'border-amber-500/35 bg-amber-500/10 text-amber-400'
      : status.phase === 'error'
      ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)]';

  const pillLabel =
    status.phase === 'syncing'
      ? 'Sincronizando...'
      : status.phase === 'idle'
      ? status.pendingCount > 0
        ? `Nuvem (${status.pendingCount})`
        : 'Nuvem'
      : status.phase === 'offline'
      ? `Offline${status.pendingCount > 0 ? ` (${status.pendingCount})` : ''}`
      : status.phase === 'error'
      ? 'Erro Sync'
      : 'Entrar (Nuvem)';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Sincronização em Nuvem (Supabase · Prioridade da Nuvem)"
        className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition cursor-pointer ${pillClasses}`}
      >
        {status.phase === 'syncing' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : status.phase === 'idle' ? (
          <Cloud className="h-3.5 w-3.5" />
        ) : status.phase === 'error' ? (
          <AlertTriangle className="h-3.5 w-3.5" />
        ) : (
          <CloudOff className="h-3.5 w-3.5" />
        )}
        <span className="hidden lg:inline">{pillLabel}</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="h-5 w-5 text-indigo-400" />
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Sincronização em Nuvem (Supabase)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-[11px] text-[var(--text-secondary)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                <strong>Proteção Cloud-First ativa:</strong> sempre baixa a nuvem primeiro e só envia
                registros estritamente mais recentes. O banco rejeita automaticamente gravações de
                sessões desatualizadas.
              </span>
            </div>

            {status.user ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Conta conectada</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      {status.user.email}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Última sincronização</span>
                    <span className="font-mono-code text-[var(--text-secondary)]">
                      {status.lastSyncedAt
                        ? new Date(status.lastSyncedAt).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })
                        : 'Nunca'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Alterações locais pendentes</span>
                    <span className="font-mono-code font-bold text-[var(--accent)]">
                      {status.pendingCount}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">
                      Conflitos protegidos pela nuvem
                    </span>
                    <span className="font-mono-code text-emerald-400">
                      {status.cloudWinsCount}
                    </span>
                  </div>
                </div>

                {status.lastError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-400">
                    {status.lastError}
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={status.phase === 'syncing'}
                    onClick={() => syncNow({ silent: false })}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${status.phase === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    Sincronizar Agora (Baixar → Enviar Recentes)
                  </button>

                  <button
                    type="button"
                    disabled={status.phase === 'syncing'}
                    onClick={() => forcePullFromCloud()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-emerald-500 cursor-pointer"
                  >
                    <CloudDownload className="h-4 w-4 text-emerald-400" />
                    Forçar Download da Nuvem (Espelhar Nuvem)
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await signOutCloud();
                      setOpen(false);
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sair da conta
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAuthSubmit} className="space-y-3">
                <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setFeedback(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 font-semibold cursor-pointer ${
                      authMode === 'login'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signup');
                      setFeedback(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 font-semibold cursor-pointer ${
                      authMode === 'signup'
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Criar Conta
                  </button>
                </div>

                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Seu e-mail"
                  required
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Senha (mín. 6 caracteres)"
                  minLength={6}
                  required
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />

                {feedback && (
                  <div
                    className={`rounded-xl border p-2.5 text-xs ${
                      feedback.kind === 'error'
                        ? 'border-rose-500/35 bg-rose-500/10 text-rose-400'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-400'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
                >
                  {busy
                    ? 'Conectando...'
                    : authMode === 'login'
                    ? 'Entrar e Sincronizar com a Nuvem'
                    : 'Criar Conta e Ativar Nuvem'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};
