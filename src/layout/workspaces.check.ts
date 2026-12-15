import { AGENT_TAB_ID, HOME_TAB_ID, emptyWorkspace, removeFromWorkspace } from './workspaces.ts';

const note = '/vault/note.md';
const workspace = { ...emptyWorkspace('Example'), tabs: [HOME_TAB_ID, note], active: AGENT_TAB_ID, flagged: [note] };
const closed = removeFromWorkspace(workspace, () => true);

if (closed.active !== AGENT_TAB_ID || closed.tabs.length !== 1 || closed.tabs[0] !== HOME_TAB_ID || closed.flagged.length) {
  throw new Error('Close All should clear file tabs and their flags while keeping Agent selected');
}
console.log('workspace checks passed');
