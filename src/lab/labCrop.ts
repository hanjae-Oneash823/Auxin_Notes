/** Square crop box in displayed-image pixels. */
export interface CropBox {
  x: number;
  y: number;
  size: number;
}

export interface Bounds {
  width: number;
  height: number;
}

/** -1/1 per axis: which corner is being dragged. */
export interface Corner {
  sx: -1 | 1;
  sy: -1 | 1;
}

export const MIN_CROP_PX = 32;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Largest square, centred. */
export const initialCrop = ({ width, height }: Bounds): CropBox => {
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
};

/** Shifts the box, kept inside the image. */
export const moveCrop = (box: CropBox, dx: number, dy: number, bounds: Bounds): CropBox => ({
  ...box,
  x: clamp(box.x + dx, 0, bounds.width - box.size),
  y: clamp(box.y + dy, 0, bounds.height - box.size),
});

/** Resizes from `corner` towards pointer (px, py); the opposite corner stays put and the box stays square and inside the image. */
export function resizeCrop(box: CropBox, corner: Corner, px: number, py: number, bounds: Bounds): CropBox {
  const anchorX = corner.sx === 1 ? box.x : box.x + box.size;
  const anchorY = corner.sy === 1 ? box.y : box.y + box.size;
  const roomX = corner.sx === 1 ? bounds.width - anchorX : anchorX;
  const roomY = corner.sy === 1 ? bounds.height - anchorY : anchorY;
  const wanted = Math.max((px - anchorX) * corner.sx, (py - anchorY) * corner.sy);
  const size = clamp(wanted, Math.min(MIN_CROP_PX, roomX, roomY), Math.min(roomX, roomY));
  return { x: corner.sx === 1 ? anchorX : anchorX - size, y: corner.sy === 1 ? anchorY : anchorY - size, size };
}
