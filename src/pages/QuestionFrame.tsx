import type { ReactNode, Ref } from 'react';
import Exercise, { type ExerciseViewProps } from '../exercises/Exercise';
import type { ExerciseItem, ExerciseResult } from '../exercises/types';
import NameExercise from '../exercises/NameExercise';
import type { CountryFeature } from '../data/loaders';
import { targetPoint } from '../maps/geo';
import { questionSeed } from './answers';

/** A study, placement or game question: the focusable frame around its `Exercise`, then `children`. */
export default function QuestionFrame({
  ref,
  testId,
  item,
  questionId = item.id,
  nameCountries,
  rung,
  position,
  salt,
  onAnswer,
  onNext,
  opening = position === 0,
  verdict,
  revealCountries,
  note,
  children,
}: {
  ref?: Ref<HTMLDivElement>;
  testId: string;
  /** The exercise item: a name question's country (`exerciseItemIdOf`). */
  item: ExerciseItem;
  /** The question's own item id (`name:<id>` for a name question); `item.id` when omitted. */
  questionId?: string;
  /** Given for a name question, which renders `NameExercise` (EXR-C12): the countries to match. */
  nameCountries?: readonly { id: string; name: string }[] | undefined;
  rung: ExerciseViewProps['rung'];
  /** How many questions came before this one. */
  position: number;
  salt: number;
  onAnswer: (result: ExerciseResult) => void;
  onNext: () => void;
  /** Start an L3 country or place from the whole world; default: the page's first question. */
  opening?: boolean;
  /** False leaves out the reveal's verdict line (a game round); default true. */
  verdict?: boolean | undefined;
  /** Passed to `Exercise`: a game round's reveal draws these borders and names the tap's country. */
  revealCountries?: CountryFeature[] | undefined;
  note?: ReactNode;
  children?: ReactNode;
}) {
  const exerciseProps = {
    item,
    seed: questionSeed(questionId, position, salt),
    onAnswer,
    onNext,
    opening,
    verdict,
    revealCountries,
    note,
  };
  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="question-frame"
      data-testid={testId}
      data-item-id={questionId}
      // Dev builds: what e2e reads (a name question's answer must stay out of production DOM).
      data-item-name={import.meta.env.DEV ? item.name : undefined}
      // Dev builds: where e2e aims a tap.
      data-answer={import.meta.env.DEV ? targetPoint(item.target).join(',') : undefined}
      data-rung={rung}
    >
      {nameCountries ? (
        <NameExercise key={position} {...exerciseProps} rung={1} countries={nameCountries} />
      ) : (
        <Exercise key={position} {...exerciseProps} rung={rung} />
      )}
      {children}
    </div>
  );
}
