// Fails if UI code bypasses the type/icon scales (tokens.css, icons.ts):
//   npm run check:design
// ponytail: regex scan, not an AST — catches the literal forms we actually write.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const RULES: ReadonlyArray<{ pattern: RegExp; message: string; isIcon?: boolean }> = [
  { pattern: /fontSize: *['"`]\d*\.?\d+(rem|px)['"`]/g, message: "literal font size — use text-{2xs..2xl} or 'var(--font-size-*)'" },
  { pattern: /size=\{\d+\}/g, message: 'literal icon size — use ICON_SIZE.* from design/icons', isIcon: true },
];

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (/\.tsx?$/.test(name)) yield path;
  }
}

const isIconTag = (src: string, offset: number): boolean => {
  const tag = src.slice(0, offset).match(/<([A-Z][A-Za-z0-9]*)\b[^<]*$/)?.[1] ?? '';
  return /Icon$|^Caret$/.test(tag) || new RegExp(`import[^;]*\\b${tag}\\b[^;]*'@phosphor-icons/react'`).test(src);
};

const violations: string[] = [];
for (const file of walk('src')) {
  if (file.startsWith(join('src', 'design'))) continue;
  const src = readFileSync(file, 'utf8');
  for (const { pattern, message, isIcon } of RULES) {
    for (const match of src.matchAll(pattern)) {
      if (isIcon && !isIconTag(src, match.index)) continue;
      const line = src.slice(0, match.index).split('\n').length;
      violations.push(`${file}:${line}  ${match[0]}  → ${message}`);
    }
  }
}

if (violations.length) {
  console.error(`design check failed (${violations.length}):\n${violations.join('\n')}`);
  process.exit(1);
}
console.log('design check ok');
