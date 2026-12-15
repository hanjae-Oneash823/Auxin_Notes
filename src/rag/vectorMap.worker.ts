// Projects the chunk vectors to 3D with UMAP, off the main thread.
// ponytail: whole index in one pass; past ~20k chunks this takes minutes — sample, then place the rest by neighbors.
import { UMAP } from 'umap-js';
import { MIN_UMAP_POINTS, circleLayout, fitToRadius, seededRandom, type Vec3 } from './vectorMap';

export interface ProjectRequest {
  vectors: number[][];
  radius: number;
}

export type ProjectReply =
  | { kind: 'progress'; done: number; total: number }
  | { kind: 'done'; positions: Vec3[] }
  | { kind: 'error'; message: string };

const SEED = 42;
const NEIGHBORS = 15;
/** Progress messages per run, at most. */
const PROGRESS_STEPS = 50;

const reply = (message: ProjectReply) => self.postMessage(message);

async function project(vectors: number[][]): Promise<Vec3[]> {
  if (vectors.length < MIN_UMAP_POINTS) return circleLayout(vectors.length);
  const umap = new UMAP({ nComponents: 3, nNeighbors: Math.min(NEIGHBORS, vectors.length - 1), random: seededRandom(SEED) });
  const total = umap.initializeFit(vectors);
  const every = Math.max(1, Math.floor(total / PROGRESS_STEPS));
  for (let epoch = 0; epoch < total; epoch++) {
    umap.step();
    if (epoch % every === 0) {
      reply({ kind: 'progress', done: epoch, total });
      // Lets the progress message go out between batches.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return umap.getEmbedding() as Vec3[];
}

self.onmessage = (event: MessageEvent<ProjectRequest>) => {
  project(event.data.vectors)
    .then((positions) => reply({ kind: 'done', positions: fitToRadius(positions, event.data.radius) }))
    .catch((error: unknown) => reply({ kind: 'error', message: String(error) }));
};
