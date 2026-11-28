import { Fragment, type ReactNode } from 'react';

function renderInlineFormatting(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${idx}-${part}`} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={`${idx}-${part}`}>{part}</Fragment>;
  });
}

interface SafeMarkdownProps {
  content: string;
}

/** Renders structured advisor Markdown (paragraphs, lists, and bold text) safely without raw HTML injection. */
export function SafeMarkdown({ content }: SafeMarkdownProps) {
  const lines = content.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let bulletItems: string[] = [];
  let numberedItems: string[] = [];

  const flushLists = (keyPrefix: number) => {
    if (bulletItems.length > 0) {
      blocks.push(
        <ul key={`ul-${keyPrefix}`} className="list-disc space-y-1.5 pl-5 text-sm text-slate-800">
          {bulletItems.map((item, i) => (
            <li key={`${i}-${item.slice(0, 20)}`} className="leading-relaxed">
              {renderInlineFormatting(item)}
            </li>
          ))}
        </ul>
      );
      bulletItems = [];
    }
    if (numberedItems.length > 0) {
      blocks.push(
        <ol
          key={`ol-${keyPrefix}`}
          className="list-decimal space-y-1.5 pl-5 text-sm text-slate-800"
        >
          {numberedItems.map((item, i) => (
            <li key={`${i}-${item.slice(0, 20)}`} className="leading-relaxed">
              {renderInlineFormatting(item)}
            </li>
          ))}
        </ol>
      );
      numberedItems = [];
    }
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushLists(index);
      return;
    }

    const bulletMatch = line.match(/^(?:•|-|\*)\s+(.+)$/);
    if (bulletMatch) {
      if (numberedItems.length > 0) flushLists(index);
      bulletItems.push(bulletMatch[1]);
      return;
    }

    const numMatch = line.match(/^\d+\.\s+(.+)$/);
    if (numMatch) {
      if (bulletItems.length > 0) flushLists(index);
      numberedItems.push(numMatch[1]);
      return;
    }

    flushLists(index);
    blocks.push(
      <p key={`p-${index}`} className="text-sm text-slate-800 leading-relaxed">
        {renderInlineFormatting(line)}
      </p>
    );
  });

  flushLists(lines.length);

  return <div className="space-y-2.5">{blocks}</div>;
}
