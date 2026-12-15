import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ClockDial } from '../clock/ClockDial';
import { PlannerCalendar } from './analytics/PlannerCalendar';
import { WeekFootprint } from './analytics/WeekFootprint';
import { FinishedToday } from './analytics/FinishedToday';
import { PANEL_EASE } from './plannerMotion';

interface Widget {
  id: string;
  label: string;
  render: () => ReactNode;
  /** Grows to fill the square (the dial scales to it); others keep their height and sit centered. */
  isFill?: boolean;
}

const WIDGETS: readonly Widget[] = [
  {
    id: 'clock',
    label: '24-hour clock',
    isFill: true,
    render: () => <div className="h-full p-6"><ClockDial /></div>,
  },
  { id: 'calendar', label: 'Calendar', render: () => <PlannerCalendar isTransparent /> },
  { id: 'week', label: '7-day history', render: () => <WeekFootprint isTransparent /> },
  { id: 'done', label: 'Finished today', render: () => <FinishedToday isTransparent /> },
];

/** Remembers which widget was showing between visits. */
const STORAGE_KEY = 'auxin.planner.widget';
const SLIDE_PX = 16;

function savedIndex(): number {
  const index = WIDGETS.findIndex((widget) => widget.id === window.localStorage.getItem(STORAGE_KEY));
  return Math.max(0, index);
}

/** The Tasks tab's left column: one widget at a time, swapped with the arrows or the dots. */
export function PlannerWidgets() {
  const [index, setIndex] = useState(savedIndex);
  const [direction, setDirection] = useState<1 | -1>(1);
  const widget = WIDGETS[index];

  function show(next: number) {
    const wrapped = (next + WIDGETS.length) % WIDGETS.length;
    setDirection(next > index ? 1 : -1);
    setIndex(wrapped);
    window.localStorage.setItem(STORAGE_KEY, WIDGETS[wrapped].id);
  }

  const arrowClass = 'flex h-6 w-6 items-center justify-center rounded-row text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent';

  return (
    <div className="flex aspect-square flex-col gap-1 p-1.5">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={widget.id}
            custom={direction}
            initial={{ opacity: 0, x: direction * SLIDE_PX }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -direction * SLIDE_PX }}
            transition={{ duration: 0.16, ease: PANEL_EASE }}
            className="absolute inset-0 flex flex-col overflow-y-auto"
          >
            {widget.isFill ? widget.render() : <div className="my-auto">{widget.render()}</div>}
          </motion.div>
        </AnimatePresence>
      </div>
      <nav className="flex items-center justify-between px-1" aria-label="Widgets">
        <button type="button" aria-label="previous widget" onClick={() => show(index - 1)} className={arrowClass}>
          <CaretLeft size={ICON_SIZE.sm} weight="bold" />
        </button>
        <div className="flex items-center gap-1.5">
          {WIDGETS.map((candidate, candidateIndex) => (
            <button
              key={candidate.id}
              type="button"
              aria-label={candidate.label}
              aria-current={candidateIndex === index}
              title={candidate.label}
              onClick={() => show(candidateIndex)}
              className={`h-1.5 rounded-full transition-all duration-panel ease-panel ${candidateIndex === index ? 'w-4 bg-fg-muted' : 'w-1.5 bg-border-strong hover:bg-fg-faint'}`}
            />
          ))}
        </div>
        <button type="button" aria-label="next widget" onClick={() => show(index + 1)} className={arrowClass}>
          <CaretRight size={ICON_SIZE.sm} weight="bold" />
        </button>
      </nav>
    </div>
  );
}
