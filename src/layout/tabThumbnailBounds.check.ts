import { tabThumbnailBounds } from './tabThumbnailBounds.ts';

function checkBounds(condition: boolean): void {
  if (!condition) throw new Error('Tab thumbnail was positioned outside its available space');
}

const beside = tabThumbnailBounds({ top: 95 }, { left: 0, right: 280 }, 1024, 768);
checkBounds(beside.left === 288 && beside.top === 95);
const bottom = tabThumbnailBounds({ top: 740 }, { left: 0, right: 280 }, 1024, 768);
checkBounds(bottom.top + bottom.height === 760);
const flipped = tabThumbnailBounds({ top: 95 }, { left: 600, right: 900 }, 1000, 768);
checkBounds(flipped.left + flipped.width === 592);
const tight = tabThumbnailBounds({ top: 95 }, { left: 0, right: 280 }, 520, 768);
checkBounds(tight.left + tight.width === 512);
const narrow = tabThumbnailBounds({ top: 15 }, { left: 0, right: 180 }, 230, 145);
checkBounds(narrow.left === 8 && narrow.left + narrow.width === 222);
checkBounds(narrow.top === 8 && narrow.top + narrow.height === 137);
