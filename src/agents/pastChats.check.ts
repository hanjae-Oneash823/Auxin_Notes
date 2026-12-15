// Runnable check: `node --experimental-strip-types src/agents/pastChats.check.ts`
import { MAX_PAST_CHATS, archiveChat, closedLabel } from './pastChats.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`pastChats check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const once = archiveChat([], { id: 'a' }, 1);
equal(once, [{ id: 'a', closedAt: 1 }], 'archives with closedAt');

const twice = archiveChat(archiveChat(once, { id: 'b' }, 2), { id: 'a' }, 3);
equal(twice.map((chat) => chat.id), ['a', 'b'], 'newest first, no duplicate when closed again');
equal(twice[0].closedAt, 3, 're-closing updates the time');

let many = once;
for (let i = 0; i < MAX_PAST_CHATS + 5; i += 1) many = archiveChat(many, { id: `x${i}` }, i);
equal(many.length, MAX_PAST_CHATS, 'capped');
equal(many[0].id, `x${MAX_PAST_CHATS + 4}`, 'cap drops the oldest');

const now = new Date(2026, 11, 12, 18, 0).getTime();
equal(/9/.test(closedLabel(new Date(2026, 11, 12, 9, 5).getTime(), now)), true, 'today shows a time');
equal(/2025/.test(closedLabel(new Date(2025, 0, 3).getTime(), now)), true, 'older years show the year');
equal(/2026/.test(closedLabel(new Date(2026, 0, 3).getTime(), now)), false, 'this year omits the year');

console.log('pastChats check passed');
