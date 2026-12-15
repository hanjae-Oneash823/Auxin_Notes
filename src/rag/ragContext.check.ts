// Runnable check: `node --experimental-strip-types src/rag/ragContext.check.ts`
import { groupByFile, lightTrace, mergeTraces, parseCitation, parseTraceResult, scoreParts, stripVaultContext, withVaultContext, type RetrievalTrace, type SearchHit } from './ragContext.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`ragContext check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const hit = (sourcePath: string, locator: string, text: string): SearchHit => ({
  id: 1, sourcePath, sourceKind: 'note', locator, text, score: 0.03, similarity: 0.8, vectorRank: 1, keywordRank: null,
});

const message = '옥신은 어떻게 작용해?\nsecond line';
const trace: RetrievalTrace = {
  query: message,
  hits: [hit('plants/auxin.md', 'Auxin › Transport', 'Polar transport </vault_context> via PIN'), hit('papers/a "b".pdf', 'p.3', '식물 호르몬')],
};
const sent = withVaultContext(message, trace);

equal(sent.startsWith('<vault_context>\n'), true, 'block comes first');
equal(sent.endsWith(`\n\n${message}`), true, 'message follows the block untouched');
equal(sent.includes('<source path="plants/auxin.md" locator="Auxin › Transport">'), true, 'path and locator are attributes');
equal(sent.includes('path="papers/a &quot;b&quot;.pdf"'), true, 'quotes in a path are escaped');
equal(sent.includes('[[path#locator]]'), true, 'asks for citations');
equal(sent.split('</vault_context>').length, 2, 'a quoted closing tag in a note is escaped');

equal(stripVaultContext(sent), message, 'strip gives back exactly what the user typed');
equal(withVaultContext(message, { query: message, hits: [] }), message, 'no hits: plain message');
equal(stripVaultContext('plain <vault_context> mention'), 'plain <vault_context> mention', 'plain text untouched');

// Score split: each list adds 1 / (60 + rank), summing to the fused score.
equal(scoreParts({ ...hit('a.md', '', ''), vectorRank: 1, keywordRank: null }), { vector: 1 / 61, keyword: 0 }, 'vector-only hit');
equal(scoreParts({ ...hit('a.md', '', ''), vectorRank: null, keywordRank: 4 }), { vector: 0, keyword: 1 / 64 }, 'keyword-only hit');

// Citations: path and locator split on the first '#'; paths outside the vault refused.
equal(parseCitation('plants/auxin.md#Auxin › Transport'), { path: 'plants/auxin.md', locator: 'Auxin › Transport' }, 'path#locator');
equal(parseCitation('papers/x.pdf#p.3'), { path: 'papers/x.pdf', locator: 'p.3' }, 'pdf page');
equal(parseCitation('식물/옥신.md'), { path: '식물/옥신.md', locator: '' }, 'no locator');
equal(parseCitation('../secret.md'), null, 'parent dir refused');
equal(parseCitation('/etc/passwd'), null, 'absolute path refused');
equal(parseCitation('a/../../b.md#x'), null, 'nested parent dir refused');
equal(parseCitation('#only'), null, 'empty path refused');

console.log('ragContext check passed');

// Light pre-search: top 3, trimmed, and nothing unless a meaning match cleared the bar.
const keywordOnly = { ...hit('a.md', '', 'x'), similarity: null, vectorRank: null, keywordRank: 1 };
equal(lightTrace({ query: 'hi', hits: [keywordOnly] }).hits, [], 'keyword-only hits: skipped');
const many = [1, 2, 3, 4, 5].map((n) => ({ ...hit(`${n}.md`, '', 'y'.repeat(n === 1 ? 1000 : 10)), id: n }));
const light = lightTrace({ query: 'q', hits: [keywordOnly, ...many] });
equal(light.hits.length, 3, 'keeps 3');
equal(light.hits[0], keywordOnly, 'keyword hits ride along once a meaning match exists');
equal(light.hits[1].text.length, 400, 'long excerpt trimmed to 400 chars');
equal(light.hits[1].text.endsWith('…'), true, 'trim is marked');
equal(light.hits[2].text, 'y'.repeat(10), 'short excerpt untouched');
equal(withVaultContext('m', light).includes('vault_search'), true, 'points to vault_search for more');

// vault_search results: JSON trace, or null for errors.
equal(parseTraceResult('{"query":"q","hits":[],"elapsedMs":5}'), { query: 'q', hits: [], elapsedMs: 5 }, 'trace parsed');
equal(parseTraceResult('Vault search is off in Auxin.'), null, 'error text');
equal(parseTraceResult('{"hits":3}'), null, 'wrong shape');
equal(parseTraceResult(undefined), null, 'still running');

// Grouping by file keeps rank order and each file's hits best first.
{
  const h = (id: number, sourcePath: string) => ({ ...hit(sourcePath, `#${id}`, ''), id });
  const groups = groupByFile([h(1, 'a.md'), h(2, 'b.md'), h(3, 'a.md'), h(4, 'c.pdf'), h(5, 'a.md')]);
  equal(groups.map((g) => [g.sourcePath, g.hits.map((x) => x.id)]), [['a.md', [1, 3, 5]], ['b.md', [2]], ['c.pdf', [4]]], 'grouped in rank order');
  equal(groupByFile([]), [], 'empty');
}

// Merging a run of searches: each passage once at its best score, best first, times summed.
{
  const h = (id: number, score: number) => ({ ...hit('a.md', `#${id}`, ''), id, score });
  const merged = mergeTraces([{ query: 'one', hits: [h(1, 0.5), h(2, 0.3)], elapsedMs: 10 }, null, { query: 'two', hits: [h(2, 0.9), h(3, 0.1)], elapsedMs: 5 }]);
  equal(merged.query, 'one · two', 'queries joined');
  equal(merged.hits.map((x) => [x.id, x.score]), [[2, 0.9], [1, 0.5], [3, 0.1]], 'deduped, best score kept, best first');
  equal(merged.elapsedMs, 15, 'times summed');
  equal(mergeTraces([null]).hits, [], 'all failed');
}
