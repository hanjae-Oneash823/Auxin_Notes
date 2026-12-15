import type { CSSProperties } from 'react';
import type { Sprite } from './sprites';

/** Height of one line of badge text (Silkscreen at 8px). */
const LINE_PX = 8;

interface PixelSpriteProps {
  sprite: Sprite;
  /** Loop length for an animated sprite; frames advance evenly. Omit to hold frame 0. */
  ms?: number;
  className?: string;
}

/** Crisp pixel art: every frame side by side in one SVG, clipped to one frame and slid along in steps. */
export function PixelSprite({ sprite, ms, className = '' }: PixelSpriteProps) {
  const { frames, palette } = sprite;
  const width = frames[0][0].length;
  const height = frames[0].length;
  const isAnimated = ms !== undefined && frames.length > 1;
  const stripStyle = isAnimated
    ? ({ '--b-ms': `${ms}ms`, '--b-n': frames.length, '--b-to': `${-width * frames.length}px` } as CSSProperties)
    : undefined;
  return (
    <span className={`b-sprite ${className}`} style={{ width, height }}>
      <svg
        className={isAnimated ? 'b-sprite-strip' : undefined}
        style={stripStyle}
        width={width * frames.length}
        height={height}
        shapeRendering="crispEdges"
        aria-hidden
      >
        {frames.flatMap((rows, frame) =>
          rows.flatMap((row, y) =>
            [...row].map((ch, x) =>
              ch === '.' ? null : <rect key={`${frame}-${x}-${y}`} x={frame * width + x} y={y} width={1} height={1} fill={palette[ch]} />,
            ),
          ),
        )}
      </svg>
    </span>
  );
}

interface RollProps {
  /** Shown one after another, each for an equal share of the loop. */
  values: readonly string[];
  ms: number;
  /** Line height of the text inside, for rolls set in bigger type. */
  linePx?: number;
}

/** A one-line slot that flips through values like an odometer. */
export function Roll({ values, ms, linePx = LINE_PX }: RollProps) {
  const style = { '--b-ms': `${ms}ms`, '--b-n': values.length, '--b-to': `${-values.length * linePx}px` } as CSSProperties;
  return (
    <span className="b-roll" style={{ height: linePx, lineHeight: `${linePx}px` }}>
      <span style={style}>
        {values.map((value) => <span key={value}>{value}</span>)}
      </span>
    </span>
  );
}
