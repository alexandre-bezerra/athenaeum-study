import { db, runWithoutSyncTracking } from './database';
import { createInitialFSRSSnapshot } from '../lib/fsrsEngine';
import { addDays, toDateKey } from '../lib/utils';
import type {
  AppSettings,
  FeynmanGap,
  Flashcard,
  GuidedSession,
  Note,
  Question,
  Reading,
  ReviewLogEntry,
  ScheduleBlock,
  StudySession,
  Subject,
  Topic,
} from '../types/study';

export async function ensureSeedData(): Promise<void> {
  return runWithoutSyncTracking(async () => {
    await ensureSeedDataInner();
  });
}

async function ensureSeedDataInner(): Promise<void> {
  const settingsCount = await db.settings.count();
  if (settingsCount === 0) {
    const defaultSettings: AppSettings = {
      id: 'default',
      theme: 'dark',
      targetRetention: 0.9,
      dailyGoalMin: 180,
      pomodoroWorkMin: 50,
      pomodoroBreakMin: 10,
      notificationsEnabled: false,
      dailyReviewReminderTime: '09:00',
      staleDraftDays: 3,
      soundEnabled: true,
      energyLevel: 'normal',
      wipLimit: 5,
      demoSeedCompleted: false,
    };
    await db.settings.put(defaultSettings);
  } else {
    const existingSettings = await db.settings.get('default');
    if (existingSettings && (!existingSettings.energyLevel || !existingSettings.wipLimit)) {
      await db.settings.update('default', {
        energyLevel: existingSettings.energyLevel ?? 'normal',
        wipLimit: existingSettings.wipLimit ?? 5,
      });
    }
    // Never resurrect demo data once already initialized (prevents deleted subjects/gaps from coming back!)
    if (existingSettings?.demoSeedCompleted) {
      return;
    }
  }

  const subjectCount = await db.subjects.count();
  if (subjectCount > 0) {
    await ensureV2SeedData();
    await db.settings.update('default', { demoSeedCompleted: true });
    return;
  }

  const now = new Date();
  const isoAgo = (days: number) => addDays(now, -days).toISOString();
  const isoFuture = (days: number) => addDays(now, days).toISOString();

  const subjects: Subject[] = [
    {
      id: 'sub_analise',
      name: 'Análise Real',
      code: 'MAT-301',
      color: '#6366f1',
      description: 'Sequências, séries, topologia da reta, continuidade e diferenciabilidade.',
      targetHoursPerWeek: 8,
      createdAt: isoAgo(40),
    },
    {
      id: 'sub_alglin',
      name: 'Álgebra Linear',
      code: 'MAT-204',
      color: '#8b5cf6',
      description: 'Espaços vetoriais, operadores lineares, autovalores e Teorema Espectral.',
      targetHoursPerWeek: 6,
      createdAt: isoAgo(40),
    },
    {
      id: 'sub_algoritmos',
      name: 'Algoritmos & Estruturas',
      code: 'INF-310',
      color: '#10b981',
      description: 'Análise assintótica, programação dinâmica, grafos e análise amortizada.',
      targetHoursPerWeek: 7,
      createdAt: isoAgo(35),
    },
    {
      id: 'sub_prob',
      name: 'Probabilidade & Estatística',
      code: 'EST-220',
      color: '#f59e0b',
      description: 'Espaços de probabilidade, variáveis aleatórias, teorema de Bayes e convergência.',
      targetHoursPerWeek: 5,
      createdAt: isoAgo(30),
    },
    {
      id: 'sub_ciencia',
      name: 'Ciência Cognitiva & Escrita',
      code: 'MET-101',
      color: '#ec4899',
      description: 'Aprendizagem baseada em evidências, repetição espaçada e escrita acadêmica.',
      targetHoursPerWeek: 3,
      createdAt: isoAgo(25),
    },
  ];

  const topics: Topic[] = [
    { id: 'top_seq', subjectId: 'sub_analise', name: 'Sequências e Subsequências', importance: 5, lastStudiedAt: isoAgo(1) },
    { id: 'top_comp', subjectId: 'sub_analise', name: 'Compacidade e Bolzano-Weierstrass', importance: 5, lastStudiedAt: isoAgo(2) },
    { id: 'top_cont', subjectId: 'sub_analise', name: 'Continuidade Uniforme', importance: 4, lastStudiedAt: isoAgo(9), manualConfidence: 52 },
    { id: 'top_espectro', subjectId: 'sub_alglin', name: 'Operadores Auto-Adjuntos e Teorema Espectral', importance: 5, lastStudiedAt: isoAgo(6) },
    { id: 'top_svd', subjectId: 'sub_alglin', name: 'Decomposição em Valores Singulares (SVD)', importance: 4, lastStudiedAt: isoAgo(11), manualConfidence: 65 },
    { id: 'top_amort', subjectId: 'sub_algoritmos', name: 'Análise Amortizada', importance: 4, lastStudiedAt: isoAgo(2) },
    { id: 'top_grafos', subjectId: 'sub_algoritmos', name: 'Caminhos Mínimos e Fluxo Máximo', importance: 5, lastStudiedAt: isoAgo(5) },
    { id: 'top_bayes', subjectId: 'sub_prob', name: 'Inferência Bayesiana e Condicional', importance: 5, lastStudiedAt: isoAgo(3) },
    { id: 'top_fsrs', subjectId: 'sub_ciencia', name: 'Sistemas de Memória e FSRS', importance: 3, lastStudiedAt: isoAgo(4) },
  ];

  const readings: Reading[] = [
    {
      id: 'read_elon',
      title: 'Curso de Análise — Vol. 1',
      author: 'Elon Lages Lima',
      kind: 'book',
      status: 'reading',
      subjectId: 'sub_analise',
      totalUnits: 344,
      currentUnit: 142,
      unitLabel: 'págs',
      incrementalQueue: true,
      nextIncrementalDate: toDateKey(now),
      year: 2019,
      rating: 5,
      highlights: [
        {
          id: 'hl_1',
          text: 'Toda sequência limitada de números reais possui uma subsequência convergente.',
          location: 'Cap. 4, p. 118',
          comment: 'Pilar para demonstrar compacidade em R — ver nota de Bolzano-Weierstrass.',
          createdAt: isoAgo(3),
          linkedNoteId: 'note_bw',
        },
        {
          id: 'hl_2',
          text: 'A completude de R distingue os reais dos racionais: toda sequência de Cauchy em R converge em R.',
          location: 'Cap. 4, p. 129',
          comment: 'Conectar com o axioma do supremo.',
          createdAt: isoAgo(2),
          linkedNoteId: 'note_cauchy',
        },
      ],
      createdAt: isoAgo(25),
      updatedAt: isoAgo(1),
    },
    {
      id: 'read_clrs',
      title: 'Introduction to Algorithms (CLRS)',
      author: 'Cormen, Leiserson, Rivest & Stein',
      kind: 'book',
      status: 'reading',
      subjectId: 'sub_algoritmos',
      totalUnits: 1292,
      currentUnit: 418,
      unitLabel: 'págs',
      incrementalQueue: true,
      nextIncrementalDate: toDateKey(addDays(now, 1)),
      year: 2022,
      rating: 5,
      highlights: [
        {
          id: 'hl_3',
          text: 'O método do potencial representa o trabalho pré-pago como energia armazenada na estrutura de dados: c_i_hat = c_i + Phi(D_i) - Phi(D_{i-1}).',
          location: 'Cap. 16, p. 459',
          comment: 'Essencial para pilhas dinâmicas e Fibonacci Heaps.',
          createdAt: isoAgo(4),
          linkedNoteId: 'note_amort',
        },
      ],
      createdAt: isoAgo(30),
      updatedAt: isoAgo(4),
    },
    {
      id: 'read_matuschak',
      title: 'How can we develop transformative tools for thought?',
      author: 'Andy Matuschak & Michael Nielsen',
      kind: 'paper',
      status: 'completed',
      subjectId: 'sub_ciencia',
      totalUnits: 100,
      currentUnit: 100,
      unitLabel: '%',
      incrementalQueue: false,
      url: 'https://numinous.productions/ttft/',
      year: 2019,
      rating: 5,
      highlights: [
        {
          id: 'hl_4',
          text: 'Spaced repetition memory systems make memory a choice rather than a matter of chance.',
          location: 'Seção 2',
          comment: 'Usar na introdução do artigo sobre FSRS.',
          createdAt: isoAgo(10),
          linkedNoteId: 'note_artigo_fsrs',
        },
      ],
      createdAt: isoAgo(20),
      updatedAt: isoAgo(8),
    },
    {
      id: 'read_jaynes',
      title: 'Probability Theory: The Logic of Science',
      author: 'E. T. Jaynes',
      kind: 'book',
      status: 'queue',
      subjectId: 'sub_prob',
      totalUnits: 727,
      currentUnit: 0,
      unitLabel: 'págs',
      incrementalQueue: false,
      year: 2003,
      highlights: [],
      createdAt: isoAgo(12),
      updatedAt: isoAgo(12),
    },
  ];

  const notes: Note[] = [
    {
      id: 'note_bw',
      title: 'Teorema de Bolzano-Weierstrass',
      type: 'proof',
      maturity: 'evergreen',
      subjectId: 'sub_analise',
      topicId: 'top_comp',
      readingId: 'read_elon',
      tags: ['analise-real', 'compacidade', 'demonstracao', 'sequencias'],
      pinned: true,
      content: String.raw`# Teorema de Bolzano-Weierstrass

Esta demonstração conecta o axioma dos intervalos encaixantes com a estrutura de [[Critério de Cauchy e Completude de R]].

:::definition Sequência Limitada
Uma sequência $(x_n)_{n \in \N}$ em $\R$ é dita **limitada** se existe $M > 0$ tal que $|x_n| \le M$ para todo $n \in \N$, isto é, $x_n \in [-M, M]$.
:::

:::theorem Bolzano-Weierstrass
Toda sequência limitada $(x_n)$ de números reais possui pelo menos uma subsequência convergente $(x_{n_k})$.
:::

:::proof Método da Bisseção
Seja $(x_n)$ limitada; então existe um intervalo fechado $I_0 = [a_0, b_0]$ contendo todos os termos da sequência.

Construímos recursivamente uma sequência de intervalos fechados encaixantes $I_0 \supset I_1 \supset I_2 \supset \cdots$ da seguinte forma:
1. Divida $I_k = [a_k, b_k]$ ao meio pelo ponto médio $m_k = \frac{a_k + b_k}{2}$.
2. Pelo menos uma das metades $[a_k, m_k]$ ou $[m_k, b_k]$ contém termos $x_n$ para infinitos índices $n \in \N$. Escolha essa metade como $I_{k+1}$.

Observe que o comprimento satisfaz:
$$|I_k| = \frac{b_0 - a_0}{2^k} \xrightarrow{k \to \infty} 0.$$

Pelo **Teorema dos Intervalos Encaixantes** (consequência direta da completude de $\R$), existe um único ponto $L \in \bigcap_{k=0}^{\infty} I_k$.

Agora escolhemos índices estritamente crescentes $n_1 < n_2 < \cdots$: tome $n_1$ tal que $x_{n_1} \in I_1$; dado $n_k$, como $I_{k+1}$ contém infinitos termos, existe $n_{k+1} > n_k$ com $x_{n_{k+1}} \in I_{k+1}$.

Como $x_{n_k}, L \in I_k$, temos:
$$|x_{n_k} - L| \le |I_k| = \frac{b_0 - a_0}{2^k} \to 0.$$
Logo $\lim_{k \to \infty} x_{n_k} = L$.
:::

:::remark Conexão com Espaços Métricos
Em espaços métricos gerais, a equivalência entre ser *fechado e limitado* e ser *compacto* falha (por exemplo, na bola unitária de $\ell^2$). Ver [[Teorema Espectral para Operadores Auto-Adjuntos]].
:::

## Cards Inline de Revisão
- O que garante a existência do ponto $L \in \bigcap I_k$ na prova de Bolzano-Weierstrass? :: O Teorema dos Intervalos Encaixantes (equivalente à completude de $\R$).
- Toda sequência limitada em $\R$ possui {{uma subsequência convergente}}.
`,
      createdAt: isoAgo(14),
      updatedAt: isoAgo(1),
      lastOpenedAt: isoAgo(1),
    },
    {
      id: 'note_cauchy',
      title: 'Critério de Cauchy e Completude de R',
      type: 'note',
      maturity: 'evergreen',
      subjectId: 'sub_analise',
      topicId: 'top_seq',
      readingId: 'read_elon',
      tags: ['analise-real', 'cauchy', 'evergreen'],
      pinned: false,
      content: String.raw`# Critério de Cauchy e Completude de $\R$

:::definition Sequência de Cauchy
Uma sequência $(x_n)$ é de **Cauchy** se para todo $\eps > 0$ existe $n_0 \in \N$ tal que:
$$m, n > n_0 \implies |x_m - x_n| < \eps.$$
:::

## Propriedades Fundamentais
- Toda sequência convergente é de Cauchy (pela desigualdade triangular).
- Toda sequência de Cauchy é **limitada** (tomando $\eps = 1$).
- Pelo [[Teorema de Bolzano-Weierstrass]], toda sequência de Cauchy em $\R$ possui subsequência convergente $x_{n_k} \to L$, e a condição de Cauchy força toda a sequência a convergir para o mesmo $L$.

:::proposition Equivalência da Completude
Em $\R$, uma sequência converge se, e somente se, é uma sequência de Cauchy.
:::
`,
      createdAt: isoAgo(12),
      updatedAt: isoAgo(2),
      lastOpenedAt: isoAgo(2),
    },
    {
      id: 'note_espectral',
      title: 'Teorema Espectral para Operadores Auto-Adjuntos',
      type: 'proof',
      maturity: 'draft',
      subjectId: 'sub_alglin',
      topicId: 'top_espectro',
      tags: ['algebra-linear', 'demonstracao', 'rascunho'],
      pinned: true,
      content: String.raw`# Teorema Espectral para Operadores Auto-Adjuntos

> **TODO (Continuar rascunho):** Falta completar o passo indutivo sobre o complemento ortogonal $W^\perp$ e revisar o caso complexo vs. real!

:::definition Operador Auto-Adjunto
Seja $V$ um espaço vetorial de dimensão finita com produto interno $\langle \cdot, \cdot \rangle$. Um operador $T: V \to V$ é **auto-adjunto** (ou Hermitiano) se:
$$\langle Tv, w \rangle = \langle v, Tw \rangle, \quad \forall v, w \in V.$$
:::

:::lemma Autovalores Reais
Todo autovalor $\lambda$ de um operador auto-adjunto $T$ é um número real ($\lambda \in \R$).
:::

:::proof
Seja $v \neq 0$ com $Tv = \lambda v$. Então:
$$\lambda \langle v, v \rangle = \langle \lambda v, v \rangle = \langle Tv, v \rangle = \langle v, Tv \rangle = \langle v, \lambda v \rangle = \overline{\lambda}\langle v, v \rangle.$$
Como $\langle v, v \rangle > 0$, segue que $\lambda = \overline{\lambda}$, logo $\lambda \in \R$.
:::

## Próxima etapa a escrever
- Demonstrar que autovetores associados a autovalores distintos são ortogonais.
- Aplicar indução em $\dim V$ usando invariância de $(\operatorname{span}\{v_1\})^\perp$.
- Relacionar com [[Teorema de Bolzano-Weierstrass]] na existência de máximo da forma quadrática $Q(v) = \langle Tv, v \rangle$ na esfera unitária compacta!
`,
      createdAt: isoAgo(8),
      updatedAt: isoAgo(5),
      lastOpenedAt: isoAgo(5),
    },
    {
      id: 'note_artigo_fsrs',
      title: 'Artigo: Por que o FSRS supera o SM-2 na retenção de longo prazo',
      type: 'article',
      maturity: 'in_progress',
      subjectId: 'sub_ciencia',
      topicId: 'top_fsrs',
      readingId: 'read_matuschak',
      tags: ['artigo', 'fsrs', 'ciencia-cognitiva', 'escrita'],
      pinned: false,
      content: String.raw`# Por que o FSRS supera o SM-2 na retenção de longo prazo

*Rascunho de artigo autoral — falta adicionar a seção de comparação empírica e gráficos.*

## 1. O Problema da Curva do Esquecimento
A maioria dos sistemas clássicos de flashcards utiliza variações heurísticas do algoritmo SM-2 (1987). O **FSRS** (*Free Spaced Repetition Scheduler*) modela a memória através de três variáveis de estado (**Modelo DSR**):

- **Difficulty ($D \in [1, 10]$):** complexidade intrínseca do conceito.
- **Stability ($S$):** intervalo em dias para a probabilidade de recordação cair de $100\%$ para $90\%$.
- **Retrievability ($R$):** probabilidade instantânea de lembrar o item após $t$ dias:

$$R(t, S) = \left(1 + \frac{19}{81}\cdot\frac{t}{S}\right)^{-1/2}$$

## 2. Integração com Escrita Perene
Inspirado nas ideias de Andy Matuschak sobre o *Mnemonic Medium*, cards não devem viver isolados: cada flashcard deve apontar para uma nota atômica — como em [[Teorema de Bolzano-Weierstrass]] ou [[Análise Amortizada e Método do Potencial]].

> **Próximo passo do artigo:** Escrever a seção 3 sobre *Leitura Incremental* e como o banco de questões fecha o ciclo de *active recall*.
`,
      createdAt: isoAgo(9),
      updatedAt: isoAgo(4),
      lastOpenedAt: isoAgo(4),
    },
    {
      id: 'note_amort',
      title: 'Análise Amortizada e Método do Potencial',
      type: 'note',
      maturity: 'evergreen',
      subjectId: 'sub_algoritmos',
      topicId: 'top_amort',
      readingId: 'read_clrs',
      tags: ['algoritmos', 'complexidade', 'clrs'],
      pinned: false,
      content: String.raw`# Análise Amortizada e Método do Potencial

A análise amortizada calcula o custo médio por operação no **pior caso** de uma sequência de $n$ operações — sem depender de hipóteses probabilísticas.

:::definition Custo Amortizado pelo Potencial
Dada uma função potencial $\Phi: \mathcal{D} \to \R_{\ge 0}$ com $\Phi(D_0) = 0$, o custo amortizado $\hat{c}_i$ da $i$-ésima operação de custo real $c_i$ é:
$$\hat{c}_i = c_i + \Phi(D_i) - \Phi(D_{i-1}).$$
:::

Somando de $i=1$ até $n$, a soma telescópica garante:
$$\sum_{i=1}^{n} \hat{c}_i = \sum_{i=1}^{n} c_i + \Phi(D_n) - \Phi(D_0) \ge \sum_{i=1}^{n} c_i.$$

:::example Vetor Dinâmico (Array Doubling)
Escolhendo $\Phi(D_i) = 2 \cdot \text{size}_i - \text{cap}_i$, tanto inserções comuns ($c_i = 1, \Delta\Phi = 2$) quanto redimensionamentos ($c_i = k+1, \Delta\Phi = 2 - k$) têm custo amortizado $\hat{c}_i = 3 = O(1)$.
:::
`,
      createdAt: isoAgo(7),
      updatedAt: isoAgo(2),
      lastOpenedAt: isoAgo(2),
    },
  ];

  const questions: Question[] = [
    {
      id: 'q_1',
      prompt:
        'Considere a sequência real $x_n = (-1)^n \\left(1 + \\frac{1}{n}\\right)$. Qual das afirmações a seguir é **correta** sobre $(x_n)$?',
      format: 'multiple_choice',
      options: [
        { key: 'A', text: 'É convergente pois é limitada.' },
        { key: 'B', text: 'É divergente, mas possui exatamente dois pontos de aderência: $-1$ e $1$.' },
        { key: 'C', text: 'É uma sequência de Cauchy em $\\R$.' },
        { key: 'D', text: 'Não possui subsequência convergente.' },
      ],
      correctAnswer: 'B',
      solution:
        'A subsequência dos termos pares satisfaz $x_{2k} = 1 + \\frac{1}{2k} \\to 1$, enquanto a dos termos ímpares satisfaz $x_{2k+1} = -(1 + \\frac{1}{2k+1}) \\to -1$. Como possui duas subsequências com limites distintos, $(x_n)$ diverge, tendo conjunto de pontos de aderência $\\{-1, 1\\}$.',
      subjectId: 'sub_analise',
      topicId: 'top_seq',
      source: 'Elon Lages Lima — Cap. 4',
      year: 2024,
      difficulty: 2,
      tags: ['sequencias', 'subsequencias', 'aderencia'],
      inErrorNotebook: false,
      flagged: false,
      linkedNoteId: 'note_bw',
      attempts: [
        {
          id: 'att_1',
          date: isoAgo(2),
          userAnswer: 'B',
          isCorrect: true,
          timeSpentSec: 48,
          rootCause: 'none',
        },
      ],
      createdAt: isoAgo(10),
      updatedAt: isoAgo(2),
    },
    {
      id: 'q_2',
      prompt:
        'Se $f: (0, 1) \\to \\R$ é contínua e limitada, então $f$ é necessariamente **uniformemente contínua** em $(0, 1)$.',
      format: 'true_false',
      options: [
        { key: 'C', text: 'Certo' },
        { key: 'E', text: 'Errado' },
      ],
      correctAnswer: 'E',
      solution:
        'Falso! Contraexemplo clássico: $f(x) = \\sin(1/x)$ em $(0, 1)$ é contínua e limitada ($|f(x)| \\le 1$), mas oscila arbitrariamente rápido perto de $0$, falhando na continuidade uniforme. A continuidade uniforme seria garantida se o domínio fosse compacto (Teorema de Heine-Cantor) ou se os limites laterais em $0^+$ e $1^-$ existissem.',
      subjectId: 'sub_analise',
      topicId: 'top_cont',
      source: 'Lista MAT-301 / USP',
      year: 2025,
      difficulty: 4,
      tags: ['continuidade-uniforme', 'contraexemplo'],
      inErrorNotebook: true,
      flagged: true,
      attempts: [
        {
          id: 'att_2',
          date: isoAgo(5),
          userAnswer: 'C',
          isCorrect: false,
          timeSpentSec: 64,
          rootCause: 'knowledge_gap',
          takeaway: 'Lembrar sempre do contraexemplo sin(1/x) em (0,1): domínio aberto não é compacto!',
        },
      ],
      createdAt: isoAgo(12),
      updatedAt: isoAgo(5),
    },
    {
      id: 'q_3',
      prompt:
        'Seja $T: V \\to V$ um operador linear auto-adjunto num espaço euclidiano real de dimensão finita. Se $W \\subset V$ é um subespaço $T$-invariante ($T(W) \\subset W$), **demonstre** que $W^\\perp$ também é $T$-invariante.',
      format: 'open_latex',
      correctAnswer: 'Para todo $u \\in W^\\perp$ e $w \\in W$, $\\langle Tu, w \\rangle = \\langle u, Tw \\rangle = 0$ pois $Tw \\in W$.',
      solution:
        'Seja $u \\in W^\\perp$. Queremos provar que $Tu \\in W^\\perp$, ou seja, $\\langle Tu, w \\rangle = 0$ para todo $w \\in W$. Como $T$ é auto-adjunto, temos $\\langle Tu, w \\rangle = \\langle u, Tw \\rangle$. Como $W$ é $T$-invariante, $Tw \\in W$. Por definição de $u \\in W^\\perp$, segue $\\langle u, Tw \\rangle = 0$. Portanto $Tu \\in W^\\perp$. $\\square$',
      subjectId: 'sub_alglin',
      topicId: 'top_espectro',
      source: 'Hoffman & Kunze — Cap. 8',
      year: 2024,
      difficulty: 3,
      tags: ['auto-adjunto', 'demonstracao', 'ortogonalidade'],
      inErrorNotebook: true,
      flagged: false,
      linkedNoteId: 'note_espectral',
      attempts: [
        {
          id: 'att_3',
          date: isoAgo(6),
          userAnswer: 'Esqueci de usar a hipótese T(W) contido em W na troca do produto interno.',
          isCorrect: false,
          timeSpentSec: 150,
          rootCause: 'reading_error',
          takeaway: 'Sempre listar explicitamente cada hipótese do enunciado antes de começar a prova.',
        },
      ],
      createdAt: isoAgo(11),
      updatedAt: isoAgo(6),
    },
    {
      id: 'q_4',
      prompt:
        'Em uma fila implementada com duas pilhas ($S_{in}$ e $S_{out}$), qual é a complexidade amortizada de uma sequência de $n$ operações `enqueue` e `dequeue`?',
      format: 'multiple_choice',
      options: [
        { key: 'A', text: '$O(n)$ por operação, pois `dequeue` pode transferir todos os elementos.' },
        { key: 'B', text: '$O(\\log n)$ amortizado por operação.' },
        { key: 'C', text: '$O(1)$ amortizado por operação.' },
        { key: 'D', text: '$O(n \\log n)$ no total.' },
      ],
      correctAnswer: 'C',
      solution:
        'Cada elemento é inserido em $S_{in}$ uma única vez, transferido para $S_{out}$ no máximo uma vez e removido de $S_{out}$ uma vez. Usando o método do potencial $\\Phi = 2 \\cdot |S_{in}|$, o custo amortizado de cada operação é $O(1)$, totalizando $O(n)$ para $n$ operações.',
      subjectId: 'sub_algoritmos',
      topicId: 'top_amort',
      source: 'CLRS — Cap. 16',
      year: 2023,
      difficulty: 2,
      tags: ['amortizada', 'pilhas', 'estruturas'],
      inErrorNotebook: false,
      flagged: false,
      linkedNoteId: 'note_amort',
      attempts: [
        {
          id: 'att_4',
          date: isoAgo(2),
          userAnswer: 'C',
          isCorrect: true,
          timeSpentSec: 39,
          rootCause: 'none',
        },
      ],
      createdAt: isoAgo(8),
      updatedAt: isoAgo(2),
    },
    {
      id: 'q_5',
      prompt:
        'Um teste diagnóstico tem sensibilidade de $99\\%$ ($P(+|D) = 0{,}99$) e taxa de falso positivo de $5\\%$ ($P(+|\\neg D) = 0{,}05$). Se a prevalência da doença é $P(D) = 0{,}01$, qual é aproximadamente $P(D|+)$?',
      format: 'multiple_choice',
      options: [
        { key: 'A', text: '$\\approx 95\\%$' },
        { key: 'B', text: '$\\approx 50\\%$' },
        { key: 'C', text: '$\\approx 16{,}7\\%$' },
        { key: 'D', text: '$\\approx 1{,}0\\%$' },
      ],
      correctAnswer: 'C',
      solution:
        'Pelo Teorema de Bayes: $$P(D|+) = \\frac{0{,}99 \\times 0{,}01}{0{,}99 \\times 0{,}01 + 0{,}05 \\times 0{,}99} = \\frac{0{,}0099}{0{,}0099 + 0{,}0495} = \\frac{1}{6} \\approx 16{,}67\\%.$$',
      subjectId: 'sub_prob',
      topicId: 'top_bayes',
      source: 'Blitzstein & Hwang — Stat 110',
      year: 2025,
      difficulty: 3,
      tags: ['bayes', 'probabilidade-condicional', 'falacia-taxa-base'],
      inErrorNotebook: true,
      flagged: true,
      attempts: [
        {
          id: 'att_5',
          date: isoAgo(3),
          userAnswer: 'B',
          isCorrect: false,
          timeSpentSec: 95,
          rootCause: 'calculation_error',
          takeaway: 'Cuidado ao multiplicar 0,05 * 0,99 no denominador da probabilidade total.',
        },
      ],
      createdAt: isoAgo(9),
      updatedAt: isoAgo(3),
    },
    {
      id: 'q_6',
      prompt:
        'O algoritmo de Dijkstra com heap binário garante encontrar o caminho mínimo em grafos direcionados com pesos de arestas negativos, desde que não existam ciclos negativos.',
      format: 'true_false',
      options: [
        { key: 'C', text: 'Certo' },
        { key: 'E', text: 'Errado' },
      ],
      correctAnswer: 'E',
      solution:
        'Errado! Dijkstra assume propriedade gulosa: uma vez extraído do heap, a distância de um vértice é definitiva. Arestas negativas podem invalidar essa escolha posteriormente. Para pesos negativos sem ciclos negativos, utiliza-se **Bellman-Ford** ($O(VE)$).',
      subjectId: 'sub_algoritmos',
      topicId: 'top_grafos',
      source: 'POSCOMP / CLRS',
      year: 2024,
      difficulty: 2,
      tags: ['grafos', 'dijkstra', 'bellman-ford'],
      inErrorNotebook: false,
      flagged: false,
      attempts: [
        {
          id: 'att_6',
          date: isoAgo(4),
          userAnswer: 'E',
          isCorrect: true,
          timeSpentSec: 25,
          rootCause: 'none',
        },
      ],
      createdAt: isoAgo(7),
      updatedAt: isoAgo(4),
    },
  ];

  // Flashcards with some due NOW and some scheduled in the future
  const dueSnap = (hoursAgo: number, reps = 2, stability = 4.2, difficulty = 5.1) => ({
    ...createInitialFSRSSnapshot(new Date(now.getTime() - hoursAgo * 3600000)),
    reps,
    stability,
    difficulty,
    state: reps > 0 ? 2 : 0,
    last_review: reps > 0 ? isoAgo(3) : undefined,
  });

  const futureSnap = (daysAhead: number, reps = 3, stability = 12.5, difficulty = 4.5) => ({
    ...createInitialFSRSSnapshot(addDays(now, daysAhead)),
    reps,
    stability,
    difficulty,
    state: 2,
    scheduled_days: daysAhead,
    last_review: isoAgo(1),
  });

  const flashcards: Flashcard[] = [
    {
      id: 'fc_1',
      kind: 'basic',
      front: 'Enuncie o **Teorema de Bolzano-Weierstrass** em $\\R$.',
      back: 'Toda sequência **limitada** $(x_n)$ de números reais possui pelo menos uma **subsequência convergente** $(x_{n_k})$.',
      subjectId: 'sub_analise',
      topicId: 'top_comp',
      sourceNoteId: 'note_bw',
      tags: ['teorema', 'analise-real'],
      fsrs: dueSnap(5, 2, 3.8, 5.2),
      suspended: false,
      createdAt: isoAgo(10),
      updatedAt: isoAgo(3),
    },
    {
      id: 'fc_2',
      kind: 'proof_steps',
      front: 'Demonstre passo a passo o **Teorema de Bolzano-Weierstrass** pelo método da bisseção.',
      back: 'A subsequência $x_{n_k} \\in I_k$ converge para o único ponto $L \\in \\bigcap I_k$ pois $|x_{n_k} - L| \\le (b_0 - a_0)/2^k \\to 0$.',
      steps: [
        'Como $(x_n)$ é limitada, existe $I_0 = [a_0, b_0]$ contendo todos os termos da sequência.',
        'Divida $I_k$ ao meio e escolha a metade $I_{k+1}$ que contém termos para infinitos índices $n$.',
        'Observe que $I_0 \\supset I_1 \\supset \\cdots$ são compactos encaixantes com $|I_k| = (b_0 - a_0)/2^k \\to 0$.',
        'Pelo Teorema dos Intervalos Encaixantes, existe um único $L \\in \\bigcap_{k=0}^\\infty I_k$.',
        'Escolha $n_1 < n_2 < \\cdots$ com $x_{n_k} \\in I_k$; então $|x_{n_k} - L| \\le |I_k| \\to 0$, logo $x_{n_k} \\to L$. $\\square$',
      ],
      subjectId: 'sub_analise',
      topicId: 'top_comp',
      sourceNoteId: 'note_bw',
      tags: ['demonstracao', 'passos'],
      fsrs: dueSnap(2, 1, 2.2, 6.4),
      suspended: false,
      createdAt: isoAgo(8),
      updatedAt: isoAgo(2),
    },
    {
      id: 'fc_3',
      kind: 'question_derived',
      front: 'Dê um contraexemplo de função $f: (0,1) \\to \\R$ que é **contínua e limitada**, mas **não** é uniformemente contínua.',
      back: '$f(x) = \\sin(1/x)$ em $(0, 1)$. Ela oscila infinitas vezes perto de $0$, violando a definição $\\varepsilon$-$\\delta$ uniforme.',
      subjectId: 'sub_analise',
      topicId: 'top_cont',
      sourceQuestionId: 'q_2',
      tags: ['caderno-de-erros', 'contraexemplo'],
      fsrs: dueSnap(8, 1, 1.8, 7.1),
      suspended: false,
      createdAt: isoAgo(5),
      updatedAt: isoAgo(5),
    },
    {
      id: 'fc_4',
      kind: 'cloze',
      front: 'No método do potencial para análise amortizada, o custo amortizado é dado por [ ... ], onde $\\Phi(D_0) = 0$ e $\\Phi(D_i) \\ge 0$.',
      back: 'No método do potencial para análise amortizada, o custo amortizado é dado por **$\\hat{c}_i = c_i + \\Phi(D_i) - \\Phi(D_{i-1})$**, onde $\\Phi(D_0) = 0$ e $\\Phi(D_i) \\ge 0$.',
      subjectId: 'sub_algoritmos',
      topicId: 'top_amort',
      sourceNoteId: 'note_amort',
      tags: ['clrs', 'formula'],
      fsrs: dueSnap(1, 0, 0, 0),
      suspended: false,
      createdAt: isoAgo(4),
      updatedAt: isoAgo(4),
    },
    {
      id: 'fc_5',
      kind: 'basic',
      front: 'Qual é a fórmula da **Retrievability** $R(t, S)$ no algoritmo FSRS?',
      back: '$$R(t, S) = \\left(1 + \\frac{19}{81}\\cdot\\frac{t}{S}\\right)^{-1/2}$$ onde $t$ é o tempo decorrido e $S$ é a estabilidade em dias.',
      subjectId: 'sub_ciencia',
      topicId: 'top_fsrs',
      sourceNoteId: 'note_artigo_fsrs',
      tags: ['fsrs', 'formula'],
      fsrs: dueSnap(3, 2, 4.5, 4.9),
      suspended: false,
      createdAt: isoAgo(6),
      updatedAt: isoAgo(3),
    },
    {
      id: 'fc_6',
      kind: 'basic',
      front: 'Por que todo autovalor de um operador auto-adjunto $T$ é real?',
      back: 'Pois $\\lambda \\langle v, v \\rangle = \\langle Tv, v \\rangle = \\langle v, Tv \\rangle = \\overline{\\lambda}\\langle v, v \\rangle$, e como $v \\neq 0$, $\\lambda = \\overline{\\lambda} \\implies \\lambda \\in \\R$.',
      subjectId: 'sub_alglin',
      topicId: 'top_espectro',
      sourceNoteId: 'note_espectral',
      tags: ['algebra-linear', 'demonstracao'],
      fsrs: futureSnap(2, 3, 9.5, 4.3),
      suspended: false,
      createdAt: isoAgo(8),
      updatedAt: isoAgo(1),
    },
    {
      id: 'fc_7',
      kind: 'question_derived',
      front: 'Qual é a fórmula do **Teorema de Bayes** expandido pela Lei da Probabilidade Total para um evento $D$ e teste positivo $+$?',
      back: '$$P(D|+) = \\frac{P(+|D)P(D)}{P(+|D)P(D) + P(+|\\neg D)P(\\neg D)}$$',
      subjectId: 'sub_prob',
      topicId: 'top_bayes',
      sourceQuestionId: 'q_5',
      tags: ['bayes', 'caderno-de-erros'],
      fsrs: futureSnap(1, 2, 5.0, 5.5),
      suspended: false,
      createdAt: isoAgo(3),
      updatedAt: isoAgo(1),
    },
    {
      id: 'fc_8',
      kind: 'basic',
      front: 'Qual é a definição formal de **Sequência de Cauchy** em $\\R$?',
      back: '$\\forall \\varepsilon > 0, \\exists n_0 \\in \\N$ tal que $m, n > n_0 \\implies |x_m - x_n| < \\varepsilon$.',
      subjectId: 'sub_analise',
      topicId: 'top_seq',
      sourceNoteId: 'note_cauchy',
      tags: ['definicao', 'analise-real'],
      fsrs: futureSnap(4, 4, 16.0, 3.8),
      suspended: false,
      createdAt: isoAgo(12),
      updatedAt: isoAgo(1),
    },
  ];

  const todayKey = toDateKey(now);
  const scheduleBlocks: ScheduleBlock[] = [
    {
      id: 'blk_1',
      title: 'Revisão FSRS da Manhã (Análise & Algoritmos)',
      kind: 'review',
      date: todayKey,
      startTime: '09:00',
      durationMin: 30,
      subjectId: 'sub_analise',
      completed: false,
      notifyMinutesBefore: 10,
      notes: 'Limpar os 5 cards vencidos antes de abrir novos capítulos.',
    },
    {
      id: 'blk_2',
      title: 'Retomar Demonstração: Teorema Espectral',
      kind: 'writing',
      date: todayKey,
      startTime: '14:00',
      durationMin: 60,
      subjectId: 'sub_alglin',
      linkedNoteId: 'note_espectral',
      completed: false,
      notifyMinutesBefore: 15,
      notes: 'Completar passo indutivo no complemento ortogonal.',
    },
    {
      id: 'blk_3',
      title: 'Leitura Incremental: Elon Lages Lima (Cap. 5)',
      kind: 'reading',
      date: todayKey,
      startTime: '16:30',
      durationMin: 50,
      subjectId: 'sub_analise',
      linkedReadingId: 'read_elon',
      completed: false,
      notifyMinutesBefore: 10,
      notes: 'Ler 12 páginas e extrair highlights de séries numéricas.',
    },
    {
      id: 'blk_4',
      title: 'Bloco de Questões: Caderno de Erros (Prob + Análise)',
      kind: 'questions',
      date: toDateKey(addDays(now, 1)),
      startTime: '10:00',
      durationMin: 45,
      subjectId: 'sub_prob',
      completed: false,
      notifyMinutesBefore: 15,
    },
    {
      id: 'blk_5',
      title: 'Continuar Artigo sobre FSRS & Memória',
      kind: 'writing',
      date: toDateKey(addDays(now, 2)),
      startTime: '15:00',
      durationMin: 60,
      subjectId: 'sub_ciencia',
      linkedNoteId: 'note_artigo_fsrs',
      completed: false,
      notifyMinutesBefore: 15,
    },
    {
      id: 'blk_6',
      title: 'Simulado Semanal Cronometrado',
      kind: 'exam',
      date: toDateKey(addDays(now, 4)),
      startTime: '09:30',
      durationMin: 90,
      subjectId: 'sub_algoritmos',
      completed: false,
      notifyMinutesBefore: 30,
    },
  ];

  // Realistic past study sessions for Heatmap & Analytics
  const studySessions: StudySession[] = [
    { id: 'ses_1', subjectId: 'sub_analise', mode: 'pomodoro', durationMin: 50, startedAt: isoAgo(0), endedAt: isoAgo(0), label: 'Bolzano-Weierstrass' },
    { id: 'ses_2', subjectId: 'sub_algoritmos', mode: 'pomodoro', durationMin: 75, startedAt: isoAgo(1), endedAt: isoAgo(1), label: 'CLRS Cap. 16' },
    { id: 'ses_3', subjectId: 'sub_analise', mode: 'pomodoro', durationMin: 100, startedAt: isoAgo(1), endedAt: isoAgo(1), label: 'Sequências de Cauchy' },
    { id: 'ses_4', subjectId: 'sub_prob', mode: 'stopwatch', durationMin: 60, startedAt: isoAgo(2), endedAt: isoAgo(2), label: 'Teorema de Bayes' },
    { id: 'ses_5', subjectId: 'sub_alglin', mode: 'pomodoro', durationMin: 90, startedAt: isoAgo(3), endedAt: isoAgo(3), label: 'Auto-adjuntos' },
    { id: 'ses_6', subjectId: 'sub_ciencia', mode: 'stopwatch', durationMin: 45, startedAt: isoAgo(4), endedAt: isoAgo(4), label: 'Artigo FSRS' },
    { id: 'ses_7', subjectId: 'sub_analise', mode: 'pomodoro', durationMin: 110, startedAt: isoAgo(5), endedAt: isoAgo(5), label: 'Lista MAT-301' },
    { id: 'ses_8', subjectId: 'sub_algoritmos', mode: 'pomodoro', durationMin: 80, startedAt: isoAgo(6), endedAt: isoAgo(6), label: 'Grafos & Dijkstra' },
    { id: 'ses_9', subjectId: 'sub_prob', mode: 'pomodoro', durationMin: 50, startedAt: isoAgo(8), endedAt: isoAgo(8), label: 'Variáveis Aleatórias' },
    { id: 'ses_10', subjectId: 'sub_analise', mode: 'pomodoro', durationMin: 95, startedAt: isoAgo(10), endedAt: isoAgo(10), label: 'Axioma do Supremo' },
    { id: 'ses_11', subjectId: 'sub_alglin', mode: 'stopwatch', durationMin: 65, startedAt: isoAgo(12), endedAt: isoAgo(12), label: 'SVD & Normas' },
    { id: 'ses_12', subjectId: 'sub_algoritmos', mode: 'pomodoro', durationMin: 100, startedAt: isoAgo(14), endedAt: isoAgo(14), label: 'Programação Dinâmica' },
  ];

  const reviewLogs: ReviewLogEntry[] = [
    { id: 'rl_1', cardId: 'fc_1', subjectId: 'sub_analise', rating: 3, reviewedAt: isoAgo(3), scheduledDays: 3 },
    { id: 'rl_2', cardId: 'fc_6', subjectId: 'sub_alglin', rating: 4, reviewedAt: isoAgo(1), scheduledDays: 5 },
    { id: 'rl_3', cardId: 'fc_8', subjectId: 'sub_analise', rating: 3, reviewedAt: isoAgo(1), scheduledDays: 6 },
    { id: 'rl_4', cardId: 'fc_7', subjectId: 'sub_prob', rating: 2, reviewedAt: isoAgo(1), scheduledDays: 2 },
    { id: 'rl_5', cardId: 'fc_2', subjectId: 'sub_analise', rating: 2, reviewedAt: isoAgo(2), scheduledDays: 2 },
  ];

  await db.transaction(
    'rw',
    [db.subjects, db.topics, db.readings, db.notes, db.questions, db.flashcards, db.scheduleBlocks, db.studySessions, db.reviewLogs],
    async () => {
      await db.subjects.bulkPut(subjects);
      await db.topics.bulkPut(topics);
      await db.readings.bulkPut(readings);
      await db.notes.bulkPut(notes);
      await db.questions.bulkPut(questions);
      await db.flashcards.bulkPut(flashcards);
      await db.scheduleBlocks.bulkPut(scheduleBlocks);
      await db.studySessions.bulkPut(studySessions);
      await db.reviewLogs.bulkPut(reviewLogs);
    }
  );

  await ensureV2SeedData();
  await db.settings.update('default', { demoSeedCompleted: true });
}

async function ensureV2SeedData(): Promise<void> {
  const now = new Date();
  const isoAgo = (days: number) => addDays(now, -days).toISOString();

  // Seed sample Feynman Gaps if empty
  const gapCount = await db.gaps.count();
  if (gapCount === 0) {
    const sampleGaps: FeynmanGap[] = [
      {
        id: 'gap_1',
        title: 'Por que compacidade em espaços de dimensão infinita falha para bola fechada e limitada?',
        cause: 'implicit_premise',
        feynmanAttempt:
          'Assumi intuitivamente que fechado + limitado sempre implica compacto, mas em l^2 a base canônica e_n está na bola unitária e a distância entre quaisquer dois termos é sqrt(2), logo não há subsequência de Cauchy.',
        clarification: 'Heine-Borel depende da dimensão finita (propriedade de pré-compacidade / cobertura finita).',
        subjectId: 'sub_analise',
        topicId: 'top_comp',
        sourceNoteId: 'note_bw',
        resolved: false,
        createdAt: isoAgo(3),
        updatedAt: isoAgo(3),
      },
      {
        id: 'gap_2',
        title: 'Escolha da função potencial Phi na Análise Amortizada de tabelas hash dinâmicas',
        cause: 'concept',
        feynmanAttempt:
          'Quando ocorre contração (halving) com fator de carga 1/4, ainda travo para mostrar por que Phi precisa medir o afastamento de 1/2 para cobrir tanto expansão quanto contração.',
        subjectId: 'sub_algoritmos',
        topicId: 'top_amort',
        sourceNoteId: 'note_amort',
        resolved: false,
        createdAt: isoAgo(2),
        updatedAt: isoAgo(2),
      },
    ];
    await db.gaps.bulkPut(sampleGaps);
  }

  // Seed one completed 30/40/30 guided session for telemetry baseline
  const gsCount = await db.guidedSessions.count();
  if (gsCount === 0) {
    const start = new Date(now.getTime() - 26 * 3600000);
    const firstOut = new Date(start.getTime() + 28 * 60000);
    const end = new Date(start.getTime() + 60 * 60000);
    const sampleGuided: GuidedSession = {
      id: 'gs_1',
      title: 'Bolzano-Weierstrass e Intervalos Encaixantes',
      subjectId: 'sub_analise',
      topicId: 'top_comp',
      phase: 'completed',
      plannedTotalMin: 60,
      targetQuestions: [
        'Como a bisseção garante convergência da subsequência?',
        'Onde exatamente usamos a completude de R na prova?',
      ],
      acceptanceCriteria: 'Reproduzir a demonstração sem consulta e gerar 2 cards FSRS.',
      interruptions: [{ at: new Date(start.getTime() + 18 * 60000).toISOString(), reason: 'notification' }],
      diffuseBreakCount: 1,
      outputs: [
        {
          kind: 'note',
          title: 'Teorema de Bolzano-Weierstrass',
          refId: 'note_bw',
          createdAt: firstOut.toISOString(),
        },
        {
          kind: 'flashcard',
          title: 'Passos de prova Bolzano-Weierstrass',
          refId: 'fc_2',
          createdAt: end.toISOString(),
        },
      ],
      startedAt: start.toISOString(),
      firstOutputAt: firstOut.toISOString(),
      endedAt: end.toISOString(),
      actualDurationMin: 60,
    };
    await db.guidedSessions.put(sampleGuided);
  }

  // Backfill realistic calibration confidence on seed review logs if missing
  const existingLogs = await db.reviewLogs.toArray();
  for (const log of existingLogs) {
    if (log.confidence === undefined) {
      const conf = log.rating >= 3 ? 3 : 2;
      await db.reviewLogs.update(log.id, {
        confidence: conf,
        overconfidentMiss: log.rating === 1 && conf === 3,
      });
    }
  }
}
