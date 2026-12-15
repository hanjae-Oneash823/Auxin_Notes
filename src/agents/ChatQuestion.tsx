import { useState } from 'react';
import { Check, Question } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { questionsOf, type AgentQuestion, type ChatItem } from './chatStream';

// The agent's AskUserQuestion as a pick-an-option card, instead of an allow prompt over raw JSON.

const SMALL_STYLE = { fontSize: 'var(--font-size-xs)' };
const TEXT_STYLE = { fontSize: 'var(--font-size-sm)' };
const ASK_INK = 'var(--accent-link)';

interface Choice {
  picked: string[];
  other: string;
}

const NO_CHOICE: Choice = { picked: [], other: '' };

function answerOf(choice: Choice): string {
  return [...choice.picked, choice.other.trim()].filter(Boolean).join(', ');
}

interface QuestionBlockProps {
  question: AgentQuestion;
  choice: Choice;
  onChange: (choice: Choice) => void;
}

function QuestionBlock({ question, choice, onChange }: QuestionBlockProps) {
  function toggle(label: string) {
    const isPicked = choice.picked.includes(label);
    if (question.isMultiSelect) {
      onChange({ ...choice, picked: isPicked ? choice.picked.filter((picked) => picked !== label) : [...choice.picked, label] });
    } else {
      onChange({ picked: isPicked ? [] : [label], other: '' });
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-1.5">
        {question.header && (
          <span className="shrink-0 rounded-[5px] px-1 italic" style={{ ...SMALL_STYLE, color: ASK_INK, background: `color-mix(in srgb, ${ASK_INK} 12%, transparent)` }}>
            {question.header}
          </span>
        )}
        <span className="text-fg-prominent">{question.question}</span>
        {question.isMultiSelect && <span className="shrink-0 text-fg-faint" style={SMALL_STYLE}>pick any</span>}
      </div>
      {question.options.map((option) => {
        const isPicked = choice.picked.includes(option.label);
        return (
          <button
            key={option.label}
            type="button"
            aria-pressed={isPicked}
            onClick={() => toggle(option.label)}
            className="flex items-start gap-2 rounded-chat border-[1.5px] px-2 py-1 text-left transition-colors duration-panel ease-panel"
            style={{
              borderColor: `color-mix(in srgb, ${ASK_INK} ${isPicked ? 65 : 20}%, transparent)`,
              background: `color-mix(in srgb, ${ASK_INK} ${isPicked ? 12 : 0}%, transparent)`,
            }}
          >
            <span className="mt-[3px] flex size-3 shrink-0 items-center justify-center rounded-[3px] border border-current" style={{ color: isPicked ? ASK_INK : 'var(--fg-faint)' }}>
              {isPicked && <Check size={ICON_SIZE.xs} weight="bold" />}
            </span>
            <span className="min-w-0">
              <span className={isPicked ? 'text-fg-prominent' : 'text-fg'}>{option.label}</span>
              {option.description && <span className="block text-fg-muted" style={SMALL_STYLE}>{option.description}</span>}
            </span>
          </button>
        );
      })}
      <input
        value={choice.other}
        onChange={(event) => onChange({ picked: question.isMultiSelect ? choice.picked : [], other: event.target.value })}
        placeholder="or type your own answer"
        className="rounded-chat border-[1.5px] border-border-subtle bg-transparent px-2 py-1 text-fg outline-none placeholder:text-fg-faint focus:border-border-strong"
      />
    </div>
  );
}

interface QuestionCardProps {
  item: Extract<ChatItem, { kind: 'permission' }>;
  onAnswer: (answers: Record<string, string>) => void;
  onSkip: () => void;
}

/** Options to click (or type your own); the answers go back to the agent as the tool's result. */
export function QuestionCard({ item, onAnswer, onSkip }: QuestionCardProps) {
  const questions = questionsOf(item.input);
  const [choices, setChoices] = useState<Choice[]>(() => questions.map(() => NO_CHOICE));
  const answers = Object.fromEntries(questions.map((question, index) => [question.question, answerOf(choices[index] ?? NO_CHOICE)]));
  const isComplete = questions.length > 0 && Object.values(answers).every(Boolean);

  if (item.decision) {
    return (
      <div className="flex flex-col gap-0.5 rounded-chat border-[1.5px] border-border-subtle p-2" style={TEXT_STYLE}>
        {item.answers ? (
          Object.entries(item.answers).map(([question, answer]) => (
            <div key={question} className="break-words">
              <span className="text-fg-muted">{question}</span> <span style={{ color: ASK_INK }}>→ {answer}</span>
            </div>
          ))
        ) : (
          <div className="text-fg-faint">question skipped</div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-chat border-2 p-2" style={{ ...TEXT_STYLE, borderColor: `color-mix(in srgb, ${ASK_INK} 45%, transparent)` }}>
      <div className="flex items-center gap-1.5 italic" style={{ ...SMALL_STYLE, color: ASK_INK }}>
        <Question size={ICON_SIZE.md} weight="duotone" />
        the agent has {questions.length === 1 ? 'a question' : `${questions.length} questions`}
      </div>
      {questions.map((question, index) => (
        <QuestionBlock
          key={question.question}
          question={question}
          choice={choices[index] ?? NO_CHOICE}
          onChange={(choice) => setChoices((current) => current.map((existing, at) => (at === index ? choice : existing)))}
        />
      ))}
      <div className="flex items-center gap-3">
        <button type="button" disabled={!isComplete} onClick={() => onAnswer(answers)} className="text-fg-muted enabled:hover:text-accent-neon-green disabled:opacity-40">
          [answer]
        </button>
        <button type="button" onClick={onSkip} className="text-fg-muted hover:text-accent-link-broken">
          [skip]
        </button>
      </div>
    </div>
  );
}
