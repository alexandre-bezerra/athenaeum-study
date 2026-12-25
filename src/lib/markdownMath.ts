import katex from 'katex';

export interface ParsedInlineCard {
  kind: 'basic' | 'cloze';
  front: string;
  back: string;
}

/**
 * Extracts all [[Wikilink]] targets from markdown content.
 */
export function extractWikilinks(content: string): string[] {
  const regex = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  const links = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    const target = match[1].trim();
    if (target) links.add(target);
  }
  return Array.from(links);
}

/**
 * Extracts RemNote-style inline flashcards (`Question :: Answer`) and Cloze (`{{c1::text}}` or `{{text}}`)
 */
export function extractInlineCards(content: string): ParsedInlineCard[] {
  const cards: ParsedInlineCard[] = [];
  const lines = content.split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```') || line.startsWith(':::')) continue;

    // Basic inline card: "Front :: Back" (avoid matching :::)
    const qaMatch = line.match(/^[-*]?\s*(.+?)\s*::\s+(.+)$/);
    if (qaMatch && !line.includes(':::')) {
      cards.push({
        kind: 'basic',
        front: qaMatch[1].trim(),
        back: qaMatch[2].trim(),
      });
      continue;
    }

    // Cloze line: contains {{...}}
    if (/\{\{([^}]+)\}\}/.test(line)) {
      const cleanLine = line.replace(/^[-*]\s+/, '');
      const answerParts: string[] = [];
      const front = cleanLine.replace(/\{\{(?:c\d+::)?([^}]+)\}\}/g, (_m, inner) => {
        answerParts.push(inner.trim());
        return '[ ... ]';
      });
      if (answerParts.length > 0) {
        cards.push({
          kind: 'cloze',
          front,
          back: cleanLine.replace(/\{\{(?:c\d+::)?([^}]+)\}\}/g, '**$1**'),
        });
      }
    }
  }
  return cards;
}

const MATH_ENV_LABELS: Record<string, string> = {
  theorem: 'Teorema',
  definition: 'Definição',
  lemma: 'Lema',
  proposition: 'Proposição',
  corollary: 'Corolário',
  proof: 'Demonstração',
  remark: 'Observação',
  example: 'Exemplo',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderLatexToHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      macros: {
        '\\R': '\\mathbb{R}',
        '\\N': '\\mathbb{N}',
        '\\Z': '\\mathbb{Z}',
        '\\Q': '\\mathbb{Q}',
        '\\C': '\\mathbb{C}',
        '\\eps': '\\varepsilon',
      },
    });
  } catch {
    return `<code class="text-rose-400">${escapeHtml(tex)}</code>`;
  }
}

/**
 * Renders inline markdown + inline LaTeX ($...$) + [[wikilinks]] + {{cloze}}.
 */
export function renderInlineRichText(
  raw: string,
  existingNoteTitles?: Set<string>
): string {
  const placeholders: string[] = [];
  const stash = (html: string) => {
    const idx = placeholders.length;
    placeholders.push(html);
    return `@@PH_${idx}@@`;
  };

  let text = raw;

  // 1. Display math inside paragraphs $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex) =>
    stash(renderLatexToHtml(tex, true))
  );

  // 2. Inline code `...`
  text = text.replace(/`([^`\n]+)`/g, (_m, code) =>
    stash(`<code>${escapeHtml(code)}</code>`)
  );

  // 3. Inline math $...$
  text = text.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_m, tex) =>
    stash(renderLatexToHtml(tex, false))
  );

  // 4. Wikilinks [[Target]] or [[Target|Alias]]
  text = text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => {
    const cleanTarget = target.trim();
    const label = (alias || cleanTarget).trim();
    const exists = !existingNoteTitles || existingNoteTitles.has(cleanTarget.toLowerCase());
    const tooltip = exists
      ? `Abrir nota: ${cleanTarget}`
      : `Criar nova nota: ${cleanTarget}`;
    return stash(
      `<a href="#" role="button" data-wikilink="${escapeHtml(cleanTarget)}" title="${escapeHtml(
        tooltip
      )}" class="wikilink-chip ${exists ? '' : 'missing'}">${escapeHtml(label)}</a>`
    );
  });

  // 5. Cloze highlight {{c1::...}} or {{...}}
  text = text.replace(/\{\{(?:c\d+::)?([^}]+)\}\}/g, (_m, inner) =>
    stash(`<span class="inline-card-pill">${escapeHtml(inner)}</span>`)
  );

  // Escape remaining HTML safely
  text = escapeHtml(text);

  // Bold, italic, strikethrough
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // Markdown links [text](url)
  text = text.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-indigo-400 underline underline-offset-2 hover:text-indigo-300">$1</a>'
  );

  // Restore placeholders
  text = text.replace(/@@PH_(\d+)@@/g, (_m, idx) => placeholders[Number(idx)] ?? '');
  return text;
}

const MATH_ENV_START_RE =
  /^:::(theorem|definition|lemma|proposition|corollary|proof|remark|example)(?:\s+(.*))?$/i;
const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const HR_RE = /^(\*{3,}|-{3,}|_{3,})$/;
const UL_RE = /^\s*[-*+]\s+/;
const OL_RE = /^\s*\d+\.\s+/;

function isBlockStarter(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('```')) return true;
  if (MATH_ENV_START_RE.test(trimmed)) return true;
  if (trimmed.startsWith('$$')) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(trimmed)) return true;
  if (trimmed.startsWith('>')) return true;
  if (UL_RE.test(line)) return true;
  if (OL_RE.test(line)) return true;
  return false;
}

/**
 * Full block-level Markdown + LaTeX + Theorem/Proof Callouts renderer.
 * Guaranteed O(n) termination for any arbitrary or partially-typed input.
 */
export function renderMarkdownMath(
  markdown: string,
  existingNoteTitles?: Set<string>,
  depth = 0
): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const counters: Record<string, number> = {};

  let i = 0;
  while (i < lines.length) {
    const startI = i;
    const line = lines[i];

    // 1. Fenced code block ```lang
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      out.push(
        `<pre><code class="language-${escapeHtml(lang)}">${escapeHtml(
          codeLines.join('\n')
        )}</code></pre>`
      );
      continue;
    }

    // 2. Structured Mathematical Environment :::theorem [Title] ... :::
    const envMatch = depth < 6 ? line.trim().match(MATH_ENV_START_RE) : null;
    if (envMatch) {
      const envType = envMatch[1].toLowerCase();
      const envTitle = envMatch[2]?.trim() || '';
      const bodyLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') {
        bodyLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing :::
      const bodyHtml = renderMarkdownMath(bodyLines.join('\n'), existingNoteTitles, depth + 1);
      const label = MATH_ENV_LABELS[envType] || envType;
      let numberSuffix = '';
      if (envType !== 'proof' && envType !== 'remark') {
        counters[envType] = (counters[envType] || 0) + 1;
        numberSuffix = ` ${counters[envType]}`;
      }
      const titleHtml = envTitle
        ? `<span class="math-env-title">(${renderInlineRichText(envTitle, existingNoteTitles)})</span>`
        : '';
      const qedHtml =
        envType === 'proof' ? `<div class="math-env-proof-qed" title="Quod Erat Demonstrandum">&#9633;</div>` : '';

      out.push(
        `<div class="math-env math-env-${envType}">
          <div class="math-env-header"><span>${label}${numberSuffix}</span>${titleHtml}</div>
          <div class="math-env-body">${bodyHtml}</div>
          ${qedHtml}
        </div>`
      );
      continue;
    }

    // 3. Multi-line Display Math block $$ ... $$
    if (line.trim().startsWith('$$')) {
      const trimmed = line.trim();
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        const inner = trimmed.slice(2, -2);
        out.push(`<div class="my-3">${renderLatexToHtml(inner, true)}</div>`);
        i++;
        continue;
      }
      const mathLines: string[] = [trimmed.slice(2)];
      i++;
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        mathLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) {
        mathLines.push(lines[i].trim().slice(0, -2));
        i++;
      }
      out.push(`<div class="my-3">${renderLatexToHtml(mathLines.join('\n'), true)}</div>`);
      continue;
    }

    // 4. Headings (# to ######)
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length);
      const content = renderInlineRichText(headingMatch[2], existingNoteTitles);
      out.push(`<h${level}>${content}</h${level}>`);
      i++;
      continue;
    }

    // 5. Horizontal rule
    if (HR_RE.test(line.trim())) {
      out.push('<hr />');
      i++;
      continue;
    }

    // 6. Blockquote
    if (line.trim().startsWith('>') && depth < 6) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push(
        `<blockquote>${renderMarkdownMath(quoteLines.join('\n'), existingNoteTitles, depth + 1)}</blockquote>`
      );
      continue;
    }

    // 7. Unordered list
    if (UL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && UL_RE.test(lines[i])) {
        const itemText = lines[i].replace(UL_RE, '');
        items.push(`<li>${renderInlineRichText(itemText, existingNoteTitles)}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // 8. Ordered list
    if (OL_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && OL_RE.test(lines[i])) {
        const itemText = lines[i].replace(OL_RE, '');
        items.push(`<li>${renderInlineRichText(itemText, existingNoteTitles)}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // 9. Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // 10. Paragraph (always consumes at least the current line to guarantee termination)
    const paraLines: string[] = [lines[i]];
    i++;
    while (i < lines.length && !isBlockStarter(lines[i])) {
      paraLines.push(lines[i]);
      i++;
    }
    out.push(`<p>${renderInlineRichText(paraLines.join(' '), existingNoteTitles)}</p>`);

    // Final safety invariant: never stall on the same index
    if (i === startI) {
      i++;
    }
  }

  return out.join('\n');
}

export function extractHeadings(markdown: string): { level: number; text: string }[] {
  const headings: { level: number; text: string }[] = [];
  for (const line of markdown.split('\n')) {
    const m = line.match(/^(#{1,3})\s+(.+)$/);
    if (m) {
      headings.push({ level: m[1].length, text: m[2].trim() });
    }
  }
  return headings;
}
