import React, { useState } from 'react';
import {
  BookOpenCheck,
  Brain,
  Calendar,
  Compass,
  FileText,
  Gauge,
  HelpCircle,
  Keyboard,
  Layers,
  Search,
  Sigma,
} from 'lucide-react';

interface ManualSection {
  id: string;
  title: string;
  icon: React.ReactNode;
  badge: string;
  summary: string;
  bullets: string[];
}

const SECTIONS: ManualSection[] = [
  {
    id: 'session',
    title: 'Motor de Sessões 30 / 40 / 30',
    icon: <Brain className="h-4 w-4 text-indigo-400" />,
    badge: 'Foco & Output',
    summary:
      'Estrutura qualquer bloco de estudo profundo para impedir consumo passivo e falsa conclusão.',
    bullets: [
      'Gate de Entrada (Problem-First): exige 1–3 perguntas-alvo antes de abrir o livro ou aula.',
      '30% Input: leitura/vídeo direcionados exclusivamente a responder às perguntas-alvo.',
      '40% Processamento Ativo: reescrever com suas palavras (Feynman), provar teoremas ou mapear conexões.',
      '30% Teste & Agendamento: recuperar sem consulta, criar cards FSRS e registrar travas.',
      'Gate de Saída: uma sessão só fecha como "Concluída" com ≥ 1 artefato produzido (nota, card ou lacuna); caso contrário encerra como Abortada/Incompleta.',
      'Use o botão "+ Interrupção" para medir distrações e "Pausa Difusa 5m" para descansar longe da tela.',
    ],
  },
  {
    id: 'srs',
    title: 'FSRS Calibrado + Modo Intercalado + Energia do Dia',
    icon: <Layers className="h-4 w-4 text-violet-400" />,
    badge: 'Retenção Real',
    summary:
      'Combina o algoritmo FSRS (ts-fsrs) com calibração metacognitiva e intercalação entre tópicos.',
    bullets: [
      'Confiança Antes de Ver: marque Baixa, Média ou Alta antes de revelar o card ou responder a questão.',
      'Penalidade de Falso Domínio: errar um card após declarar Confiança Alta reduz a estabilidade em 30% e aumenta a dificuldade para eliminar ilusão de competência.',
      'Modo Intercalado (Interleaving): mistura cards e questões de assuntos relacionados (respeitando pré-requisitos), treinando discriminação de conceitos.',
      'Energia do Dia (Leve / Normal / Profundo): no Modo Leve, a fila FSRS adapta-se automaticamente para até 10 revisões rápidas essenciais.',
    ],
  },
  {
    id: 'studio',
    title: 'Estúdio Obsidian, LaTeX, Coach Atômico & Pipeline WIP',
    icon: <Sigma className="h-4 w-4 text-emerald-400" />,
    badge: 'Escrita & Provas',
    summary:
      'Escreva notas atômicas, artigos longos e demonstrações matemáticas formais conectadas em grafo.',
    bullets: [
      'LaTeX instantâneo via KaTeX: inline $x^2 + y^2 = r^2$ e display $$\\sum_{n=1}^{\\infty} \\frac{1}{n^2}$$. Macros incluídas: \\R, \\N, \\Z, \\Q, \\C, \\eps.',
      'Ambientes matemáticos numerados: :::definition, :::theorem, :::lemma, :::proposition, :::corollary, :::proof (com Q.E.D. □) e :::remark.',
      'Wikilinks: digite [[ para autocomplete. Use [[Título|Alias]] para rótulo personalizado; clique no preview para navegar ou criar a nota.',
      'Extração de Cards Inline: escreva "Pergunta :: Resposta" ou "{{termo}}" e clique em "Extrair Cards" para enviar ao FSRS.',
      'Coach de Saúde Atômica (não-bloqueante): verifica título afirmativo, concisão, ≥ 2 conexões e autoria própria.',
      'Pipeline & WIP Limit: Semente → Conectada → Testada → Artefato → Publicada, com alerta suave ao exceder o WIP configurado.',
      'Rastreabilidade (Provenance): vincule fontes, sessões 30/40/30 e links de código/dados no inspetor lateral.',
    ],
  },
  {
    id: 'questions',
    title: 'Banco de Questões, Caderno de Erros & Lacunas Feynman',
    icon: <HelpCircle className="h-4 w-4 text-amber-400" />,
    badge: 'Active Recall',
    summary:
      'Unifica resolução cronometrada de questões objetivas/discursivas com registro rápido de travas conceituais.',
    bullets: [
      'Erros entram automaticamente no Caderno de Erros e só saem após 2 acertos consecutivos.',
      'Classifique sempre a Causa Raiz (Lacuna Conceitual, Erro de Leitura, Armadilha, Erro Algébrico) e escreva a lição em 1 frase.',
      'Aba Lacunas Feynman: registre travas surgidas em leituras ou demonstrações (fora de questões) com sua tentativa de explicação simples e converta em Card FSRS com 1 clique.',
    ],
  },
  {
    id: 'telemetry',
    title: 'Matriz Retrospectiva & Telemetria Cognitiva',
    icon: <Gauge className="h-4 w-4 text-rose-400" />,
    badge: 'Anti-Vaidade',
    summary:
      'Mede domínio verificável em vez de apenas horas acumuladas.',
    bullets: [
      'Tabela Retrospectiva (Vermelho <60% · Âmbar 60–80% · Verde >80%): cruza acerto real em questões, retenção FSRS e dias sem contato.',
      'Calibração Metacognitiva: compara sua confiança declarada com o percentual real de acertos.',
      'Conversão Semente → Publicada e Tempo até 1º Output: mede se o estudo está gerando produção intelectual real.',
      'Radar de Estagnação (Leeches): aponta cards com repetidos lapsos e notas paradas há ≥ 7 dias.',
    ],
  },
  {
    id: 'rituals',
    title: 'Rituais Operacionais, Calendário & Backup Local-First',
    icon: <Compass className="h-4 w-4 text-sky-400" />,
    badge: 'Rotina & Dados',
    summary:
      'Cadências curtas + notificações do navegador + propriedade total dos seus dados.',
    bullets: [
      'Rituais guiados: Triagem Diária (5 min), Fechamento de Sessão (3 min), Calibração Semanal (15 min) e Auditoria Mensal de Transferência.',
      'Calendário: mostra seus blocos time-blocked + carga projetada do FSRS por dia + exportação .ics.',
      'Notificações do navegador: lembretes antes de blocos agendados, lembrete diário FSRS, alerta de rascunhos parados e fim de Pomodoro.',
      'Propriedade total + Nuvem Cloud-First (Supabase): funciona 100% offline no IndexedDB e, ao entrar com sua conta no botão Nuvem, sempre baixa da nuvem antes de enviar e bloqueia no banco qualquer gravação vinda de aba desatualizada.',
    ],
  },
];

const SHORTCUTS = [
  { keys: 'Ctrl + K', desc: 'Abrir Paleta Global (buscar notas, questões, leituras ou criar rápido)' },
  { keys: 'Espaço', desc: 'Na Revisão FSRS: revelar próximo passo da prova ou resposta completa' },
  { keys: '1 / 2 / 3 / 4', desc: 'Na Revisão FSRS: avaliar Errei / Difícil / Bom / Fácil' },
  { keys: '[[', desc: 'No Estúdio: abrir autocomplete instantâneo de Wikilinks' },
  { keys: 'Duplo Clique', desc: 'No Grafo de Ideias: abrir a nota ou leitura selecionada' },
];

export const ManualView: React.FC = () => {
  const [query, setQuery] = useState('');

  const filtered = SECTIONS.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      s.summary.toLowerCase().includes(q) ||
      s.bullets.some((b) => b.toLowerCase().includes(q))
    );
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <BookOpenCheck className="h-6 w-6 text-indigo-400" />
            Manual & Ciência do Athenaeum
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Guia objetivo de uso de todos os fluxos, ciência cognitiva embutida, atalhos e sintaxe LaTeX/Obsidian.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar no manual (ex.: FSRS, 30/40/30, LaTeX)..."
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      {/* Shortcuts Card */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2 mb-3">
          <Keyboard className="h-4 w-4 text-amber-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Atalhos de Teclado & Produtividade
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SHORTCUTS.map((sc) => (
            <div
              key={sc.keys}
              className="flex items-center gap-3 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs"
            >
              <kbd className="shrink-0 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono-code text-[11px] font-bold text-[var(--accent)]">
                {sc.keys}
              </kbd>
              <span className="text-[var(--text-secondary)]">{sc.desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Sections */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filtered.map((sec) => (
          <article
            key={sec.id}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {sec.icon}
                <h2 className="text-sm font-bold text-[var(--text-primary)]">{sec.title}</h2>
              </div>
              <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                {sec.badge}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{sec.summary}</p>
            <ul className="space-y-1.5 text-xs text-[var(--text-primary)]">
              {sec.bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                  <span className="leading-relaxed text-[var(--text-secondary)]">{b}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      {/* Unused icons safeguard / quick cheat */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-[var(--border-subtle)] p-4 text-xs text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" />
          Exemplo de bloco matemático: <code>:::theorem Nome ... :::</code> seguido de <code>:::proof ... :::</code>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5" />
          Athenaeum v2 · Local-First Study OS
        </span>
      </div>
    </div>
  );
};
