// Runnable check: `node --experimental-strip-types src/agents/toolFamilies.check.ts`
import { familyCounts, familyOf, familyPhrase } from './toolFamilies.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`toolFamilies check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(familyOf('Read'), 'read', 'Read is a read');
equal(familyOf('mcp__notes__search'), 'other', 'unknown tools fall back to other');
equal(
  familyCounts([{ name: 'Read' }, { name: 'Read' }, { name: 'Bash' }, { name: 'Grep' }, { name: 'Glob' }]),
  [
    { family: 'read', count: 2 },
    { family: 'run', count: 1 },
    { family: 'search', count: 2 },
  ],
  'counts per family, in first-seen order',
);
equal(familyPhrase('read', 3, false), 'read 3 files', 'finished phrase');
equal(familyPhrase('run', 1, true), 'running 1 command', 'pending phrase, singular');

console.log('toolFamilies check passed');
