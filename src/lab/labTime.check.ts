// Runnable check for lab time helpers: `node --experimental-strip-types src/lab/labTime.check.ts`
import { timeAgo, weeklyCounts } from './labTime.ts';
const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
eq(weeklyCounts([{ date: '2026-11-05' }, { date: '2026-10-30' }, { date: '2026-10-29' }, { date: '2026-01-01' }], '2026-11-05', 3), [0, 1, 2], 'weekly');
eq(timeAgo({ date: '2026-11-04', time: '09:00' }, '2026-11-05'), 'yesterday', 'yesterday');
eq(timeAgo({ date: '2026-10-01', time: '09:00' }, '2026-11-05'), '5 wk ago', 'weeks');
console.log('labTime checks passed');
