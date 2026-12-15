// Runnable check: `node --experimental-strip-types src/agents/newChatPick.check.ts`
import { DEFAULT_PICK, parsePick, pickedPreset, type AgentColumn } from './newChatPick.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`newChatPick check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const preset = (id: string) => ({ id, label: id, command: id });
const columns: AgentColumn[] = [
  { provider: 'claude', normal: preset('claude'), risky: preset('dsp-claude') },
  { provider: 'codex', normal: preset('codex') },
];

equal(pickedPreset(columns, { provider: 'claude', isSkipping: true })?.id, 'dsp-claude', 'skip picks the risky version');
equal(pickedPreset(columns, { provider: 'claude', isSkipping: false })?.id, 'claude', 'no skip picks the normal version');
equal(pickedPreset(columns, { provider: 'codex', isSkipping: true })?.id, 'codex', 'no risky version falls back to normal');
equal(pickedPreset(columns, { provider: 'agy', isSkipping: false })?.id, 'claude', 'missing agent falls back to the first');
equal(pickedPreset([], DEFAULT_PICK), undefined, 'no presets, nothing to start');

equal(parsePick('{"provider":"agy","isSkipping":true}'), { provider: 'agy', isSkipping: true }, 'valid pick round-trips');
equal(parsePick('{"provider":"gpt","isSkipping":true}'), DEFAULT_PICK, 'unknown provider resets');
equal(parsePick('not json'), DEFAULT_PICK, 'garbage resets');
equal(parsePick(null), DEFAULT_PICK, 'nothing saved gives the default');

console.log('newChatPick check passed');
