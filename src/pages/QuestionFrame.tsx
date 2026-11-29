import type { ReactNode, Ref } from 'react';
import Exercise, { type ExerciseViewProps } from '../exercises/Exercise';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import { targetPoint } from '../maps/geo';
import { questionSeed } from './sessionView';

/** A study or placement question: the focusable frame around its `Exercise`, then `children`. */
export default function QuestionFrame({
  ref,
  testId,
  item,
  rung,
  position,
  salt,
  onAnswer,
  onNext,
  note,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  testId: string;
  item: ExerciseItem;
  rung: ExerciseViewProps['rung'];
  /** How many questions came before this one. */
  position: number;
  salt: number;
  onAnswer: (result: ExerciseResult) => void;
  onNext: () => void;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="question-frame"
      data-testid={testId}
      data-item-id={item.id}
      data-item-name={item.name}
      // Dev builds: where e2e aims a tap.
      data-answer={import.meta.env.DEV ? targetPoint(item.target).join(',') : undefined}
      data-rung={rung}
    >
      <Exercise
        key={position}
        item={item}
        rung={rung}
        seed={questionSeed(item.id, position, salt)}
        onAnswer={onAnswer}
        onNext={onNext}
        opening={position === 0}
        note={note}
      />
      {children}
    </div>
  );
}
