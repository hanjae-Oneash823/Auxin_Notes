import { groupToolRuns, type ToolItem } from './chatStream.ts';
import { codexItem } from './codexChat.ts';
import { domain, radarDot, uniquePages, webCaption, webReceipt, webSteps } from './webTrace.ts';
function eq(actual: unknown, expected: unknown) { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${JSON.stringify(actual)} != ${JSON.stringify(expected)}`); }
const search: ToolItem = { kind: 'tool', id: 's', name: 'WebSearch', input: { query: 'hello' }, summary: '', result: 'Links: [{"title":"Example","url":"https://example.com/a"}]' };
const fetch: ToolItem = { kind: 'tool', id: 'f', name: 'WebFetch', input: { url: 'https://example.com/a' }, summary: '', result: 'content' };
const steps = webSteps([search, fetch]);
eq(steps.map((s) => s.kind), ['search', 'read']);
eq(steps[0].pages, [{ url: 'https://example.com/a', title: 'Example', read: true }]);
eq(webSteps([search, { ...fetch, isError: true }])[0].pages[0].read, false);
eq(domain('javascript:alert(1)'), '');
const codex = codexItem({ type: 'webSearch', id: 'c', query: 'one', action: { type: 'search', queries: ['one', 'two'] } }, false) as ToolItem;
eq(webSteps([codex]).map((s) => [s.label, s.working]), [['one', true], ['two', true]]);
const actual = codexItem({ type: 'webSearch', id: 'actual', query: 'world news ...', action: { type: 'search', query: null, queries: ['world news', 'headlines'] }, results: [{ type: 'text_result', title: 'News', url: 'https://example.com/news' }] }) as ToolItem;
eq(webSteps([actual]).map((step) => step.label), ['world news', 'headlines']);
eq(webSteps([actual])[0].pages[0].url, 'https://example.com/news');
const open = codexItem({ type: 'webSearch', id: 'o', action: { type: 'openPage', url: 'https://example.com/a' } }) as ToolItem;
eq(webSteps([open])[0].kind, 'read');
const find = codexItem({ type: 'webSearch', id: 'p', action: { type: 'findInPage', url: 'https://example.com/a', pattern: 'x' } }) as ToolItem;
eq(webSteps([find])[0].kind, 'find');
// Codex's open-by-reference: the opened page is only in the results.
const openFind = codexItem({ type: 'webSearch', id: 'of', query: "'2008'", action: { type: 'findInPage', url: null, pattern: '2008' }, results: [{ type: 'text_result', ref_id: 'turn1view0', title: 'Costs', url: 'https://datahub.io/costs' }] }) as ToolItem;
const other = codexItem({ type: 'webSearch', id: 'ot', query: '', action: { type: 'other' }, results: [{ type: 'text_result', ref_id: 'turn3view0', url: 'https://raw.githubusercontent.com/x.csv' }] }) as ToolItem;
eq(webSteps([openFind, other]).map((step) => [step.kind, step.label]), [['read', 'https://datahub.io/costs'], ['read', 'https://raw.githubusercontent.com/x.csv']]);
eq(webReceipt(webSteps([actual, openFind, other]), 1, null), '2 searches · 1 page · read 2');
eq(webSteps([codexItem({ type: 'webSearch', id: 'e', action: { type: 'other' } }) as ToolItem]), []);
eq(groupToolRuns([search, fetch, { kind: 'text', id: 't', text: 'answer' }, open]).map((row) => row.kind), ['web', 'text', 'web']);

for (const count of [1, 4, 35, 200]) {
  const dots = Array.from({ length: count }, (_, index) => radarDot(index, count));
  for (const [i, dot] of dots.entries()) {
    if (Math.hypot(dot.x, dot.y) + dot.size / 2 > 15.01) throw new Error('radar dot leaves dial');
    for (const other of dots.slice(i + 1)) {
      if (Math.hypot(dot.x - other.x, dot.y - other.y) < dot.size * 0.9) throw new Error(`radar dots overlap at ${count} pages`);
    }
  }
}

// Caption and receipt.
eq(webCaption(webSteps([{ ...search, result: undefined }]), 0, true, null), 'Searching “hello”');
eq(webCaption(webSteps([search, { ...fetch, result: undefined }]), 1, true, null), 'Reading example.com');
eq(webCaption(webSteps([search]), 1, true, null), 'Found 1 page');
eq(webCaption(webSteps([search, fetch]), 1, false, 3600), '1 search · 1 page · read 1 · 3.6 s');
eq(webReceipt(webSteps([search, fetch, fetch]), 1, null), '1 search · 1 page · read 1');
eq(uniquePages(webSteps([search, { ...search, id: 's2' }])).length, 1);
console.log('webTrace checks passed');
