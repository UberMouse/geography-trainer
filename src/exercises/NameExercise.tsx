import { Stack, Text } from '@mantine/core';
import { useMemo, useState } from 'react';
import CountryNameForm from './CountryNameForm';
import Reveal from './Reveal';
import type { ExerciseViewProps } from './Exercise';
import { nameResult } from './result';
import { useQuestion } from './useQuestion';
import { useQuestionGlobe } from './useQuestionGlobe';

/** What a submission that matched nothing says (EXR-28). */
const NO_MATCH = "No country is called that. Try again, or say you don't know.";

/**
 * A name question (EXR-27): the country shaded on the globe, to name by typing. Enter or Submit
 * takes an exact name at once; a near miss offers its countries back as buttons and waits for a
 * tap; "I don't know" is incorrect. The globe is L1's (the country shaded, outlined once answered).
 * Once answered the field and buttons are disabled and Next takes focus.
 */
export default function NameExercise({
  item,
  countries,
  onAnswer,
  onNext,
  opening,
  note,
}: ExerciseViewProps & { countries: readonly { id: string; name: string }[] }) {
  const [text, setText] = useState('');
  const [suggested, setSuggested] = useState<string[]>([]);
  const [noMatch, setNoMatch] = useState(false);
  const [named, setNamed] = useState<string | null>(null);
  const { result, answer } = useQuestion(onAnswer);
  useQuestionGlobe({ item, rung: 1, opening, answered: result !== null });
  const nameOf = useMemo(() => new Map(countries.map((c) => [c.id, c.name])), [countries]);

  const give = (chosenId: string | null) => {
    if (answer((timeMs) => nameResult(item, chosenId, timeMs))) setNamed(chosenId);
  };
  const change = (value: string) => {
    setText(value);
    setSuggested([]);
    setNoMatch(false);
  };
  const answered = result !== null;
  // The country the learner named, when it is another (EXR-29).
  const wrongName = named !== null && named !== item.id ? nameOf.get(named) : undefined;

  return (
    <Stack gap="sm">
      <Text size="lg">Which country is highlighted?</Text>
      <CountryNameForm
        countries={countries}
        names={nameOf}
        text={text}
        onText={change}
        suggested={suggested}
        onSuggest={setSuggested}
        onNone={() => setNoMatch(true)}
        onChoose={give}
        disabled={answered}
        field={{ 'aria-label': 'Country name' }}
        submitLabel="Submit"
        secondary={{ label: "I don't know", onClick: () => give(null) }}
      />
      {noMatch && !answered && <Text role="status">{NO_MATCH}</Text>}
      <Reveal
        item={item}
        result={result}
        onNext={onNext}
        note={
          <>
            {wrongName !== undefined && <Text>You named {wrongName}.</Text>}
            {note}
          </>
        }
      />
    </Stack>
  );
}
