// Runnable check: `node --experimental-strip-types src/agents/tldr.check.ts`
import { splitTldr } from './tldr.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`tldr check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(splitTldr('The long part.\n\n<tldr>Short. **Sweet.**</tldr>'), { tldr: 'Short. **Sweet.**', body: 'The long part.' }, 'lifts a trailing summary out');
equal(splitTldr('Body\n\n<tldr>Still stream'), { tldr: null, body: 'Body' }, 'an unfinished summary is hidden');
equal(splitTldr('Plain reply.'), { tldr: null, body: 'Plain reply.' }, 'no summary, text unchanged');
equal(splitTldr('<tldr> x </tldr>\n\nBody'), { tldr: 'x', body: 'Body' }, 'a leading summary still works');
equal(splitTldr('Body\n\n<tldr></tldr>'), { tldr: null, body: 'Body' }, 'an empty summary is dropped');
console.log('tldr check passed');
