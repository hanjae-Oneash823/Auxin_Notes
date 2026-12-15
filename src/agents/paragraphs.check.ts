// Runnable check: `node --experimental-strip-types src/agents/paragraphs.check.ts`
import { blockEnds } from './paragraphs.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`paragraphs check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const slices = (text: string, isComplete: boolean) => blockEnds(text, isComplete).map((end) => text.slice(0, end).trim());

equal(slices('One.\n\nTwo.', true), ['One.', 'One.\n\nTwo.'], 'blank lines split blocks');
equal(slices('One.\n\nTwo is stream', false), ['One.'], 'the block still streaming stays hidden');
equal(slices('One.\n\n\n\nTwo.\n\n', false), ['One.', 'One.\n\n\n\nTwo.'], 'runs of blank lines end one block');
equal(slices('Code:\n\n```\na\n\nb\n```\n\nAfter.', true), ['Code:', 'Code:\n\n```\na\n\nb\n```', 'Code:\n\n```\na\n\nb\n```\n\nAfter.'], 'a blank line inside a fence does not split');
equal(slices('- a\n- b', true), ['- a\n- b'], 'a tight list is one block');
equal(blockEnds('', true), [], 'empty text has no blocks');
equal(blockEnds('\n\n', true), [], 'blank text has no blocks');
console.log('paragraphs check passed');
