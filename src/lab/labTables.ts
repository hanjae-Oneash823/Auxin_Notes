import { parser } from '@lezer/markdown';
import { Table } from '@lezer/markdown';
import { serializeGrid } from '../editor/extensions/tableOps.ts';

const tableParser = parser.configure([Table]);

/** Pasted tables often carry a blank line between the header and the `---` row, which stops them parsing as tables. */
export const tidyLogTables = (text: string): string =>
  text.replace(/^([ \t]*\|.*)\n(?:[ \t]*\n)+(?=[ \t]*\|[ \t:|-]*-[ \t:|-]*$)/gm, '$1\n');

/** Use the markdown parser so table-like text inside code fences stays code. */
export function logTableParts(text: string): { text: string; table: boolean }[] {
  const parts: { text: string; table: boolean }[] = [];
  let from = 0;
  tableParser.parse(text).iterate({ enter(node) {
    if (node.name !== 'Table') return;
    if (node.from > from) parts.push({ text: text.slice(from, node.from), table: false });
    parts.push({ text: text.slice(node.from, node.to), table: true });
    from = node.to;
    return false;
  } });
  if (from < text.length) parts.push({ text: text.slice(from), table: false });
  return parts;
}

export const newLogTable = () => serializeGrid({ cells: [['Column 1', 'Column 2'], ['', ''], ['', '']], align: [null, null] });
export const appendLogTable = (text: string) => `${text.trimEnd()}\n\n${newLogTable()}\n\n`;
