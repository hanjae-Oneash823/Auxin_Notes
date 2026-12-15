// Runnable check for the thumbnail crop math: `node --experimental-strip-types src/lab/labCrop.check.ts`
import { MIN_CROP_PX, initialCrop, moveCrop, resizeCrop } from './labCrop.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`labCrop check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const wide = { width: 400, height: 200 };
equal(initialCrop(wide), { x: 100, y: 0, size: 200 }, 'largest centred square');
equal(moveCrop({ x: 100, y: 0, size: 200 }, 500, -50, wide), { x: 200, y: 0, size: 200 }, 'move clamps to edges');
equal(resizeCrop({ x: 100, y: 0, size: 200 }, { sx: 1, sy: 1 }, 150, 50, wide), { x: 100, y: 0, size: 50 }, 'shrink from bottom-right');
equal(resizeCrop({ x: 100, y: 0, size: 100 }, { sx: 1, sy: 1 }, 999, 999, wide), { x: 100, y: 0, size: 200 }, 'grow stops at image edge');
equal(resizeCrop({ x: 100, y: 0, size: 100 }, { sx: -1, sy: 1 }, 50, 150, wide), { x: 50, y: 0, size: 150 }, 'top-left anchor moves x');
equal(resizeCrop({ x: 100, y: 0, size: 100 }, { sx: 1, sy: 1 }, 0, 0, wide).size, MIN_CROP_PX, 'never below minimum');

console.log('labCrop checks passed');
