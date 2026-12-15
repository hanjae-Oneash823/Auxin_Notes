import type { EditorView } from '@codemirror/view';
import {
  BracketsSquare,
  CheckSquare,
  Code,
  CodeBlock,
  Image,
  ListBullets,
  ListNumbers,
  Minus,
  Plus,
  Quotes,
  Table,
  TextB,
  TextHOne,
  TextHThree,
  TextHTwo,
  TextItalic,
  TextStrikethrough,
  type Icon,
} from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { Robot } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { agentPresetItems } from '../terminal/terminalAgent';
import { agentTargetFromPath } from '../terminal/terminalAgentPrompt';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { useHoverTooltip } from '../ui/HoverTooltip';
import { SLASH_COMMANDS } from './extensions/slashCommandPlugin';
import { BLOCK_PREFIX, HEADING_PREFIX, toggleInlineMark, toggleLinePrefix } from './formatText';

function applyInline(view: EditorView, mark: string): void {
  const { from, to } = view.state.selection.main;
  view.dispatch(toggleInlineMark(view.state.doc.toString(), from, to, mark));
}

function applyLinePrefix(view: EditorView, prefix: (index: number) => string, family: RegExp): void {
  const { doc, selection } = view.state;
  const first = doc.lineAt(selection.main.from);
  const last = doc.lineAt(selection.main.to);
  const lines = doc.sliceString(first.from, last.to).split('\n');
  const insert = toggleLinePrefix(lines, prefix, family).join('\n');
  view.dispatch({ changes: { from: first.from, to: last.to, insert }, selection: { anchor: first.from + insert.length } });
}

/** `[[selection]]`, cursor left inside the brackets so autocomplete can take over. */
function insertWikilink(view: EditorView): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  view.dispatch({ changes: { from, to, insert: `[[${selected}]]` }, selection: { anchor: from + 2 + selected.length } });
}

/** Inserts a slash-menu snippet: in place on an empty line, else on a new line below. */
function insertSnippet(view: EditorView, label: string): void {
  const command = SLASH_COMMANDS.find((candidate) => candidate.label === label);
  if (!command) throw new Error(`FormatToolbar: unknown slash snippet "${label}"`);
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const isLineEmpty = line.text.trim() === '';
  const from = isLineEmpty ? line.from : line.to;
  const insert = isLineEmpty ? command.snippet : `\n${command.snippet}`;
  const start = isLineEmpty ? from : from + 1;
  view.dispatch({ changes: { from, to: line.to, insert }, selection: { anchor: start + command.cursorOffset } });
}

interface ToolAction {
  label: string;
  Icon: Icon;
  run: (view: EditorView) => void;
}

const bullet = () => '- ';
const numbered = (index: number) => `${index + 1}. `;

const TOOL_GROUPS: ReadonlyArray<ReadonlyArray<ToolAction>> = [
  [
    { label: 'Bold', Icon: TextB, run: (view) => applyInline(view, '**') },
    { label: 'Italic', Icon: TextItalic, run: (view) => applyInline(view, '_') },
    { label: 'Strikethrough', Icon: TextStrikethrough, run: (view) => applyInline(view, '~~') },
    { label: 'Inline code', Icon: Code, run: (view) => applyInline(view, '`') },
  ],
  [
    { label: 'Heading 1', Icon: TextHOne, run: (view) => applyLinePrefix(view, () => '# ', HEADING_PREFIX) },
    { label: 'Heading 2', Icon: TextHTwo, run: (view) => applyLinePrefix(view, () => '## ', HEADING_PREFIX) },
    { label: 'Heading 3', Icon: TextHThree, run: (view) => applyLinePrefix(view, () => '### ', HEADING_PREFIX) },
  ],
  [
    { label: 'Bullet list', Icon: ListBullets, run: (view) => applyLinePrefix(view, bullet, BLOCK_PREFIX) },
    { label: 'Numbered list', Icon: ListNumbers, run: (view) => applyLinePrefix(view, numbered, BLOCK_PREFIX) },
    { label: 'Task', Icon: CheckSquare, run: (view) => applyLinePrefix(view, () => '- [ ] ', BLOCK_PREFIX) },
    { label: 'Quote', Icon: Quotes, run: (view) => applyLinePrefix(view, () => '> ', BLOCK_PREFIX) },
  ],
  [
    { label: 'Code block', Icon: CodeBlock, run: (view) => insertSnippet(view, 'Code block') },
    { label: 'Divider', Icon: Minus, run: (view) => insertSnippet(view, 'Divider') },
    { label: 'Table', Icon: Table, run: (view) => insertSnippet(view, 'Table') },
    { label: 'Wikilink', Icon: BracketsSquare, run: insertWikilink },
  ],
];

const BUTTON_CLASS =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-row transition-colors duration-panel ease-panel enabled:hover:bg-border-subtle enabled:hover:text-fg-prominent disabled:opacity-30';

/** Strip chrome shared by every tool strip (note formatting, PDF viewer). */
export const TOOL_STRIP_CLASS =
  'no-scrollbar flex h-10 shrink-0 items-center overflow-x-auto overflow-y-hidden bg-bg-toolbar px-3 shadow-[inset_0_-1px_0_var(--border-default)]';

export const ToolDivider = () => <span aria-hidden className="mx-1.5 h-5 w-px shrink-0 bg-border-subtle" />;

interface ToolButtonProps {
  label: string;
  Icon: Icon;
  onRun: () => void;
  /** Fixed icon color; otherwise it follows the button's text color. */
  iconColor?: string;
  /** Toggled on: filled icon, prominent color. */
  isActive?: boolean;
  isDisabled?: boolean;
}

/** mousedown is cancelled so the editor keeps its selection while the button is pressed. */
export function ToolButton({ label, Icon: ToolIcon, onRun, iconColor, isActive = false, isDisabled = false }: ToolButtonProps) {
  const { hoverProps, hide, tooltip } = useHoverTooltip(label, { isBelowPreferred: true });
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-pressed={isActive}
        disabled={isDisabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          hide();
          onRun();
        }}
        {...hoverProps}
        className={`${BUTTON_CLASS} ${isActive ? 'text-fg-prominent' : 'text-fg-muted'}`}
      >
        <ToolIcon size={ICON_SIZE.xl} color={iconColor} weight={isActive ? 'fill' : 'regular'} />
      </button>
      {tooltip}
    </>
  );
}

/** Opens a new agent session about this note. One claude/codex preset starts
 *  right away; several get a pick menu (same items as "ask agent about this"). */
function AskAgentButton({ notePath }: { notePath: string }) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);

  function ask() {
    const items = agentPresetItems(agentTargetFromPath(notePath, false));
    if (items.length === 1) {
      items[0].onSelect?.();
      return;
    }
    const rect = anchorRef.current?.getBoundingClientRect();
    const fallback: ContextMenuItem[] = [{ label: 'No claude/codex presets — add one in the Terminal', disabled: true }];
    if (rect) setMenu({ x: rect.left, y: rect.bottom + 4, items: items.length ? items : fallback });
  }

  return (
    <span ref={anchorRef} className="flex">
      <ToolButton label="Ask AI about this note" Icon={Robot} onRun={ask} iconColor="var(--accent-link)" />
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </span>
  );
}

interface FormatToolbarProps {
  /** Absolute path of the open note. */
  notePath: string;
  getView: () => EditorView | null;
  onInsertImage: () => void;
  onAddTab: () => void;
}

/** Formatting strip pinned above a note: inline marks, headings, lists, blocks,
 *  then the note-level inserts (image, internal tab) at the far end. */
export function FormatToolbar({ notePath, getView, onInsertImage, onAddTab }: FormatToolbarProps) {
  const run = (action: (view: EditorView) => void) => () => {
    const view = getView();
    if (!view) return;
    action(view);
    view.focus();
  };

  return (
    <div role="toolbar" aria-label="Formatting" className={TOOL_STRIP_CLASS}>
      {/* mx-auto, not justify-center: stays centered but scrolls from the left edge when too narrow. */}
      <div className="mx-auto flex w-max items-center gap-1">
      {TOOL_GROUPS.map((group, index) => (
        <div key={index} className="flex shrink-0 items-center gap-0.5">
          {index > 0 && <ToolDivider />}
          {group.map((tool) => (
            <ToolButton key={tool.label} label={tool.label} Icon={tool.Icon} onRun={run(tool.run)} />
          ))}
        </div>
      ))}
      <div className="flex shrink-0 items-center gap-0.5">
        <ToolDivider />
        <ToolButton label="Insert image" Icon={Image} onRun={onInsertImage} />
        <ToolButton label="Add tab" Icon={Plus} onRun={onAddTab} />
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <ToolDivider />
        <AskAgentButton notePath={notePath} />
      </div>
      </div>
    </div>
  );
}
