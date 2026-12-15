import { useMemo } from 'react';
import { Feather } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { EDIT_TOOLS, type ChatItem, type PermissionDecision, type ToolItem } from './chatStream';
import { lineDiff, type DiffLine } from './lineDiff';
import { ERROR_INK, Pill, ToolPill, formatDuration } from './ChatPills';

// Tool calls, edit diffs, permission prompts and turn summaries in the chat.

const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
const TEXT_STYLE = { fontSize: 'var(--font-size-sm)' };
const PREVIEW_MAX_CHARS = 600;
const DIFF_MARK: Record<DiffLine['kind'], string> = { same: ' ', add: '+', remove: '-' };
const DIFF_CLASS: Record<DiffLine['kind'], string> = {
  same: 'text-fg-faint',
  add: 'text-accent-neon-green',
  remove: 'text-accent-link-broken',
};

type Json = Record<string, unknown>;

function field(input: unknown, key: string): unknown {
  return typeof input === 'object' && input !== null ? (input as Json)[key] : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Before/after text pairs an edit tool's input describes. */
function editPairs(name: string, input: unknown): Array<[string, string]> {
  if (name === 'Edit') return [[text(field(input, 'old_string')), text(field(input, 'new_string'))]];
  if (name === 'Write') return [['', text(field(input, 'content'))]];
  if (name === 'NotebookEdit') return [['', text(field(input, 'new_source'))]];
  const edits = field(input, 'edits');
  if (name === 'MultiEdit' && Array.isArray(edits)) {
    return edits.map((edit): [string, string] => [text(field(edit, 'old_string')), text(field(edit, 'new_string'))]);
  }
  return [];
}

function EditDiff({ name, input }: { name: string; input: unknown }) {
  const lines = useMemo(() => editPairs(name, input).flatMap(([before, after]) => lineDiff(before, after)), [name, input]);
  if (lines.length === 0) return null;
  return (
    <pre className="mt-1 max-h-64 overflow-auto rounded-chat bg-bg p-1.5 font-mono" style={SMALL_STYLE}>
      {lines.map((line, index) => (
        <div key={index} className={DIFF_CLASS[line.kind]}>
          {DIFF_MARK[line.kind]} {line.text}
        </div>
      ))}
    </pre>
  );
}

function statusMark(tools: ToolItem[]): { mark: string; isError: boolean } {
  if (tools.some((tool) => tool.result === undefined)) return { mark: '…', isError: false };
  const isError = tools.some((tool) => tool.isError);
  return { mark: isError ? '✗' : '✓', isError };
}

function ToolSummaryLine({ tools, label, detail }: { tools: ToolItem[]; label: string; detail: string }) {
  const { mark, isError } = statusMark(tools);
  return (
    <summary className="chat-summary flex cursor-pointer list-none items-center gap-1.5 font-mono hover:text-fg-muted">
      <span className={isError ? 'text-accent-link-broken' : ''}>{mark}</span>
      <span className="text-fg-muted">{label}</span>
      <span className="truncate">{detail}</span>
    </summary>
  );
}

function ToolResult({ tool }: { tool: ToolItem }) {
  if (!tool.result) return null;
  return <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-chat bg-bg p-1.5 font-mono">{tool.result}</pre>;
}

const EDIT_INK = 'var(--accent-trash)';

function fileName(input: unknown): string {
  const path = text(field(input, 'file_path')) || text(field(input, 'notebook_path'));
  return path.split('/').pop() ?? '';
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** An edit as one pill — quill, "wrote N lines", +/- counts, file — that opens to the diff. */
function EditPill({ item }: { item: ToolItem }) {
  const lines = useMemo(() => editPairs(item.name, item.input).flatMap(([before, after]) => lineDiff(before, after)), [item.name, item.input]);
  const added = lines.filter((line) => line.kind === 'add').length;
  const removed = lines.filter((line) => line.kind === 'remove').length;
  const isErasure = added === 0 && removed > 0;
  const isPending = item.result === undefined;
  const ink = item.isError ? ERROR_INK : EDIT_INK;
  const verb = item.isError ? "couldn't write" : isPending ? 'writing' : isErasure ? 'erased' : 'wrote';
  const expanded = (
    <>
      <EditDiff name={item.name} input={item.input} />
      {item.isError && <ToolResult tool={item} />}
    </>
  );
  return (
    <Pill ink={ink} expanded={expanded}>
      <Feather size={ICON_SIZE.md} weight="duotone" className="quill-writing shrink-0" style={{ color: ink }} />
      <span className="shrink-0 italic" style={{ color: ink }}>
        {verb} {plural(isErasure ? removed : added, 'line')}
      </span>
      {added > 0 && removed > 0 && (
        <span className="shrink-0 font-mono">
          <span className="text-accent-neon-green">+{added}</span> <span className="text-accent-link-broken">−{removed}</span>
        </span>
      )}
      <span className="min-w-0 truncate font-mono" title={text(field(item.input, 'file_path'))}>
        {fileName(item.input)}
      </span>
    </Pill>
  );
}

/** One call inside an opened tool pill: `✓ Read  notes/plan.md`, opening to its output. */
function ToolCallDetail({ tool }: { tool: ToolItem }) {
  return (
    <details className="text-fg-faint" style={SMALL_STYLE}>
      <ToolSummaryLine tools={[tool]} label={tool.name} detail={tool.summary} />
      <ToolResult tool={tool} />
    </details>
  );
}

function ToolCallList({ tools }: { tools: ToolItem[] }) {
  return (
    <div className="mt-1 flex flex-col gap-1 border-l border-border-subtle pl-2">
      {tools.map((tool) => (
        <ToolCallDetail key={tool.id} tool={tool} />
      ))}
    </div>
  );
}

/** One tool call: edits as a "wrote N lines" pill, anything else as a tool pill. */
export function ToolRow({ item }: { item: ToolItem }) {
  if (EDIT_TOOLS.has(item.name)) return <EditPill item={item} />;
  return (
    <ToolPill tools={[item]}>
      <ToolCallList tools={[item]} />
    </ToolPill>
  );
}

/** A run of tool calls as one pill, e.g. `read 3 files · ran 1 command`. */
export function ToolGroup({ tools }: { tools: ToolItem[] }) {
  return (
    <ToolPill tools={tools}>
      <ToolCallList tools={tools} />
    </ToolPill>
  );
}

function PermissionPreview({ toolName, input }: { toolName: string; input: unknown }) {
  if (EDIT_TOOLS.has(toolName)) return <EditDiff name={toolName} input={input} />;
  const command = text(field(input, 'command'));
  const preview = command ? `$ ${command}` : JSON.stringify(input, null, 2) ?? '';
  const clipped = preview.length > PREVIEW_MAX_CHARS ? `${preview.slice(0, PREVIEW_MAX_CHARS - 1)}…` : preview;
  return <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-chat bg-bg p-1.5 font-mono" style={SMALL_STYLE}>{clipped}</pre>;
}

const DECISION_LABEL: Record<PermissionDecision, string> = { allow: 'allowed', 'allow-always': 'allowed for this session', deny: 'denied' };

interface PermissionCardProps {
  item: Extract<ChatItem, { kind: 'permission' }>;
  onDecide: (decision: PermissionDecision) => void;
}

/** Allow/deny prompt showing exactly what will run. Keys (empty composer): y · a · n. */
export function PermissionCard({ item, onDecide }: PermissionCardProps) {
  const canAlwaysAllow = item.suggestions.length > 0;
  return (
    <div className="rounded-chat border-2 border-border-strong p-2" style={TEXT_STYLE}>
      <div className="text-fg-prominent">Allow {item.toolName}?</div>
      {item.description && <div className="mt-0.5 break-words text-fg-muted">{item.description}</div>}
      <PermissionPreview toolName={item.toolName} input={item.input} />
      {item.decision ? (
        <div className="mt-1 text-fg-faint">{DECISION_LABEL[item.decision]}</div>
      ) : (
        <div className="mt-1.5 flex items-center gap-3">
          <button type="button" onClick={() => onDecide('allow')} className="text-fg-muted hover:text-accent-neon-green">
            [y allow]
          </button>
          {canAlwaysAllow && (
            <button type="button" onClick={() => onDecide('allow-always')} className="text-fg-muted hover:text-accent-neon-green">
              [a always this session]
            </button>
          )}
          <button type="button" onClick={() => onDecide('deny')} className="text-fg-muted hover:text-accent-link-broken">
            [n deny]
          </button>
        </div>
      )}
    </div>
  );
}

/** Space under an answer, before the next message: two lines of chat text (font size × line height 1.5). */
export const ANSWER_GAP = 'calc(2 * 1.5 * var(--font-size-sm))';

function formatTokens(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
}

/** `13s · 1.0k tokens out · $0.013` after each finished turn. */
export function TurnSummary({ item }: { item: Extract<ChatItem, { kind: 'summary' }> }) {
  const parts = [
    item.durationMs !== null && formatDuration(item.durationMs),
    item.outputTokens !== null && `${formatTokens(item.outputTokens)} tokens out`,
    item.costUsd !== null && `$${item.costUsd.toFixed(3)}`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <div className="text-center text-fg-faint" style={SMALL_STYLE}>
      — {parts.join(' · ')} —
    </div>
  );
}
