import { extractWikilinks } from './markdownMath';
import { countWords } from './utils';
import type { Note, PipelineStage } from '../types/study';

export interface AtomicCheckItem {
  id: string;
  label: string;
  passed: boolean;
  hint: string;
}

export interface AtomicEvaluation {
  score: number; // 0..100
  checks: AtomicCheckItem[];
}

export const PIPELINE_STAGE_META: Record<
  PipelineStage,
  { label: string; short: string; color: string }
> = {
  seed: { label: '1. Semente', short: 'Semente', color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
  connected: { label: '2. Conectada', short: 'Conectada', color: 'text-sky-400 border-sky-500/30 bg-sky-500/10' },
  tested: { label: '3. Testada por Problema', short: 'Testada', color: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10' },
  artifact: { label: '4. Rascunho / Artefato', short: 'Artefato', color: 'text-violet-400 border-violet-500/30 bg-violet-500/10' },
  published: { label: '5. Publicada / Perene', short: 'Publicada', color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
};

/**
 * Infers a retrocompatible PipelineStage for v1 notes that don't have pipelineStage set yet.
 */
export function inferPipelineStage(note: Note): PipelineStage {
  if (note.pipelineStage) return note.pipelineStage;
  if (note.maturity === 'completed' || note.maturity === 'evergreen') return 'published';
  if (note.maturity === 'in_progress') return 'artifact';
  const links = extractWikilinks(note.content);
  return links.length >= 1 ? 'connected' : 'seed';
}

export function isActiveWipNote(note: Note): boolean {
  const stage = inferPipelineStage(note);
  return stage === 'seed' || stage === 'connected' || stage === 'artifact';
}

/**
 * Non-blocking Atomic Note Health evaluator.
 */
export function evaluateAtomicHealth(note: Note, backlinksCount: number): AtomicEvaluation {
  const words = countWords(note.content);
  const outgoing = extractWikilinks(note.content).length;
  const totalConnections = outgoing + backlinksCount;

  // 1. Clear / affirmative title (not generic default)
  const titleWords = note.title.trim().split(/\s+/).filter(Boolean).length;
  const isGeneric = /^(nova nota|novo artigo|nova demonstra|rascunho|sem título)/i.test(
    note.title.trim()
  );
  const titlePassed = !isGeneric && titleWords >= 3 && note.title.trim().length >= 14;

  // 2. Conciseness (atomic notes stay focused; long articles/proofs only need substance)
  const isLongForm = note.type === 'article' || note.type === 'proof';
  const concisePassed = isLongForm ? words >= 60 : words >= 35 && words <= 450;
  const conciseHint = isLongForm
    ? words < 60
      ? `Desenvolva mais o argumento (${words} palavras).`
      : `Extensão saudável para ${note.type === 'proof' ? 'demonstração' : 'artigo'} (${words} palavras).`
    : words < 35
    ? `Muito curta (${words} palavras) — articule a ideia completa.`
    : words > 450
    ? `Nota extensa (${words} palavras) — considere dividir em notas atômicas menores.`
    : `Concisão atômica ideal (${words} palavras).`;

  // 3. Connections (wikilinks + backlinks)
  const linksPassed = totalConnections >= 2;

  // 4. Original authorship (avoid >50% literal blockquote copying)
  const lines = note.content
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const quoteLines = lines.filter((l) => l.startsWith('>')).length;
  const quoteRatio = lines.length > 0 ? quoteLines / lines.length : 0;
  const originalPassed = words >= 20 && quoteRatio <= 0.45;

  const checks: AtomicCheckItem[] = [
    {
      id: 'title',
      label: 'Título afirmativo / específico',
      passed: titlePassed,
      hint: titlePassed
        ? 'Título descreve claramente a tese ou conceito.'
        : 'Prefira um título que sintetize a proposição (≥ 3 palavras, sem "Nova Nota").',
    },
    {
      id: 'concise',
      label: isLongForm ? 'Substância do texto' : 'Concisão atômica',
      passed: concisePassed,
      hint: conciseHint,
    },
    {
      id: 'links',
      label: 'Conexões no grafo (≥ 2)',
      passed: linksPassed,
      hint: linksPassed
        ? `${totalConnections} conexões ativas entre links e backlinks.`
        : `Apenas ${totalConnections} conexão — conecte via [[Wikilink]] a outros conceitos.`,
    },
    {
      id: 'authorship',
      label: 'Autoria própria (sem cópia literal)',
      passed: originalPassed,
      hint: originalPassed
        ? 'Predomínio de elaboração autoral.'
        : 'Grande proporção de citações (>) ou texto curto — reescreva com suas palavras.',
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    score: Math.round((passedCount / checks.length) * 100),
    checks,
  };
}
