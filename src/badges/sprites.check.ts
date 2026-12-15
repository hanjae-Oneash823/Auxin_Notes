// Runnable check for badge pixel art: `node --experimental-strip-types src/badges/sprites.check.ts`
import { ALL_SPRITES, spriteProblems } from './sprites.ts';

const broken = spriteProblems({ palette: { a: '#000' }, frames: [['aa', 'a'], ['ab', 'aa', 'aa']] });
if (broken.length !== 3) {
  throw new Error(`sprites check failed: a broken sprite should report 3 problems, got ${JSON.stringify(broken)}`);
}

const failures = Object.entries(ALL_SPRITES).flatMap(([name, sprite]) => spriteProblems(sprite).map((problem) => `${name}: ${problem}`));
if (failures.length > 0) {
  throw new Error(`sprites check failed:\n  ${failures.join('\n  ')}`);
}
console.log(`sprites check passed (${Object.keys(ALL_SPRITES).length} sprites)`);
