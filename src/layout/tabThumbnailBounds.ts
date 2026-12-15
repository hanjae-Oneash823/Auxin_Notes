const WIDTH = 264;
const HEIGHT = 180;
const GAP = 8;

export function tabThumbnailBounds(
  anchor: Pick<DOMRect, 'top'>,
  sidebar: Pick<DOMRect, 'left' | 'right'>,
  viewportWidth: number,
  viewportHeight: number,
) {
  const width = Math.max(0, Math.min(WIDTH, viewportWidth - 2 * GAP));
  const height = Math.max(0, Math.min(HEIGHT, viewportHeight - 2 * GAP));
  const right = sidebar.right + GAP;
  const left = sidebar.left - width - GAP;
  return {
    width,
    height,
    left: right + width > viewportWidth - GAP && left >= GAP ? left : Math.max(GAP, Math.min(right, viewportWidth - width - GAP)),
    top: Math.max(GAP, Math.min(anchor.top, viewportHeight - height - GAP)),
  };
}
