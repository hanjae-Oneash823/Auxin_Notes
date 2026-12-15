// Pure helpers for the vector map (VectorMapPanel.tsx): reading the vector
// buffer from `rag_map_vectors`, scaling the UMAP output, and placing a query.
import type { SearchHit } from './ragContext.ts';

export type Vec3 = [number, number, number];

/** Mirrors the Rust `MapPoint` (rag_map.rs). */
export interface MapPoint {
  id: number;
  sourcePath: string;
  sourceKind: string;
  locator: string;
  preview: string;
  position: Vec3 | null;
}

export interface PackedVectors {
  ids: number[];
  vectors: number[][];
}

/** `[n: u32][dims: u32][ids: n × i64][vectors: n × dims × f32]`, little-endian (rag_map.rs `pack_vectors`). */
export function unpackVectors(buffer: ArrayBuffer): PackedVectors {
  const view = new DataView(buffer);
  const count = view.getUint32(0, true);
  const dims = view.getUint32(4, true);
  const ids = Array.from({ length: count }, (_, index) => Number(view.getBigInt64(8 + index * 8, true)));
  const valuesStart = 8 + count * 8;
  const vectors = Array.from({ length: count }, (_, index) =>
    Array.from({ length: dims }, (_, dim) => view.getFloat32(valuesStart + (index * dims + dim) * 4, true)),
  );
  return { ids, vectors };
}

/** Centers the points on the origin and scales the farthest one to `radius`. */
export function fitToRadius(positions: Vec3[], radius: number): Vec3[] {
  if (positions.length === 0) return [];
  const center = [0, 1, 2].map((axis) => positions.reduce((sum, point) => sum + point[axis], 0) / positions.length);
  const centered = positions.map((point): Vec3 => [point[0] - center[0], point[1] - center[1], point[2] - center[2]]);
  const extent = Math.max(...centered.map((point) => Math.hypot(...point)));
  const scale = extent > 0 ? radius / extent : 1;
  return centered.map((point): Vec3 => [point[0] * scale, point[1] * scale, point[2] * scale]);
}

/** Below this many points UMAP has no neighborhoods to learn from: lay them on a circle. */
export const MIN_UMAP_POINTS = 6;

export function circleLayout(count: number): Vec3[] {
  return Array.from({ length: count }, (_, index): Vec3 => {
    const angle = (index / Math.max(count, 1)) * Math.PI * 2;
    return [Math.cos(angle), 0, Math.sin(angle)];
  });
}

/** Where a query sits: the score-weighted average of its hits' positions
 *  (avoids a UMAP transform). Null when none of its hits is on the map yet. */
export function queryPosition(hits: SearchHit[], positionById: Map<number, Vec3>): Vec3 | null {
  let total = 0;
  const sum: Vec3 = [0, 0, 0];
  for (const hit of hits) {
    const position = positionById.get(hit.id);
    if (!position) continue;
    total += hit.score;
    for (const axis of [0, 1, 2]) sum[axis] += position[axis] * hit.score;
  }
  return total > 0 ? [sum[0] / total, sum[1] / total, sum[2] / total] : null;
}

/** Deterministic random numbers, so recomputing an unchanged index gives the same map. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
