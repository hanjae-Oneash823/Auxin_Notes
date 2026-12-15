import { ClockDial } from '../../clock/ClockDial';
import type { Habit, HabitLog } from '../../db/queries/health/types';
import { useHabitStore } from '../../health/habitStore';
import { useSleepStore } from '../../health/sleepStore';
import { addDays, durationHours, formatHours } from '../../health/sleepTime';
import { todayKey } from '../../planner/nodeDerived';
import { SectionLabel } from './SectionLabel';

interface TodaySectionProps {
  onOpenHealth: () => void;
}

interface HabitChipProps {
  habit: Habit;
  log: HabitLog | undefined;
  onToggle: () => void;
}

/** One habit for today: a dot in its color (filled once done) and its name. Boolean
 *  habits toggle here; numeric ones show today's value and open Health to edit. */
function HabitChip({ habit, log, onToggle }: HabitChipProps) {
  const isDone = log !== undefined && (habit.valueType === 'boolean' || log.value !== null);
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isDone}
      className={`flex items-center gap-1.5 rounded-row border px-2 py-0.5 transition-colors duration-panel ease-panel hover:border-border hover:text-fg-prominent ${
        isDone ? 'border-border text-fg-prominent' : 'border-border-subtle text-fg-muted'
      }`}
      style={{ fontSize: 'var(--font-size-xs)' }}
    >
      <span className="h-2 w-2 shrink-0 rounded-full border" style={{ borderColor: habit.color, background: isDone ? habit.color : 'transparent' }} />
      {habit.name}
      {habit.valueType === 'numeric' && log?.value != null && <span className="text-fg-faint">{log.value}</span>}
    </button>
  );
}

/** Home's "Today": the 24h dial (planned, worked, slept), today's habits, and
 *  last night's sleep — or a prompt to log it. */
export function TodaySection({ onOpenHealth }: TodaySectionProps) {
  const habits = useHabitStore((state) => state.habits);
  const logs = useHabitStore((state) => state.logs);
  const toggleBoolean = useHabitStore((state) => state.toggleBoolean);
  const sleepEntries = useSleepStore((state) => state.entries);
  const today = todayKey();
  const todayLogs = new Map(logs.filter((log) => log.date === today).map((log) => [log.habitId, log]));
  // A night is filed under the evening it began, so last night is yesterday's entry.
  const lastNight = sleepEntries.find((entry) => entry.date === addDays(today, -1));

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionLabel label="Today" />
      <div className="flex justify-center py-1">
        <ClockDial />
      </div>
      {habits.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {habits.map((habit) => (
            <HabitChip
              key={habit.id}
              habit={habit}
              log={todayLogs.get(habit.id)}
              onToggle={() => (habit.valueType === 'boolean' ? void toggleBoolean(habit.id, today) : onOpenHealth())}
            />
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={onOpenHealth}
        className="self-center text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent"
        style={{ fontSize: 'var(--font-size-sm)' }}
      >
        {lastNight ? `slept ${formatHours(durationHours(lastNight))}` : '[log last night’s sleep]'}
      </button>
    </section>
  );
}
