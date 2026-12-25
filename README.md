# Athenaeum — Estúdio Avançado de Estudos (Local-First)

Sistema completo e unificado de organização de estudos, construído com **React + TypeScript + Vite + Tailwind CSS + IndexedDB (`Dexie.js`) + `ts-fsrs` + `KaTeX`**.

## Módulos Integrados
1. **Hoje & Radar de Continuidade:** Resumo diário de revisões FSRS, blocos do calendário, foco líquido vs. meta e detecção automática de rascunhos/leituras parados há mais de `N` dias.
2. **Estúdio estilo Obsidian + LaTeX:** Editor Markdown com Split/Preview em tempo real, `[[wikilinks]]` com autocomplete, painel de backlinks, sumário automático, ambientes matemáticos numerados (`:::theorem`, `:::definition`, `:::lemma`, `:::proposition`, `:::corollary`, `:::proof` com $\square$), barra de snippets LaTeX, extração 1-clique de cards inline (`Pergunta :: Resposta` e `{{cloze}}`) e exportação `.md`.
3. **Grafo de Conhecimento Interativo:** Visualização em rede física (Canvas) conectando notas, demonstrações e leituras por disciplina.
4. **Revisão Espaçada (FSRS):** Algoritmo moderno FSRS (`ts-fsrs`) suportando Frente & Verso, Cloze, Demonstração Passo a Passo e cards derivados do Caderno de Erros, com atalhos de teclado (`Espaço`, `1`, `2`, `3`, `4`).
5. **Banco de Questões & Caderno de Erros:** Questões de Múltipla Escolha, Certo/Errado e Discursivas em LaTeX, cronômetro por questão, diagnóstico de causa raiz (*Lacuna Conceitual*, *Erro de Leitura*, *Armadilha*, *Erro de Cálculo*) e conversão 1-clique em Flashcard FSRS.
6. **Hub de Leituras & Leitura Incremental:** Controle de livros, papers, artigos e cursos com barra de progresso, fila de leitura incremental, highlights promovíveis para Nota ou Card e cópia BibTeX.
7. **Calendário Dedicado & Notificações do Navegador:** Visões Dia, Semana e Mês com projeção automática de carga FSRS, time-blocking vinculado a rascunhos/leituras, alertas via Web Notifications API + Service Worker e exportação `.ics`.
8. **Matriz Retrospectiva & Analytics:** Tabela de domínio real por assunto (Vermelho/Âmbar/Verde) alimentada pelo desempenho em questões e retenção FSRS, heatmap de consistência de 12 semanas e gráficos analíticos.

## Como Executar Localmente
```bash
npm install
npm run dev
```
Abra `http://127.0.0.1:5173` no navegador. Todos os seus dados são salvos automaticamente no **IndexedDB** local, com backup completo em `.json` e exportação `.md` disponíveis em **Configurações**.

## Publicação Automática no GitHub Pages (PWA Offline)
O projeto já inclui `base: './'`, Service Worker com cache offline (`public/sw.js`) e workflow GitHub Actions (`.github/workflows/deploy.yml`):
1. Crie um repositório no GitHub (ex.: `athenaeum-study`).
2. Conecte e envie a branch `main`:
   ```bash
   git remote add origin https://github.com/SEU_USUARIO/athenaeum-study.git
   git push -u origin main
   ```
3. No GitHub, abra **Settings → Pages → Build and deployment → Source** e selecione **GitHub Actions**.
4. Após o workflow concluir (~1 min), acesse `https://SEU_USUARIO.github.io/athenaeum-study/` e instale o PWA pelo navegador (desinstalando o app apontando para `127.0.0.1:5174` se quiser ficar só com a versão permanente).
