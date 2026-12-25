import React, { useMemo } from 'react';
import { renderInlineRichText, renderMarkdownMath } from '../lib/markdownMath';

interface RichMathViewProps {
  content: string;
  inline?: boolean;
  editorialSerif?: boolean;
  existingNoteTitles?: Set<string>;
  onWikilinkClick?: (title: string) => void;
  className?: string;
}

export const RichMathView: React.FC<RichMathViewProps> = ({
  content,
  inline = false,
  editorialSerif = false,
  existingNoteTitles,
  onWikilinkClick,
  className = '',
}) => {
  const html = useMemo(() => {
    if (inline) {
      return renderInlineRichText(content, existingNoteTitles);
    }
    return renderMarkdownMath(content, existingNoteTitles);
  }, [content, inline, existingNoteTitles]);

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest('[data-wikilink]') as HTMLElement | null;
    if (target && onWikilinkClick) {
      e.preventDefault();
      e.stopPropagation();
      const linkTitle = target.getAttribute('data-wikilink');
      if (linkTitle) onWikilinkClick(linkTitle);
    }
  };

  if (inline) {
    return (
      <span
        onClick={handleClick}
        className={className}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <div
      onClick={handleClick}
      className={`athenaeum-prose ${editorialSerif ? 'editorial-serif' : ''} ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
