import { databaseReceipt, listColumns, overviewOf, parseDatabaseResult, pickView, planDescription, resolveView, schemaSummary, type DatabaseResult } from './databaseView.ts';
function check(actual: string, expected: string) { if (actual !== expected) throw new Error(`Expected ${expected}, got ${actual}`); }
check(pickView(['n'], []), 'empty');
check(pickView(['n'], [[2]]), 'number');
check(pickView(['a', 'b'], [['x', 2]]), 'record');
check(pickView(['a', 'b'], [['x', 2], ['y', 3]]), 'bars');
check(pickView(['date', 'n'], [['2026-01-01', 2], ['2026-01-02', 3]]), 'time');
check(pickView(['date', 'n'], [['2026-01-02', 2], ['2026-01-01', 3]]), 'time');
check(pickView(['a', 'b', 'c'], [['x', 2, null], ['y', 3, null]]), 'overview');
check(pickView(['n', 'label'], [[2, 'x'], [3, 'y']]), 'bars');
check(pickView(['n', 'date'], [[2, '2026-01-02'], [3, '2026-01-01']]), 'time');
check(pickView(['n', 'label'], [[-2, 'x'], [3, 'y']]), 'overview');
check(pickView(['date', 'n'], [['2026-01-03', 1], ['2026-01-01', 2], ['2026-01-02', 3]]), 'bars');

// Multi-row results get the overview; the list layout still picks title, fields and prose.
const projects = [
  ['FGL Internship', 'active', null, '2026 Internship at FGL. Building lab and research experience.'],
  ['GradSchoolPrep', 'active', null, 'Preparing for graduate school applications: research, SOPs, recommendations.'],
  ['Tutoring', 'paused', null, 'One-on-one tutoring sessions with two high school students each week.'],
  ['Thesis', 'active', null, 'Senior thesis on auxin transport in Arabidopsis roots and how it shapes growth.'],
];
check(pickView(['title', 'status', 'parent', 'info'], projects), 'overview');
check(JSON.stringify(listColumns(['title', 'status', 'parent', 'info'], projects)), JSON.stringify({ title: 0, meta: [1], body: 3 }));
const overview = overviewOf(['title', 'status', 'parent', 'info'], projects);
check(JSON.stringify(overview.samples), JSON.stringify(['FGL Internship', 'GradSchoolPrep', 'Tutoring']));
check(String(overview.groupColumn), '1');
check(JSON.stringify(overview.groups), JSON.stringify([{ value: 'active', count: 3 }, { value: 'paused', count: 1 }]));
check(JSON.stringify(overview.rowGroups), JSON.stringify([0, 0, 1, 0]));
check(String(overviewOf(['title', 'info'], projects.map((row) => [row[0], row[3]])).groupColumn), 'null');
check(JSON.stringify(listColumns(['info'], [['a long text that keeps going past forty characters, surely'], ['x']])), JSON.stringify({ title: 0, meta: [], body: null }));

check(planDescription('SCAN s', 'SELECT * FROM work_sessions s'), 'Scan work sessions');
check(planDescription('SEARCH p USING INDEX x', 'SELECT * FROM work_sessions s JOIN projects p ON p.id = s.id'), 'Look up projects');
check(planDescription('USE TEMP B-TREE FOR GROUP BY', 'SELECT 1'), 'Group results');
check(planDescription('SCAN p', 'SELECT * FROM work_sessions JOIN projects p ON p.id=1'), 'Scan projects');

// Results, overrides, receipts.
const base: DatabaseResult = { db: 'planner', sql: 'SELECT 1', columns: ['week', 'hours'], rows: [['a', 1], ['b', 2]], truncated: false, plan: [], elapsedMs: 18 };
check(resolveView(base), 'bars');
check(resolveView({ ...base, view: 'table' }), 'table');
check(resolveView({ ...base, view: 'number' }), 'table');
check(resolveView({ ...base, columns: ['a', 'b', 'c'], rows: [['x', 'y', 'z'], ['x', 'y', 'z']], view: 'bars' }), 'table');
check(resolveView({ ...base, rows: [], view: 'bars' }), 'empty');
check(resolveView({ ...base, columns: ['kind', 'title'], rows: [['arc', 'A'], ['task', 'B'], ['task', 'C']], view: 'table' }), 'overview');
check(databaseReceipt(base), 'planner.sqlite · 2 rows · 18 ms');
check(databaseReceipt({ ...base, rows: [['a', 1]], truncated: true }), 'planner.sqlite · 1+ row · 18 ms');
check(String(parseDatabaseResult(JSON.stringify(base))?.db), 'planner');
check(String(parseDatabaseResult('no such table: x')), 'null');
check(String(schemaSummary('{"planner":{"tasks":[],"projects":[]}}')), 'planner.sqlite · 2 tables');
check(String(schemaSummary('Unknown database')), 'null');
console.log('databaseView checks passed');
