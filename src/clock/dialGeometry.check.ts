// Runnable check for the dial math: `node --experimental-strip-types src/clock/dialGeometry.check.ts`
import { angleFor, pointAt, wedgePath } from './dialGeometry.ts';

function ok(condition: boolean, message: string): void {
  if (!condition) throw new Error(`dialGeometry check failed: ${message}`);
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const HOUR_MS = 3_600_000;
const center = { x: 100, y: 100 };

ok(near(angleFor(0, 0), 0), 'midnight is at the top');
ok(near(angleFor(6 * HOUR_MS, 0), Math.PI / 2), '06:00 is a quarter turn');
ok(near(angleFor(18 * HOUR_MS, 0), (3 * Math.PI) / 2), '18:00 is three quarters');

const top = pointAt(center, 50, 0);
ok(near(top.x, 100) && near(top.y, 50), 'angle 0 points up');
const right = pointAt(center, 50, Math.PI / 2);
ok(near(right.x, 150) && near(right.y, 100), 'a quarter turn points right (clockwise)');

ok(wedgePath(center, 40, 50, 0, 1).includes(' 0 0 1 '), 'a short wedge uses the small arc');
ok(wedgePath(center, 40, 50, 0, 4).includes(' 0 1 1 '), 'a wedge past half a turn uses the large arc');
const full = wedgePath(center, 40, 50, 0, Math.PI * 2);
ok(!full.includes('NaN') && full.includes(' 0 1 1 '), 'a full-day wedge still draws (stops just short of closing)');

console.log('dialGeometry: ok');
