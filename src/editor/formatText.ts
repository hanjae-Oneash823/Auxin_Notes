// Pure markdown formatting edits behind the editor's format toolbar — no
// CodeMirror imports, so formatText.check.ts can run them under plain node.

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface FormatEdit {
  changes: TextChange[];
  selection: { anchor: number; head: number };
}

/** Wraps the selection in `mark` (e.g. `**`), or unwraps it when the mark is
 *  already there — either inside the selection's edges or just outside them. */
export function toggleInlineMark(doc: string, from: number, to: number, mark: string): FormatEdit {
  const size = mark.length;
  const selected = doc.slice(from, to);

  const isWrappedInside = selected.length >= size * 2 && selected.startsWith(mark) && selected.endsWith(mark);
  if (isWrappedInside) {
    const inner = selected.slice(size, -size);
    return { changes: [{ from, to, insert: inner }], selection: { anchor: from, head: from + inner.length } };
  }

  const isWrappedOutside = doc.slice(from - size, from) === mark && doc.slice(to, to + size) === mark;
  if (from >= size && isWrappedOutside) {
    return {
      changes: [{ from: from - size, to: to + size, insert: selected }],
      selection: { anchor: from - size, head: to - size },
    };
  }

  return {
    changes: [{ from, to, insert: `${mark}${selected}${mark}` }],
    selection: { anchor: from + size, head: to + size },
  };
}

/** Headings replace each other; list/quote/task markers replace each other. */
export const HEADING_PREFIX = /^#{1,6} /;
export const BLOCK_PREFIX = /^([-*+] \[[ xX]\] |[-*+] |\d+\. |> )/;

/** Gives every line `prefix(i)` (swapping out any same-family prefix, keeping
 *  indentation) — or strips it from all of them when every line already has
 *  exactly that prefix, so pressing the same button twice undoes it. */
export function toggleLinePrefix(lines: readonly string[], prefix: (index: number) => string, family: RegExp): string[] {
  const split = lines.map((line) => {
    const indent = line.match(/^\s*/)?.[0] ?? '';
    const body = line.slice(indent.length);
    const existing = body.match(family)?.[0] ?? '';
    return { indent, existing, rest: body.slice(existing.length) };
  });
  const isAlreadyApplied = split.every((line, index) => line.existing === prefix(index));
  return split.map((line, index) => `${line.indent}${isAlreadyApplied ? '' : prefix(index)}${line.rest}`);
}
