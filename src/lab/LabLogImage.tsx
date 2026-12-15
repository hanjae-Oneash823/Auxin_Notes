import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { convertFileSrc } from '@tauri-apps/api/core';
import { useVaultStore } from '../vault/vaultStore';
import { resolveLogImage } from './labFormat';
import { LabModal, POP_TRANSITION } from './labMotion';

interface LabLogImageProps {
  /** Project whose day file holds the link; relative links resolve against its log/ folder. */
  project: string;
  href: string;
  alt: string;
  /** The link's own text, shown when the image can't be displayed. */
  source: string;
}

/** Hover preview's longest side, and its gap from the thumbnail / window edge. */
const PREVIEW_MAX_PX = 560;
const PREVIEW_GAP_PX = 10;

/** Places the preview right of the thumbnail, or left when the window is too narrow there; kept on screen vertically. */
function previewPosition(thumb: DOMRect): { left: number; top: number } {
  const fitsRight = thumb.right + PREVIEW_GAP_PX + PREVIEW_MAX_PX < window.innerWidth;
  const left = fitsRight ? thumb.right + PREVIEW_GAP_PX : Math.max(PREVIEW_GAP_PX, thumb.left - PREVIEW_GAP_PX - PREVIEW_MAX_PX);
  const top = Math.min(Math.max(PREVIEW_GAP_PX, thumb.top), window.innerHeight - PREVIEW_MAX_PX - PREVIEW_GAP_PX);
  return { left, top };
}

/** An `![](…)` in a log entry: a small square thumbnail, an enlarged preview on hover, full screen on click. Unresolvable links stay as their text. */
export function LabLogImage({ project, href, alt, source }: LabLogImageProps) {
  const vaultRoot = useVaultStore((state) => state.vaultRoot);
  const [isBroken, setIsBroken] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [hoverAt, setHoverAt] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setIsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const path = resolveLogImage(project, href);
  if (!vaultRoot || !path || isBroken) return <span className="text-fg-faint" title="Image not found">{source}</span>;

  const src = convertFileSrc(`${vaultRoot}/${path}`);
  const open = () => {
    setHoverAt(null);
    setIsOpen(true);
  };
  return (
    <>
      <button
        type="button"
        onClick={open}
        onMouseEnter={(event) => setHoverAt(previewPosition(event.currentTarget.getBoundingClientRect()))}
        onMouseLeave={() => setHoverAt(null)}
        className="my-1 mr-1.5 inline-block cursor-zoom-in align-middle"
        aria-label={alt ? `Open image: ${alt}` : 'Open image'}
      >
        <img src={src} alt={alt} onError={() => setIsBroken(true)} draggable={false} className="block h-16 w-16 border border-border-subtle object-cover transition-colors duration-panel ease-panel hover:border-border-strong" />
      </button>
      {/* Portalled: entries sit in animated (transformed) wrappers that would trap fixed-position layers. */}
      {createPortal(
        <AnimatePresence>
          {hoverAt && !isOpen && (
            <motion.div
              key="preview"
              aria-hidden
              className="pointer-events-none fixed z-50 border border-border bg-bg p-1 shadow-2xl"
              style={hoverAt}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={POP_TRANSITION}
            >
              <img src={src} alt="" className="block object-contain" style={{ maxWidth: PREVIEW_MAX_PX, maxHeight: PREVIEW_MAX_PX }} />
            </motion.div>
          )}
          {isOpen && (
            <LabModal key="image" label={alt || 'Image'} onClose={() => setIsOpen(false)} className="max-h-[96vh] max-w-[96vw] overflow-hidden">
              <button type="button" onClick={() => setIsOpen(false)} className="block cursor-zoom-out" aria-label="Close image">
                <img src={src} alt={alt} className="block max-h-[96vh] max-w-[96vw] object-contain" />
              </button>
            </LabModal>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
