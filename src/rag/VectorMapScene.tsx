import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Html, Line } from '@react-three/drei';
import { BufferGeometry, Float32BufferAttribute, Color, type Mesh } from 'three';
import type { SearchHit } from './ragContext';
import { queryPosition, type MapPoint, type Vec3 } from './vectorMap';

// Literal hex mirrors of tokens.css accents: WebGL can't read CSS variables (as in GraphPanel).
export const KIND_COLORS: Record<string, string> = { note: '#4dc8f2', pdf: '#f0913a', canvas: '#b18cf2', doc: '#abe565' };
const FALLBACK_COLOR = '#9a9a9a';
const QUERY_COLOR = '#e9bc61';
const HIT_COLOR = '#ffffff';
const LINK_COLOR = '#8a8a8a';
/** World radius the projection is scaled to (vectorMap.worker.ts). */
export const MAP_RADIUS = 100;
/** On-screen sizes in px, held constant across zoom. */
const POINT_PX = 4;
const HIT_PX = 6;
const STAR_PX = 9;
/** Hover pick radius around a point, px. */
const PICK_PX = 6;
const FIT_MARGIN = 1.25;
const PULSE_AMOUNT = 0.6;
const PULSE_SPEED = 3;
/** Phase step between ranks, so the best hit pulses first and the rest follow. */
const PULSE_RANK_DELAY = 0.45;

export type PlacedPoint = MapPoint & { position: Vec3 };

/** Zooms the orthographic camera so the whole map fits the canvas. */
function FitZoom() {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    camera.zoom = Math.min(size.width, size.height) / (2 * MAP_RADIUS * FIT_MARGIN);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

/** Point-picking radius in world units follows the zoom, so hover feels the same at any zoom. */
function PickRadius() {
  useFrame((state) => {
    state.raycaster.params.Points = { threshold: PICK_PX / state.camera.zoom };
  });
  return null;
}

function pointsGeometry(points: PlacedPoint[]): BufferGeometry {
  const color = new Color();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points.flatMap((point) => point.position), 3));
  geometry.setAttribute(
    'color',
    new Float32BufferAttribute(points.flatMap((point) => color.set(KIND_COLORS[point.sourceKind] ?? FALLBACK_COLOR).toArray()), 3),
  );
  return geometry;
}

/** Chunks of one file, in order, joined by faint segments. Points arrive sorted by file then order. */
function fileLinksGeometry(points: PlacedPoint[]): BufferGeometry {
  const segments: number[] = [];
  for (let index = 1; index < points.length; index++) {
    if (points[index].sourcePath === points[index - 1].sourcePath) segments.push(...points[index - 1].position, ...points[index].position);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(segments, 3));
  return geometry;
}

interface PlacedHit {
  hit: SearchHit;
  rank: number;
  position: Vec3;
}

/** The query star, beams to its hits, and the hits pulsing in rank order.
 *  A hit found only by keyword is a ring, not a dot: "found by word" vs "found by meaning". */
function QueryLayer({ hits, positionById }: { hits: SearchHit[]; positionById: Map<number, Vec3> }) {
  const star = useMemo(() => queryPosition(hits, positionById), [hits, positionById]);
  const placed = useMemo(
    () =>
      hits.flatMap((hit, rank): PlacedHit[] => {
        const position = positionById.get(hit.id);
        return position ? [{ hit, rank, position }] : [];
      }),
    [hits, positionById],
  );
  const markerRefs = useRef<(Mesh | null)[]>([]);
  const starRef = useRef<Mesh>(null);

  useFrame((state) => {
    const pixel = 1 / state.camera.zoom;
    const time = state.clock.elapsedTime;
    placed.forEach(({ rank }, index) => {
      const pulse = 1 + PULSE_AMOUNT * Math.max(0, Math.sin(time * PULSE_SPEED - rank * PULSE_RANK_DELAY));
      markerRefs.current[index]?.scale.setScalar(HIT_PX * pixel * pulse);
    });
    if (starRef.current) {
      starRef.current.scale.setScalar(STAR_PX * pixel);
      starRef.current.rotation.y = time;
    }
    state.invalidate();
  });

  if (!star) return null;
  return (
    <>
      {placed.map(({ hit, position }) => (
        <Line
          key={`beam-${hit.id}`}
          points={[star, position]}
          color={QUERY_COLOR}
          transparent
          opacity={0.55}
          lineWidth={1}
          dashed={hit.vectorRank === null}
          dashSize={3}
          gapSize={2}
        />
      ))}
      {placed.map(({ hit, position }, index) => (
        <Billboard key={`hit-${hit.id}`} position={position}>
          <mesh ref={(mesh) => void (markerRefs.current[index] = mesh)}>
            {hit.vectorRank === null ? <ringGeometry args={[0.7, 1, 24]} /> : <circleGeometry args={[1, 24]} />}
            <meshBasicMaterial color={HIT_COLOR} />
          </mesh>
        </Billboard>
      ))}
      <mesh ref={starRef} position={star}>
        <octahedronGeometry args={[1]} />
        <meshBasicMaterial color={QUERY_COLOR} />
      </mesh>
    </>
  );
}

interface VectorMapSceneProps {
  points: PlacedPoint[];
  hits: SearchHit[] | null;
  onSelect: (point: PlacedPoint) => void;
}

export function VectorMapScene({ points, hits, onSelect }: VectorMapSceneProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const geometry = useMemo(() => pointsGeometry(points), [points]);
  const links = useMemo(() => fileLinksGeometry(points), [points]);
  const positionById = useMemo(() => new Map(points.map((point) => [point.id, point.position])), [points]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => links.dispose(), [links]);
  const hovered = hoveredIndex === null ? null : points[hoveredIndex];

  return (
    <>
      <FitZoom />
      <PickRadius />
      <lineSegments geometry={links}>
        <lineBasicMaterial color={LINK_COLOR} transparent opacity={0.18} />
      </lineSegments>
      <points
        geometry={geometry}
        onPointerMove={(event) => {
          event.stopPropagation();
          setHoveredIndex(event.index ?? null);
        }}
        onPointerOut={() => setHoveredIndex(null)}
        onClick={(event) => {
          event.stopPropagation();
          if (event.index !== undefined) onSelect(points[event.index]);
        }}
      >
        <pointsMaterial size={POINT_PX} sizeAttenuation={false} vertexColors />
      </points>
      {hits && <QueryLayer hits={hits} positionById={positionById} />}
      {hovered && (
        <Html position={hovered.position} style={{ pointerEvents: 'none' }}>
          <div className="w-64 -translate-x-1/2 translate-y-3 border border-border bg-bg px-2 py-1" style={{ fontSize: 'var(--font-size-xs)' }}>
            <div className="truncate text-fg-prominent">
              {hovered.sourcePath}
              {hovered.locator && <span className="text-fg-faint"> › {hovered.locator}</span>}
            </div>
            <div className="line-clamp-4 text-fg-muted">{hovered.preview}</div>
          </div>
        </Html>
      )}
    </>
  );
}
