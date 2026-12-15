// Runnable check for log comments:
//   node --experimental-strip-types --no-warnings src/lab/labComments.check.ts
import { addComment, removeComment, splitComments } from './labComments.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`labComments check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const first = addComment('ran SL02', { date: '2026-11-10', time: '09:12', text: 'check the\nfloor' });
equal(first, 'ran SL02\n\n> 💬 2026-11-10 09:12 · check the floor', 'first comment: blank line, newlines flattened');
const second = addComment(first, { date: '2026-11-11', time: '14:00', text: 'done' });
equal(second, `${first}\n> 💬 2026-11-11 14:00 · done`, 'later comments stack directly');
equal(addComment('x', { date: '2026-11-10', time: '09:12', text: '  ' }), 'x', 'empty comment is ignored');
equal(splitComments(second), {
  text: 'ran SL02',
  comments: [{ date: '2026-11-10', time: '09:12', text: 'check the floor' }, { date: '2026-11-11', time: '14:00', text: 'done' }],
}, 'splits text from comments');
equal(splitComments('> a normal quote').comments.length, 0, 'ordinary quotes are not comments');
equal(removeComment(second, 0), 'ran SL02\n\n> 💬 2026-11-11 14:00 · done', 'removes the requested comment');
equal(removeComment(first, 0), 'ran SL02', 'removing the last comment drops the trailing blank line');
console.log('labComments check passed');
