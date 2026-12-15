// Run: npx tsx src/pdf/pdfGeometry.check.ts — asserts the viewer's link / dest / tile math.
import { cappedPixelScale, destFraction, parseSpot, photoBoxes, rectToPercent, visibleRect, type ViewportLike } from './pdfGeometry';

function eq(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

// A 600×800 unrotated page at scale 1: PDF y is up, viewport y is down.
const viewport: ViewportLike = {
  width: 600,
  height: 800,
  convertToViewportPoint: (x, y) => [x, 800 - y],
};

// Link rects → % of the page, from the top-left.
eq(rectToPercent([60, 720, 300, 760], viewport), { left: 10, top: 5, width: 40, height: 5 });
eq(rectToPercent([300, 760, 60, 720], viewport), { left: 10, top: 5, width: 40, height: 5 }); // unordered corners

// Destinations: XYZ top, FitH top, FitR top; Fit / missing top → null (page top); clamped to the page.
const ref = { num: 4, gen: 0 };
eq(destFraction([ref, { name: 'XYZ' }, 72, 600, null], viewport), 0.25);
eq(destFraction([ref, { name: 'FitH' }, 200], viewport), 0.75);
eq(destFraction([ref, { name: 'FitBH' }, 800], viewport), 0);
eq(destFraction([ref, { name: 'FitR' }, 0, 100, 300, 400], viewport), 0.5);
eq(destFraction([ref, { name: 'XYZ' }, null, null, null], viewport), null);
eq(destFraction([ref, { name: 'Fit' }], viewport), null);
eq(destFraction([ref, { name: 'XYZ' }, 0, 1200, 0], viewport), 0);
eq(destFraction([ref], viewport), null);

// Dark mode: keep figures, drop full-page scans, clip to the page.
const page = { width: 600, height: 800 };
eq(photoBoxes([{ left: 50, top: 50, width: 200, height: 100 }], page, 0.8), [{ left: 50, top: 50, width: 200, height: 100 }]);
eq(photoBoxes([{ left: 0, top: 0, width: 600, height: 800 }], page, 0.8), []);
eq(photoBoxes([{ left: -50, top: 700, width: 150, height: 200 }], page, 0.8), [{ left: 0, top: 700, width: 100, height: 100 }]);
eq(photoBoxes([{ left: 700, top: 0, width: 10, height: 10 }], page, 0.8), []);

// High zoom: the bitmap is capped, the visible tile is the slot ∩ viewport.
eq(cappedPixelScale(page, 2, 16_000_000), 2);
eq(cappedPixelScale(page, 20, 480_000 * 4), 2);
eq(visibleRect({ left: -100, top: 50, right: 900, bottom: 2000 }, { left: 0, top: 0, right: 500, bottom: 700 }), {
  left: 100,
  top: 0,
  width: 500,
  height: 650,
});
eq(visibleRect({ left: 0, top: 800, right: 500, bottom: 900 }, { left: 0, top: 0, right: 500, bottom: 700 }), null);

// Stored reading positions: only well-formed ones survive.
eq(parseSpot('{"page":3,"fraction":0.25}'), { page: 3, fraction: 0.25 });
eq(parseSpot('{"page":0,"fraction":0}'), null);
eq(parseSpot('{"page":2.5,"fraction":0}'), null);
eq(parseSpot('{"page":2}'), null);
eq(parseSpot('not json'), null);
eq(parseSpot(null), null);
console.log('pdf geometry checks ok');
