import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import myceliumLogo from '../assets/mycelium-logo.png';

/** One full turn of the logo. */
const BRAND_SPIN_MS = 650;
const BRAND_SPIN_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

interface BrandGlyphProps {
  /** Resting color; the theme's muted grey when unset. */
  color?: string;
  /** Color while a `group` ancestor is hovered; the full foreground when unset. */
  hoverColor?: string;
  /** The logo spins once whenever this changes. */
  spinKey: string | number;
  /** Size (and spacing) classes. */
  className: string;
}

/** The Mycelium mark, tinted via CSS mask so it follows the theme rather than
 *  shipping a pre-colored PNG. Spins once whenever `spinKey` changes; the color
 *  fades over the same duration and easing so the two land together
 *  (reduced motion: just the fade). */
export function BrandGlyph({ color, hoverColor, spinKey, className }: BrandGlyphProps) {
  const glyphRef = useRef<HTMLSpanElement>(null);
  const previousKey = useRef(spinKey);
  const spinRef = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const glyph = glyphRef.current;
    if (!glyph || previousKey.current === spinKey) return;
    previousKey.current = spinKey;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Only the previous spin — the color's CSS transition is an Animation too.
    spinRef.current?.cancel();
    spinRef.current = glyph.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
      duration: BRAND_SPIN_MS,
      easing: BRAND_SPIN_EASING,
    });
  }, [spinKey]);

  const style = {
    '--glyph-color': color ?? 'var(--fg-muted)',
    '--glyph-hover': hoverColor ?? 'var(--fg-full)',
    transition: `background-color ${BRAND_SPIN_MS}ms ${BRAND_SPIN_EASING}`,
    maskImage: `url(${myceliumLogo})`,
    WebkitMaskImage: `url(${myceliumLogo})`,
    maskSize: 'contain',
    WebkitMaskSize: 'contain',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
    maskPosition: 'center',
    WebkitMaskPosition: 'center',
  } as CSSProperties;

  return (
    <span
      ref={glyphRef}
      aria-hidden="true"
      className={`shrink-0 bg-[var(--glyph-color)] group-hover:bg-[var(--glyph-hover)] ${className}`}
      style={style}
    />
  );
}
