import React from 'react';

function renderInlineFormatted(text: string): React.ReactNode[] {
  // Strip markdown links [label](url) -> label cleanly before inline emphasis parsing
  const cleaned = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(cleaned.slice(lastIdx, match.index));
    }
    const token = match[0];
    keyCounter += 1;
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b_${keyCounter}`} className="font-semibold text-[#09142B]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('__') && token.endsWith('__')) {
      nodes.push(
        <strong key={`bu_${keyCounter}`} className="font-semibold text-[#09142B]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i_${keyCounter}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`c_${keyCounter}`} className="px-1 py-0.5 bg-slate-100 rounded text-xs font-mono text-[#09142B]">
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < cleaned.length) {
    // Remove any stray unmatched markdown symbols
    nodes.push(cleaned.slice(lastIdx).replace(/[*`#]/g, ''));
  }

  return nodes;
}

export function stripMarkdownSymbols(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*•+]\s+/gm, '')
    .replace(/^\d+[.)]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*`]/g, '')
    .replace(/\n+/g, ' ')
    .trim();
}

export function FormattedDescription({ text, compact = false }: { text: string; compact?: boolean }) {
  if (!text || !text.trim()) return null;

  const textSizeClass = compact ? 'text-xs' : 'text-sm';
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let keyCounter = 0;

  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    keyCounter += 1;
    if (listType === 'ul') {
      blocks.push(
        <ul key={`ul_${keyCounter}`} className={`list-disc ps-5 space-y-1 ${textSizeClass} text-slate-600 leading-relaxed`}>
          {listItems.map((item, idx) => (
            <li key={`li_${keyCounter}_${idx}`}>{renderInlineFormatted(item)}</li>
          ))}
        </ul>
      );
    } else {
      blocks.push(
        <ol key={`ol_${keyCounter}`} className={`list-decimal ps-5 space-y-1 ${textSizeClass} text-slate-600 leading-relaxed`}>
          {listItems.map((item, idx) => (
            <li key={`oli_${keyCounter}_${idx}`}>{renderInlineFormatted(item)}</li>
          ))}
        </ol>
      );
    }
    listType = null;
    listItems = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushList();
      keyCounter += 1;
      blocks.push(<hr key={`hr_${keyCounter}`} className="border-slate-200 my-2" />);
      continue;
    }

    // Markdown headings (#, ##, ###, ...)
    const headingMatch = trimmed.match(/^(#{1,6})\s*(.+)$/);
    if (headingMatch) {
      flushList();
      keyCounter += 1;
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].replace(/#+$/, '').trim();
      blocks.push(
        <h3
          key={`h_${keyCounter}`}
          className={`font-display font-bold text-[#09142B] pt-1 ${
            level <= 2 ? 'text-base' : textSizeClass
          }`}
        >
          {renderInlineFormatted(headingText)}
        </h3>
      );
      continue;
    }

    // Unordered list items (-, *, •, +)
    const ulMatch = trimmed.match(/^[-*•+]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(ulMatch[1]);
      continue;
    }

    // Ordered list items (1. or 1))
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(olMatch[1]);
      continue;
    }

    flushList();

    // Blockquote
    if (trimmed.startsWith('>')) {
      keyCounter += 1;
      blocks.push(
        <blockquote
          key={`bq_${keyCounter}`}
          className={`border-s-2 border-[#2563EB] ps-3 ${textSizeClass} text-slate-600 italic leading-relaxed`}
        >
          {renderInlineFormatted(trimmed.replace(/^>+\s*/, ''))}
        </blockquote>
      );
      continue;
    }

    // Short standalone colon-terminated subheading or standalone bold heading followed by content
    const isStandaloneBoldHeading = /^\*\*[^*]+\*\*$/.test(trimmed) || /^__[^_]+__$/.test(trimmed);
    if (
      (trimmed.endsWith(':') || isStandaloneBoldHeading) &&
      trimmed.length <= 72 &&
      i + 1 < lines.length &&
      lines[i + 1].trim().length > 0
    ) {
      keyCounter += 1;
      blocks.push(
        <h4 key={`sh_${keyCounter}`} className={`font-display ${textSizeClass} font-bold text-[#09142B] pt-1`}>
          {renderInlineFormatted(trimmed)}
        </h4>
      );
      continue;
    }

    keyCounter += 1;
    blocks.push(
      <p key={`p_${keyCounter}`} className={`${textSizeClass} text-slate-600 leading-relaxed`}>
        {renderInlineFormatted(trimmed)}
      </p>
    );
  }

  flushList();

  return <div className={compact ? 'space-y-1.5' : 'space-y-2.5'}>{blocks}</div>;
}
