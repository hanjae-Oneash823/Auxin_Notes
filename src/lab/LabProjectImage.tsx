import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { ImageSquare, Trash } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useVaultStore } from '../vault/vaultStore';
import { projectImagePath } from './labFormat';
import { initialCrop, moveCrop, resizeCrop, type Bounds, type Corner, type CropBox } from './labCrop';
import { LabModal } from './labMotion';
import { useLabStore, type LabProject } from './labStore';
import { ACTION_BUTTON } from './labUi';

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const MIME_BY_EXTENSION: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
const OUTPUT_PX = 512;
const JPEG_QUALITY = 0.9;
const STAGE_MAX = { width: 560, height: 400 };
const KEY_STEP_PX = 4;
const KEY_STEP_FAST_PX = 16;
const HANDLE_OFFSET_PX = -7;
const CORNERS: Corner[] = [{ sx: -1, sy: -1 }, { sx: 1, sy: -1 }, { sx: -1, sy: 1 }, { sx: 1, sy: 1 }];

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

interface ProjectThumbProps {
  project: LabProject;
  /** Edge length in px; omitted, the thumb fills its container's width as a square. */
  size?: number;
}

const FILL_INITIAL_FONT = '2.75rem';

/** The project's square image, or its initial on a lab-tinted tile. For the overview and the projects page. */
export function ProjectThumb({ project, size }: ProjectThumbProps) {
  const vaultRoot = useVaultStore((state) => state.vaultRoot);
  const [isBroken, setIsBroken] = useState(false);
  const { image, name } = project.info;
  useEffect(() => setIsBroken(false), [image]);

  const style = size ? { width: size, height: size } : undefined;
  const fillClass = size ? '' : 'aspect-square w-full';
  if (image && vaultRoot && !isBroken) {
    return (
      <img
        src={convertFileSrc(`${vaultRoot}/${projectImagePath(project.slug, image)}`)}
        alt=""
        onError={() => setIsBroken(true)}
        draggable={false}
        className={`block shrink-0 rounded-tab border border-border-subtle object-cover ${fillClass}`}
        style={style}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`flex shrink-0 select-none items-center justify-center rounded-tab border border-border-subtle font-semibold uppercase ${fillClass}`}
      style={{ ...style, fontSize: size ? size * 0.42 : FILL_INITIAL_FONT, color: 'var(--accent-lab)', background: 'color-mix(in srgb, var(--accent-lab) 12%, transparent)' }}
    >
      {name.trim().charAt(0) || '?'}
    </span>
  );
}

/** Overview header thumbnail: click to pick an image in Finder and crop it; hover shows remove. */
export function ProjectImageControl({ project, size }: Required<ProjectThumbProps>) {
  const setProjectImage = useLabStore((state) => state.setProjectImage);
  const [source, setSource] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const hasImage = Boolean(project.info.image);

  async function pick() {
    setPickError(null);
    try {
      const selected = await open({ multiple: false, filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS }] });
      if (!selected || Array.isArray(selected)) return;
      const mime = MIME_BY_EXTENSION[selected.split('.').pop()?.toLowerCase() ?? ''];
      if (!mime) throw new Error('Pick a PNG, JPEG, GIF or WebP image.');
      const base64 = await invoke<string>('read_file_base64', { path: selected });
      setSource(`data:${mime};base64,${base64}`);
    } catch (error) {
      setPickError(messageOf(error));
    }
  }

  return (
    <div className="group relative shrink-0" style={{ width: size, height: size }}>
      <button
        type="button"
        onClick={() => void pick()}
        className="relative block rounded-tab outline-none focus-visible:ring-2 focus-visible:ring-accent-lab"
        aria-label={hasImage ? 'Change project image' : 'Add project image'}
        title={hasImage ? 'Change image' : 'Add image'}
      >
        <ProjectThumb project={project} size={size} />
        <span className="absolute inset-0 flex items-center justify-center rounded-tab bg-black/45 text-white opacity-0 transition-opacity duration-panel ease-panel group-hover:opacity-100">
          <ImageSquare size={Math.round(size * 0.36)} />
        </span>
      </button>
      {hasImage && (
        <button
          type="button"
          onClick={() => void setProjectImage(project.slug, null)}
          aria-label="Remove project image"
          title="Remove image"
          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-bg-chrome text-fg-muted opacity-0 shadow transition-opacity duration-panel ease-panel hover:text-accent-link-broken focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Trash size={ICON_SIZE.xs} />
        </button>
      )}
      {pickError && <span role="alert" className="absolute left-0 top-full z-10 mt-1 w-56 text-accent-link-broken">{pickError}</span>}
      {/* Portalled: the lab content sits in animated (transformed) wrappers that would trap a fixed-position modal. */}
      {createPortal(
        <AnimatePresence>
          {source && (
            <ImageCropper
              key="cropper"
              source={source}
              onCancel={() => setSource(null)}
              onSave={async (jpegBase64) => {
                if (await setProjectImage(project.slug, jpegBase64)) setSource(null);
              }}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

interface ImageCropperProps {
  /** data: URL of the picked image. */
  source: string;
  onCancel: () => void;
  onSave: (jpegBase64: string) => Promise<void>;
}

type Drag = { mode: 'move'; startX: number; startY: number; startBox: CropBox } | { mode: 'resize'; corner: Corner };

/** Draws the cropped square at OUTPUT_PX and returns it as base64 JPEG (no data: prefix). */
function renderCrop(image: HTMLImageElement, box: CropBox, displayWidth: number): string {
  const scale = image.naturalWidth / displayWidth;
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_PX;
  canvas.height = OUTPUT_PX;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare the image.');
  // JPEG has no alpha; give transparent images a white backing instead of black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, OUTPUT_PX, OUTPUT_PX);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, box.x * scale, box.y * scale, box.size * scale, box.size * scale, 0, 0, OUTPUT_PX, OUTPUT_PX);
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

/** Square crop over the picked image: drag inside to move, drag a corner to resize. */
function ImageCropper({ source, onCancel, onSave }: ImageCropperProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [box, setBox] = useState<CropBox | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onImageLoad() {
    const image = imageRef.current;
    if (!image) return;
    const scale = Math.min(STAGE_MAX.width / image.naturalWidth, STAGE_MAX.height / image.naturalHeight);
    const next = { width: image.naturalWidth * scale, height: image.naturalHeight * scale };
    setBounds(next);
    setBox(initialCrop(next));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!box) return;
    const target = event.target as HTMLElement;
    const cornerIndex = target.dataset.corner;
    if (cornerIndex !== undefined) dragRef.current = { mode: 'resize', corner: CORNERS[Number(cornerIndex)] };
    else if (target.dataset.crop !== undefined) dragRef.current = { mode: 'move', startX: event.clientX, startY: event.clientY, startBox: box };
    else return;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || !bounds || !box) return;
    if (drag.mode === 'move') {
      setBox(moveCrop(drag.startBox, event.clientX - drag.startX, event.clientY - drag.startY, bounds));
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setBox(resizeCrop(box, drag.corner, event.clientX - rect.left, event.clientY - rect.top, bounds));
  }

  function onCropKey(event: ReactKeyboardEvent) {
    if (!box || !bounds) return;
    const step = event.shiftKey ? KEY_STEP_FAST_PX : KEY_STEP_PX;
    const delta = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[event.key];
    if (!delta) return;
    event.preventDefault();
    setBox(moveCrop(box, delta[0], delta[1], bounds));
  }

  async function save() {
    const image = imageRef.current;
    if (!image || !bounds || !box || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      await onSave(renderCrop(image, box, bounds.width));
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setIsSaving(false);
    }
  }

  // Re-bound every render so Enter saves the current box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
      // A focused button handles its own Enter.
      if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) void save();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const stopDrag = () => {
    dragRef.current = null;
  };

  return (
    <LabModal label="Crop project image" onClose={onCancel} className="flex w-[600px] max-w-[94vw] flex-col">
      <header className="border-b border-border-subtle px-4 py-2.5 font-semibold text-fg-prominent">Crop project image</header>
      <div className="flex items-center justify-center bg-black/30 p-5" style={{ minHeight: STAGE_MAX.height + 40 }}>
        <div
          ref={stageRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
          className="relative touch-none select-none overflow-hidden"
          style={bounds ?? undefined}
        >
          <img ref={imageRef} src={source} alt="" onLoad={onImageLoad} draggable={false} className="block h-full w-full" />
          {box && (
            <div
              data-crop=""
              tabIndex={0}
              onKeyDown={onCropKey}
              aria-label="Crop area. Drag or use arrow keys to move; drag a corner to resize."
              className="absolute cursor-move border border-white outline-none focus-visible:border-accent-lab"
              // The huge shadow dims everything outside the square.
              style={{ left: box.x, top: box.y, width: box.size, height: box.size, boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)' }}
            >
              {/* Rule-of-thirds guides */}
              <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/40" />
              <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/40" />
              <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/40" />
              <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/40" />
              {CORNERS.map((corner, index) => (
                <span
                  key={index}
                  data-corner={index}
                  className="absolute h-3.5 w-3.5 rounded-sm border-2 border-white bg-accent-lab"
                  style={{
                    left: corner.sx === -1 ? HANDLE_OFFSET_PX : undefined,
                    right: corner.sx === 1 ? HANDLE_OFFSET_PX : undefined,
                    top: corner.sy === -1 ? HANDLE_OFFSET_PX : undefined,
                    bottom: corner.sy === 1 ? HANDLE_OFFSET_PX : undefined,
                    cursor: corner.sx === corner.sy ? 'nwse-resize' : 'nesw-resize',
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <footer className="flex items-center gap-2 border-t border-border-subtle px-4 py-2.5">
        <span className={`min-w-0 flex-1 truncate ${error ? 'text-accent-link-broken' : 'text-fg-faint'}`} title={error ?? undefined}>
          {error ?? 'Drag to move · drag a corner to resize · Enter to save'}
        </span>
        <button type="button" onClick={onCancel} className={ACTION_BUTTON}>Cancel</button>
        <button type="button" onClick={() => void save()} disabled={!box || isSaving} className={`${ACTION_BUTTON} border-border-strong text-fg-prominent disabled:opacity-40`}>
          {isSaving ? 'Saving…' : 'Save'}
        </button>
      </footer>
    </LabModal>
  );
}
