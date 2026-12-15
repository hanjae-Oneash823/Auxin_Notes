// Run with: node --experimental-strip-types src/lab/labTables.check.ts
import { appendLogTable, logTableParts, newLogTable, tidyLogTables } from './labTables.ts';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}
const text = appendLogTable('before') + 'after';
const parts = logTableParts(text);
assert(parts.map((part) => part.text).join('') === text, 'Splitting must preserve every character');
assert(parts.filter((part) => part.table).length === 1, 'Inserted table must parse as a table');
assert(logTableParts(`\`\`\`\n${newLogTable()}\n\`\`\``).every((part) => !part.table), 'Code fences must stay code');
assert(logTableParts(`${newLogTable()}\n\ntext\n\n${newLogTable()}`).filter((part) => part.table).length === 2, 'Multiple tables must stay separate');
assert(logTableParts('ordinary | text').every((part) => !part.table), 'Ordinary pipes must stay text');
const gapped = '| a | b |\n\n| --- | --- |\n| 1 | 2 |';
assert(logTableParts(tidyLogTables(gapped)).some((part) => part.table), 'Blank line before the delimiter row must be removed');
assert(tidyLogTables('| a |\n\n| b |') === '| a |\n\n| b |', 'Blank lines between ordinary rows stay');
console.log('labTables checks passed');
