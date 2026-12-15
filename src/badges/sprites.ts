/** Pixel art for the 88×31 buttons. Each frame is rows of characters; `.` is
 *  transparent and every other character is looked up in the palette. All
 *  frames of a sprite share one size, laid side by side when animated. */
export interface Sprite {
  frames: readonly (readonly string[])[];
  palette: Readonly<Record<string, string>>;
}

/** Everything wrong with a sprite's shape or colors; empty when it's drawable. */
export function spriteProblems(sprite: Sprite): string[] {
  const { frames, palette } = sprite;
  if (frames.length === 0 || frames[0].length === 0) return ['no pixels'];
  const width = frames[0][0].length;
  const height = frames[0].length;
  return frames.flatMap((rows, frame) => [
    ...(rows.length === height ? [] : [`frame ${frame} is ${rows.length} rows tall, expected ${height}`]),
    ...rows.flatMap((row, y) => [
      ...(row.length === width ? [] : [`frame ${frame} row ${y} is ${row.length} wide, expected ${width}`]),
      ...[...new Set(row.split('').filter((ch) => ch !== '.'))]
        .filter((ch) => !(ch in palette))
        .map((ch) => `frame ${frame} row ${y} uses '${ch}', which has no color`),
    ]),
  ]);
}

/** Thinking spinner: dot → plus → star → cross. */
export const SPINNER: Sprite = {
  palette: { '#': '#d97757' },
  frames: [
    ['.......', '.......', '..#.#..', '...#...', '..#.#..', '.......', '.......'],
    ['...#...', '...#...', '...#...', '#######', '...#...', '...#...', '...#...'],
    ['#..#..#', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '#..#..#'],
    ['#.....#', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.', '#.....#'],
  ],
};

/** "One weird trick" ad photo subject. Facing right. */
export const SNAIL: Sprite = {
  palette: { s: '#5a3214', l: '#e0a860', m: '#aa6e32', b: '#b4a587', e: '#141414' },
  frames: [[
    '......................',
    '.....ssmmmss....e.....',
    '....smmlllmms...b..e..',
    '...smllllllmms..b..b..',
    '...sllmmmmllms..b..b..',
    '..smllmmlmmlmms.b..b..',
    '..slmllmlmmlmms.bbb...',
    '..slmllmmmmlmmsbbbbb..',
    '...smmllllllms.bbbeb..',
    '...slmmllllmms.bbbbb..',
    '....slmmmmmms..bbbbb..',
    '.bbbbsslllssbbbbbbbbb.',
    '.bbbbbbbbbbbbbbbbbbbb.',
    '..bbbbbbbbbbbbbbbbbb..',
  ]],
};

/** "Doctors hate this" ad fruit. */
export const TANGERINE: Sprite = {
  palette: { o: '#ff8a1f', d: '#d65a00', h: '#ffd696', k: '#5a3c14', g: '#3f9b2f' },
  frames: [[
    '.........ggg...',
    '.......kggg....',
    '......okg......',
    '....ooooooo....',
    '...ooooooooo...',
    '..oohhooooood..',
    '..oohhooooooo..',
    '.ooooooooooood.',
    '.ooooooooooodd.',
    '.ooooooooooddd.',
    '.ooooooooooddd.',
    '..ooooooooddd..',
    '..ooooooddddd..',
    '...doooddddd...',
    '.....ddddd.....',
  ]],
};

/** A purple crystal. Any resemblance to other note apps' logos is legally distinct. */
export const GEM: Sprite = {
  palette: { m: '#8c50dc', h: '#c8a0ff', d: '#50288c', l: '#e6d2ff' },
  frames: [[
    '.....hm......',
    '....hhmm.....',
    '..hhhhmmmm...',
    '.hhhhhmmmmm..',
    'hhhhhhlmmmmm.',
    'hhhhhhlmmmmm.',
    'hhhhhhlmmmmm.',
    'hhhhhhlmmmmm.',
    'mmmmmmlddddd.',
    'mmmmmmlddddd.',
    'mmmmmmlddddd.',
    '.mmmmmldddd..',
    '..mmmmlddd...',
    '....mmmd.....',
    '.....mm......',
  ]],
};

export const CONE: Sprite = {
  palette: { o: '#ff6a00', w: '#ffffff', k: '#222222' },
  frames: [['...o...', '...o...', '..ooo..', '..www..', '.ooooo.', '.wwwww.', 'ooooooo', 'ooooooo', 'kkkkkkk']],
};

export const CURSOR: Sprite = {
  palette: { k: '#000000', w: '#ffffff' },
  frames: [['k......', 'kk.....', 'kwk....', 'kwwk...', 'kwwwk..', 'kwwwwk.', 'kwwwwwk', 'kwwkkkk', 'kk.kwk.', 'k...kk.']],
};

export const ALL_SPRITES: Readonly<Record<string, Sprite>> = { SPINNER, SNAIL, TANGERINE, GEM, CONE, CURSOR };
