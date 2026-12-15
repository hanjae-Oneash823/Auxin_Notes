// Runnable check: `node --experimental-strip-types src/rag/vectorMap.check.ts`
import { circleLayout, fitToRadius, queryPosition, seededRandom, unpackVectors, type Vec3 } from './vectorMap.ts';
import type { SearchHit } from './ragContext.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`vectorMap check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

// The same layout rag_map.rs `pack_vectors` writes (its Rust test pins the bytes).
const buffer = new ArrayBuffer(8 + 2 * 8 + 4 * 4);
const view = new DataView(buffer);
view.setUint32(0, 2, true);
view.setUint32(4, 2, true);
view.setBigInt64(8, 7n, true);
view.setBigInt64(16, 9n, true);
[1, 0.5, -1, 0].forEach((value, index) => view.setFloat32(24 + index * 4, value, true));
equal(unpackVectors(buffer), { ids: [7, 9], vectors: [[1, 0.5], [-1, 0]] }, 'buffer unpacks to ids and vectors');
equal(unpackVectors(new ArrayBuffer(8)), { ids: [], vectors: [] }, 'empty index');

const fitted = fitToRadius([[10, 10, 10], [12, 10, 10], [10, 14, 10]], 100);
const farthest = Math.max(...fitted.map((point) => Math.hypot(...point)));
equal(Math.round(farthest), 100, 'farthest point lands on the radius');
equal(fitted.reduce((sum, point) => sum + point[0], 0) < 1e-9, true, 'centered on the origin');
equal(fitToRadius([[3, 3, 3]], 100), [[0, 0, 0]], 'one point sits at the origin');
equal(circleLayout(4).length, 4, 'circle layout has one point each');

const hit = (id: number, score: number): SearchHit => ({
  id, sourcePath: 'a.md', sourceKind: 'note', locator: '', text: '', score, similarity: null, vectorRank: 1, keywordRank: null,
});
const positions = new Map<number, Vec3>([[1, [0, 0, 0]], [2, [10, 0, 0]]]);
equal(queryPosition([hit(1, 1), hit(2, 3)], positions), [7.5, 0, 0], 'weighted toward the stronger hit');
equal(queryPosition([hit(1, 1), hit(5, 9)], positions), [0, 0, 0], 'hits not on the map are ignored');
equal(queryPosition([hit(5, 1)], positions), null, 'no placed hits: no position');

const a = seededRandom(42);
const b = seededRandom(42);
equal([a(), a(), a()], [b(), b(), b()], 'same seed, same sequence');

console.log('vectorMap check passed');
