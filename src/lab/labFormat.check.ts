// Runnable check for the lab notebook file format: `node --experimental-strip-types src/lab/labFormat.check.ts`
import {
  appendEntry, attachmentLink, attachmentPath, insertTodo, resolveLogImage, parseDayLog, removeEntry, parseProjectFile, replaceEntry, serializeProjectFile, setTodoState, slugify,
  splitLabelledLines, parseComposerInput, parseTopicFile, projectScope, serializeTopicFile, topicRefs,
} from './labFormat.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`labFormat check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const DAY = `# 2026-11-02

- [ ] rerun Harmony with theta = 1
- [x] email Jun about pancreas donor metadata

## 09:12 memo
Harmony theta = 2 visibly over-corrects the pancreas acinar/ductal
split. See [[Korsunsky 2019]].

## 10:05 run scvi_nl30_donor
\`\`\`run
cmd: python train_scvi.py --n-latent 30 --batch-key donor --seed 0
host: lab-server
cwd: ~/code/scbatch
commit: a1b9f3e
env: scbatch
seed: 0
params: {n-latent: 30, batch-key: donor}
outputs: [results/scvi_nl30_donor/]
status: done
duration: 42m
metrics: {ilisi: 0.74, clisi: 0.97}
\`\`\`
First scVI run with donor as batch key.

## 10:20 result ilisi 0.74
Donor batch key mixes well.

## 10:30 memo not a heading inside a fence:
\`\`\`
## 11:00 memo
\`\`\`

## 14:02 decision
Use donor, not sample, as the batch key.
why: samples are nested within donors
answers: [[2026-10-27#16:10 question]]
`;

const log = parseDayLog(DAY);
equal(log.todos.map((todo) => [todo.text, todo.state]), [['rerun Harmony with theta = 1', 'open'], ['email Jun about pancreas donor metadata', 'done']], 'todos');
equal(log.entries.map((entry) => [entry.time, entry.kind, entry.title ?? null]), [
  ['09:12', 'memo', null], ['10:05', 'memo', 'scvi_nl30_donor'], ['10:20', 'analysis', 'ilisi 0.74'], ['10:30', 'memo', 'not a heading inside a fence:'], ['14:02', 'decision', null],
], 'entry headings (legacy run → memo, result → analysis); a heading inside a fence is body text');
const legacyBody = log.entries[1].body;
equal([legacyBody.startsWith('```run\ncmd: python train_scvi.py'), legacyBody.includes('metrics: {ilisi: 0.74, clisi: 0.97}\n```'), legacyBody.endsWith('First scVI run with donor as batch key.')], [true, true, true], 'legacy run block survives in the body');
equal(splitLabelledLines(log.entries[4].body).fields.map(([key]) => key), ['why', 'answers'], 'decision fields');

const appended = appendEntry(null, '2026-11-03', { time: '09:00', kind: 'memo', body: 'hello' });
equal(appended, '# 2026-11-03\n\n## 09:00 memo\nhello\n', 'first entry creates the file text');
const twice = appendEntry(appended, '2026-11-03', { time: '09:05', kind: 'question', body: 'why? #ask-pi' });
equal(parseDayLog(twice).entries.map((entry) => entry.body), ['hello', 'why? #ask-pi'], 'second entry appended');

const edited = replaceEntry(DAY, 1, { time: '10:05', kind: 'analysis', title: 'scvi_nl30_donor', body: 'done now' });
const editedLog = parseDayLog(edited);
equal([editedLog.entries.length, editedLog.entries[1].kind, editedLog.entries[1].body, editedLog.entries[2].time], [5, 'analysis', 'done now', '10:20'], 'replace one entry, keep the rest');
equal(edited.includes('done now\n\n## 10:20 result'), true, 'replaced entry keeps one blank line before the next');

const removed = removeEntry(DAY, { ord: 1, time: '10:05', kind: 'memo' });
equal(parseDayLog(removed).entries.map((entry) => entry.time), ['09:12', '10:20', '10:30', '14:02'], 'remove one entry, keep the rest');
equal(removed.includes('[[Korsunsky 2019]].\n\n## 10:20 result'), true, 'removal leaves one blank line between neighbours');
equal(removeEntry(appended, { ord: 0, time: '09:00', kind: 'memo' }), '# 2026-11-03\n', 'removing the last entry leaves the date heading');
let refused = false;
try { removeEntry(DAY, { ord: 1, time: '09:12', kind: 'memo' }); } catch { refused = true; }
equal(refused, true, 'a moved entry is refused, not mis-deleted');

const planned = appendEntry(null, '2026-11-06', { time: '08:30', kind: 'plan', body: 'rerun scVI with nl 20' });
equal(parseDayLog(planned).entries.map((entry) => [entry.kind, entry.body]), [['plan', 'rerun scVI with nl 20']], 'plan entry round trip');

const withTodo = insertTodo(DAY, '2026-11-02', 'new one');
equal(parseDayLog(withTodo).todos.map((todo) => todo.text), ['rerun Harmony with theta = 1', 'email Jun about pancreas donor metadata', 'new one'], 'todo appended after existing todos');
equal(insertTodo(appended, '2026-11-03', 'first'), '# 2026-11-03\n\n- [ ] first\n\n## 09:00 memo\nhello\n', 'first todo goes under the date heading');
equal(parseDayLog(setTodoState(DAY, 2, 'rerun Harmony with theta = 1', 'dropped')).todos[0].state, 'dropped', 'drop a todo');
let threw = false;
try { setTodoState(DAY, 3, 'rerun Harmony with theta = 1', 'done'); } catch { threw = true; }
equal(threw, true, 'a moved todo is refused, not mis-edited');

equal(slugify('scRNA batch correction!'), 'scrna-batch-correction', 'slug');

const project = { name: 'scRNA batch correction', status: 'active' as const, started: '2026-09-14', goal: 'Benchmark Harmony, scVI and BBKNN.' };
equal(parseProjectFile(serializeProjectFile(project), 'x'), project, 'project file round trip');
equal(parseProjectFile('# P\n```labproject\nstatus: active\n```\n\nGoal.\n\n```cheatsheet\n\n```\n', 'x').goal, 'Goal.', 'old empty cheatsheet block is dropped');
equal(parseProjectFile('# P\n\nGoal.\n\n```cheatsheet\nenv: x\n```\n', 'x').goal, 'Goal.\n\n```cheatsheet\nenv: x\n```', 'a filled cheatsheet stays in the goal, not lost');

equal(parseComposerInput('  just a thought '), { body: 'just a thought' }, 'plain text');
equal(parseComposerInput('@09:00 use donor'), { time: '09:00', body: 'use donor' }, 'back-dated');
equal(parseComposerInput('/decision x').body, '/decision x', 'slashes are plain text now');
equal(parseComposerInput('@25:00 x').time, undefined, 'invalid time ignored');

const child = { ...project, name: 'PARP1 docking', parent: 'scrna-batch-correction' };
equal(parseProjectFile(serializeProjectFile(child), 'x').parent, 'scrna-batch-correction', 'parent round trip');
const withImage = { ...project, image: 'thumbnail-1730800000000.jpg' };
equal(parseProjectFile(serializeProjectFile(withImage), 'x').image, withImage.image, 'image round trip');
equal(parseProjectFile('# P\n```labproject\nimage: ../../secret.jpg\n```\n', 'x').image, undefined, 'image path traversal rejected');
equal(projectScope('a', { a: undefined, b: 'a', c: 'b', d: 'x' }), ['a', 'b', 'c'], 'scope takes grandchildren');
equal(projectScope('a', { a: 'b', b: 'a' }), ['a', 'b'], 'parent cycle terminates');

const TOPIC = `# PARP1

Poly(ADP-ribose) polymerase 1. DNA damage sensor.
# a heading inside the notes
![](attachments/parp1.png)

## links
- https://www.uniprot.org/uniprotkb/P09874
- [[Olaparib]]

## in parp1-docking
Main target; olaparib pose is the reference.
`;
const topic = parseTopicFile(TOPIC, 'parp1');
equal(topic.name, 'PARP1', 'topic name');
equal(topic.body, 'Poly(ADP-ribose) polymerase 1. DNA damage sensor.\n# a heading inside the notes\n![](attachments/parp1.png)\n\n## in parp1-docking\nMain target; olaparib pose is the reference.', 'topic body keeps later headings and sections');
equal(topic.links, ['https://www.uniprot.org/uniprotkb/P09874', '[[Olaparib]]'], 'topic links');
equal(parseTopicFile(serializeTopicFile(topic), 'x'), topic, 'topic round trip');
equal(serializeTopicFile({ name: 'X', body: '', links: ['  '] }), '# X\n', 'empty links dropped');
equal(topicRefs('docked [[PARP1]] vs [[Olaparib]]; answers: [[2026-10-27#16:10 question]]'), ['PARP1', 'Olaparib'], 'topic refs skip question refs');

equal(resolveLogImage('p', attachmentLink('a.png')), attachmentPath('p', 'a.png'), 'pasted image link resolves to the attachments folder');
equal([resolveLogImage('p', '../../q/attachments/x.png'), resolveLogImage('p', '../../../etc/x.png'), resolveLogImage('p', 'https://x.org/a.png'), resolveLogImage('p', '/abs.png')], [null, null, null, null], 'image links cannot leave the project folder');

console.log('labFormat checks passed');
