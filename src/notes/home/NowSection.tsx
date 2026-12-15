import { AnimatePresence } from 'framer-motion';
import { ulid } from 'ulid';
import { DashboardQuickInput, type QuickCapture } from '../../planner/DashboardQuickInput';
import { currentEvents, poolNodes } from '../../planner/hotLogic';
import { NodeRow } from '../../planner/NodeRow';
import { usePlannerStore } from '../../planner/plannerStore';
import { SectionLabel } from './SectionLabel';

/** Rows shown before the rest folds into "N more in Planner". */
const MAX_ROWS = 6;

interface NowSectionProps {
  onOpenPlanner: () => void;
}

/** Home's "Now": today's events, then the top of the planner's ranked Now list,
 *  with the planner's own quick-add on top (`@later` etc. still route elsewhere).
 *  Checking a row off completes it in place; clicking a row opens the Planner. */
export function NowSection({ onOpenPlanner }: NowSectionProps) {
  const { nodes, addNode, reorderNodes, setCompleted } = usePlannerStore();
  const items = [...currentEvents(nodes), ...poolNodes(nodes, 'now')];
  const shown = items.slice(0, MAX_ROWS);
  const hiddenCount = items.length - shown.length;

  async function capture({ title, pool, arcId, projectId, sprintId }: QuickCapture) {
    const id = ulid();
    // Same as the Planner's quick-add: a new Now task goes to the bottom of the ranking.
    const rankedIds = poolNodes(nodes, 'now').map((node) => node.id);
    await addNode({ id, title, pool, arcId, projectId, sprintId });
    if (pool === 'now') await reorderNodes([...rankedIds, id]);
  }

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionLabel label="Now" meta={items.length > 0 ? `${items.length}` : undefined} />
      <DashboardQuickInput onCommit={(input) => void capture(input)} onPreviewPool={() => {}} sprintRequest={null} />
      <div className="flex flex-col gap-1.5">
        {shown.length === 0 && <p className="py-6 text-center text-fg-faint">Nothing in Now. Add one above.</p>}
        <AnimatePresence initial={false}>
          {shown.map((node) => (
            <NodeRow
              key={node.id}
              node={node}
              isSelected={false}
              onSelect={onOpenPlanner}
              onToggle={() => void setCompleted(node.id, !node.isCompleted)}
            />
          ))}
        </AnimatePresence>
      </div>
      <button
        type="button"
        onClick={onOpenPlanner}
        className="self-end text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent"
        style={{ fontSize: 'var(--font-size-sm)' }}
      >
        [{hiddenCount > 0 ? `${hiddenCount} more in Planner` : 'open Planner'}]
      </button>
    </section>
  );
}
