import { createContext, Fragment, useContext, useMemo, type ReactNode } from 'react';
import { GFM, parser, type MarkdownConfig } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ArrowUpRight, Check, X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ChatChart } from '../agents/ChatChartBlock';
import { parseChatChart } from '../agents/chatChart';
import { ColorText, Highlight, colorTextParts } from './richInline';
import { cellTone, delimiterAligns, numericColumns, type CellTone, type ColumnAlign } from './tableFormat';

// Renders Markdown as React elements from the Lezer syntax
// tree the editor already uses — no HTML strings, so nothing is injected.
// ponytail: no syntax highlighting in code blocks, no math; add if replies need it.

const OPEN_BRACKET = 91; // '['
const WIKILINK_CLOSE = ']]';

/** `[[target]]` as one node; without it the parser reads `[target]` as a reference link. */
const Wikilink: MarkdownConfig = {
  defineNodes: ['Wikilink'],
  parseInline: [
    {
      name: 'Wikilink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== OPEN_BRACKET || cx.char(pos + 1) !== OPEN_BRACKET) return -1;
        const rest = cx.slice(pos + 2, cx.end);
        const close = rest.indexOf(WIKILINK_CLOSE);
        if (close <= 0 || rest.slice(0, close).includes('\n')) return -1;
        return cx.addElement(cx.elt('Wikilink', pos, pos + 2 + close + WIKILINK_CLOSE.length));
      },
    },
  ],
};

const markdownParser = parser.configure([GFM, Wikilink, Highlight, ColorText]);

/** Opens a `[[target]]`; when absent (no caller handles it), wikilinks show as plain text. */
const WikilinkContext = createContext<((target: string) => void) | null>(null);

function WikilinkText({ target }: { target: string }) {
  const onOpen = useContext(WikilinkContext);
  // Basename of the path part only: a heading after '#' may contain '/'.
  const hash = target.indexOf('#');
  const path = hash === -1 ? target : target.slice(0, hash);
  const name = path.replace(/^.*\//, '').replace(/\.md$/i, '');
  const label = hash === -1 ? name : `${name} › ${target.slice(hash + 1)}`;
  if (!onOpen) return <>[[{target}]]</>;
  // A span, not a <button>: WebKit lays buttons out as atomic boxes, so a long
  // link wrapped inside its own centered block and pushed the punctuation after it
  // onto separate lines. An inline span wraps with the sentence.
  return (
    <span
      role="link"
      tabIndex={0}
      title={target}
      onClick={() => onOpen(target)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onOpen(target);
      }}
      className="cursor-pointer rounded-[5px] bg-[color-mix(in_srgb,var(--accent-link)_8%,transparent)] box-decoration-clone px-1 text-accent-link hover:bg-[color-mix(in_srgb,var(--accent-link)_16%,transparent)]"
    >
      {label}
    </span>
  );
}

/** Syntax tokens that are never shown. */
const MARKS = new Set([
  'HeaderMark', 'EmphasisMark', 'CodeMark', 'CodeInfo', 'LinkMark', 'URL', 'LinkTitle', 'LinkLabel',
  'QuoteMark', 'ListMark', 'TableDelimiter', 'StrikethroughMark', 'EscapeMark', 'HighlightMark',
]);

/** Nodes whose text between children is shown (inline content). */
const INLINE_CONTAINERS = new Set([
  'Paragraph', 'Emphasis', 'StrongEmphasis', 'Strikethrough', 'Highlight', 'Link', 'Image', 'TableCell', 'Task',
  'ATXHeading1', 'ATXHeading2', 'ATXHeading3', 'ATXHeading4', 'ATXHeading5', 'ATXHeading6',
  'SetextHeading1', 'SetextHeading2',
]);

const HEADING_CLASS = 'mt-2 font-semibold text-fg-prominent';
const SAFE_URL = /^(https?:|mailto:)/i;

function childNodes(node: SyntaxNode): SyntaxNode[] {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
  return children;
}

function urlOf(node: SyntaxNode, source: string): string | null {
  const urlNode = node.getChild('URL');
  return urlNode ? source.slice(urlNode.from, urlNode.to) : null;
}

/** Children of `node`, plus the plain text between them when `node` is inline. */
function renderChildren(node: SyntaxNode, source: string): ReactNode[] {
  const isInline = INLINE_CONTAINERS.has(node.name);
  const output: ReactNode[] = [];
  let position = node.from;
  for (const child of childNodes(node)) {
    if (isInline && child.from > position) output.push(source.slice(position, child.from));
    output.push(<Fragment key={child.from}>{renderNode(child, source)}</Fragment>);
    position = child.to;
  }
  if (isInline && node.to > position) output.push(source.slice(position, node.to));
  return output;
}

function codeText(node: SyntaxNode, source: string): string {
  return node.getChildren('CodeText').map((part) => source.slice(part.from, part.to)).join('');
}

/** `https://blog.google/x` → `blog.google`; a bare URL's chip shows only this. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** A link as a small blue-tinted chip (the chat pills' look, inline), opening in the browser.
 *  Inline, not inline-flex, so a long label still wraps; `box-decoration-clone` keeps each line's edges. */
function LinkText({ url, children, isBare }: { url: string | null; children: ReactNode; isBare: boolean }) {
  if (!url || !SAFE_URL.test(url)) return <>{children}</>;
  return (
    <a
      href={url}
      title={url}
      onClick={(event) => {
        event.preventDefault();
        void openUrl(url);
      }}
      className="rounded-[5px] border border-[color-mix(in_srgb,var(--accent-link)_30%,transparent)] bg-[color-mix(in_srgb,var(--accent-link)_8%,transparent)] box-decoration-clone px-1 text-accent-link no-underline transition-colors duration-panel ease-panel hover:border-[color-mix(in_srgb,var(--accent-link)_65%,transparent)] hover:bg-[color-mix(in_srgb,var(--accent-link)_14%,transparent)]"
    >
      {isBare ? hostOf(url) : children}
      <ArrowUpRight size={ICON_SIZE.xs} weight="bold" className="ml-0.5 inline align-[-1px] opacity-70" />
    </a>
  );
}

/** A row's cell slots in column order; null where a cell is empty (Lezer emits no node for it). */
function rowCells(row: SyntaxNode): (SyntaxNode | null)[] {
  const kids = childNodes(row);
  const slots: (SyntaxNode | null)[] = [];
  let current: SyntaxNode | null = null;
  for (const kid of kids) {
    if (kid.name === 'TableDelimiter') {
      slots.push(current);
      current = null;
    } else current = kid;
  }
  slots.push(current);
  const hasLeadingPipe = kids[0]?.name === 'TableDelimiter';
  const hasTrailingPipe = kids[kids.length - 1]?.name === 'TableDelimiter';
  return slots.slice(hasLeadingPipe ? 1 : 0, hasTrailingPipe ? -1 : undefined);
}

const ALIGN_CLASS: Record<ColumnAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right' };

function ToneCell({ tone }: { tone: Exclude<CellTone, null> }) {
  if (tone === 'yes') return <Check size={ICON_SIZE.xs} weight="bold" aria-label="yes" className="inline text-accent-tag" />;
  if (tone === 'no') return <X size={ICON_SIZE.xs} weight="bold" aria-label="no" className="inline text-accent-link-broken" />;
  return <span className="text-fg-faint">—</span>;
}

/** Framed table: lifted header, hairline row rules, number columns right-aligned with tabular
 *  figures, yes/no/blank cells as glyphs, first column as the row label. */
function MarkdownTable({ node, source }: { node: SyntaxNode; source: string }) {
  const header = node.getChild('TableHeader');
  const delimiterRow = node.getChildren('TableDelimiter')[0];
  const body = node.getChildren('TableRow').map(rowCells);
  const textOf = (cell: SyntaxNode | null) => (cell ? source.slice(cell.from, cell.to) : '');
  const numeric = numericColumns(body.map((row) => row.map(textOf)));
  const explicit = delimiterRow ? delimiterAligns(source.slice(delimiterRow.from, delimiterRow.to)) : [];
  const alignOf = (column: number): ColumnAlign => explicit[column] ?? (numeric.has(column) ? 'right' : 'left');

  const renderCell = (cell: SyntaxNode | null, column: number) => {
    const tone = cellTone(textOf(cell));
    const classes = [
      'px-2.5 py-1.5 align-top',
      ALIGN_CLASS[tone ? 'center' : alignOf(column)],
      numeric.has(column) ? 'whitespace-nowrap tabular-nums' : '',
      column === 0 ? 'font-medium text-fg-prominent' : '',
    ].join(' ');
    return (
      <td key={column} className={classes}>
        {tone ? <ToneCell tone={tone} /> : cell && renderChildren(cell, source)}
      </td>
    );
  };

  return (
    <div className="mx-9 my-3 overflow-x-auto rounded-chat border border-border-subtle bg-bg-dashboard-card">
      <table className="w-full border-collapse text-[0.92em]">
        {header && (
          <thead>
            <tr className="border-b border-border-default bg-[color-mix(in_srgb,var(--fg-full)_4%,transparent)]">
              {rowCells(header).map((cell, column) => (
                <th
                  key={column}
                  className={`min-w-24 px-2.5 align-bottom [text-wrap:balance] py-1.5 text-[0.82em] font-medium uppercase tracking-label text-fg-muted ${ALIGN_CLASS[alignOf(column)]}`}
                >
                  {cell && renderChildren(cell, source)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {body.map((row, index) => (
            <tr
              key={index}
              className="border-t border-border-subtle transition-colors duration-panel ease-panel first:border-t-0 hover:bg-[color-mix(in_srgb,var(--fg-full)_3%,transparent)]"
            >
              {row.map(renderCell)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderNode(node: SyntaxNode, source: string): ReactNode {
  if (MARKS.has(node.name)) return null;
  const children = () => renderChildren(node, source);
  switch (node.name) {
    case 'Paragraph':
      return <p>{children()}</p>;
    case 'ATXHeading1':
    case 'SetextHeading1':
      return <h3 className={`${HEADING_CLASS} text-[1.15em]`}>{children()}</h3>;
    case 'ATXHeading2':
    case 'SetextHeading2':
      return <h4 className={`${HEADING_CLASS} text-[1.05em]`}>{children()}</h4>;
    case 'ATXHeading3':
    case 'ATXHeading4':
    case 'ATXHeading5':
    case 'ATXHeading6':
      return <h5 className={HEADING_CLASS}>{children()}</h5>;
    case 'StrongEmphasis':
      return <strong className="font-semibold text-fg-prominent">{children()}</strong>;
    case 'Emphasis':
      return <em>{children()}</em>;
    case 'Strikethrough':
      return <s>{children()}</s>;
    case 'Highlight':
      return <mark className="rounded-[3px] bg-[color-mix(in_srgb,var(--accent-warning)_30%,transparent)] box-decoration-clone px-0.5 text-fg-prominent">{children()}</mark>;
    case 'ColorText': {
      const parts = colorTextParts(source.slice(node.from, node.to));
      return parts ? <span className="font-medium" style={{ color: parts.color }}>{parts.text}</span> : source.slice(node.from, node.to);
    }
    case 'InlineCode':
      return <code className="rounded-chat bg-bg px-1 font-mono text-[0.92em]">{source.slice(node.from, node.to).replace(/^`+|`+$/g, '')}</code>;
    case 'FencedCode':
    case 'CodeBlock': {
      const info = node.getChild('CodeInfo');
      const chart = info && source.slice(info.from, info.to).trim() === 'chart' ? parseChatChart(codeText(node, source)) : null;
      // A ```chart block that doesn't parse (still streaming, or bad) shows as the code it is.
      if (chart) return <ChatChart chart={chart} />;
      return <pre className="overflow-x-auto rounded-chat bg-bg p-2 font-mono text-[0.92em]">{codeText(node, source)}</pre>;
    }
    case 'Link':
    case 'Autolink':
      return <LinkText url={urlOf(node, source)} isBare={node.name === 'Autolink'}>{node.name === 'Autolink' ? null : children()}</LinkText>;
    case 'Wikilink':
      return <WikilinkText target={source.slice(node.from + 2, node.to - WIKILINK_CLOSE.length)} />;
    case 'Image':
      return <span className="text-fg-muted">[image: {children()}]</span>;
    case 'Escape':
      return source.slice(node.from + 1, node.to);
    case 'TaskMarker':
      return /x/i.test(source.slice(node.from, node.to)) ? '☑' : '☐';
    case 'HardBreak':
      return <br />;
    case 'BulletList':
      return <ul className="list-disc pl-5">{children()}</ul>;
    case 'OrderedList':
      return <ol className="list-decimal pl-5">{children()}</ol>;
    case 'ListItem':
      return <li className="[&>p]:my-0">{children()}</li>;
    case 'Blockquote':
      return <blockquote className="border-l-2 border-border-strong pl-2 text-fg-muted">{children()}</blockquote>;
    case 'HorizontalRule':
      return <hr className="border-border-subtle" />;
    case 'Table':
      return <MarkdownTable node={node} source={source} />;
    default:
      // Anything unhandled (HTML, entities, ...) shows as its source text — escaped by React.
      return node.firstChild ? children() : source.slice(node.from, node.to);
  }
}

interface MarkdownContentProps {
  text: string;
  /** Makes `[[target]]` clickable; the target is the text between the brackets. */
  onOpenWikilink?: (target: string) => void;
}

/** Safe on partial input, including streaming replies and clipped previews. */
export function MarkdownContent({ text, onOpenWikilink }: MarkdownContentProps) {
  const content = useMemo(() => renderChildren(markdownParser.parse(text).topNode, text), [text]);
  return (
    <WikilinkContext.Provider value={onOpenWikilink ?? null}>
      <div className="flex flex-col gap-1.5 break-words text-fg">{content}</div>
    </WikilinkContext.Provider>
  );
}
