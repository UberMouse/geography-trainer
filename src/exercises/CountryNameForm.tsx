import { Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { type FormEvent, type Ref } from 'react';
import { matchCountryName } from '../engine/countryNames';

/**
 * The field a country is named in, and the list of near misses offered back (EXR-C11, GAM-C08).
 * The page holds the text and the suggestions, and what a name that matched nothing says. An exact
 * name, or a pick from the list, is `onChoose`; a near miss is `onSuggest`; no match is `onNone`.
 * `secondary` is the button beside Submit ("I don't know", "Give up"). `disabled` disables the
 * field and every button.
 */
export default function CountryNameForm({
  countries,
  names,
  text,
  onText,
  suggested,
  onSuggest,
  onNone,
  onChoose,
  disabled,
  field,
  submitLabel,
  secondary,
  inputRef,
}: {
  countries: readonly { id: string; name: string }[];
  /** The display name of each of `countries`, by id: the page holds it already. */
  names: ReadonlyMap<string, string>;
  text: string;
  /** The text changed (typed in): the page clears the suggestions and what the last submit said. */
  onText: (value: string) => void;
  suggested: readonly string[];
  onSuggest: (countryIds: string[]) => void;
  onNone: () => void;
  onChoose: (countryId: string) => void;
  disabled: boolean;
  /** The field's name: a visible `label`, or an `aria-label`. */
  field: { label: string } | { 'aria-label': string };
  submitLabel: string;
  secondary: { label: string; onClick: () => void };
  inputRef?: Ref<HTMLInputElement>;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    const match = matchCountryName(text, countries);
    if (match.kind === 'exact') onChoose(match.countryId);
    else if (match.kind === 'suggest') onSuggest(match.countryIds);
    else if (match.kind === 'none') onNone();
  };
  return (
    <>
      <form onSubmit={submit}>
        <Stack gap="xs">
          <TextInput
            ref={inputRef}
            {...field}
            value={text}
            onChange={(event) => onText(event.currentTarget.value)}
            disabled={disabled}
            autoFocus
            onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest' })}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="go"
          />
          <Group gap="xs" grow>
            <Button type="submit" disabled={disabled} mih={44}>
              {submitLabel}
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={disabled}
              onClick={secondary.onClick}
              mih={44}
            >
              {secondary.label}
            </Button>
          </Group>
        </Stack>
      </form>
      {suggested.length > 0 && (
        <Stack gap="xs" role="group" aria-label="Did you mean">
          <Text>Did you mean:</Text>
          <Group gap="xs">
            {suggested.map((id) => (
              <Button
                key={id}
                variant="light"
                disabled={disabled}
                mih={44}
                h="auto"
                py={6}
                styles={{ label: { whiteSpace: 'normal', textAlign: 'center' } }}
                onClick={() => onChoose(id)}
              >
                {names.get(id) ?? id}
              </Button>
            ))}
          </Group>
        </Stack>
      )}
    </>
  );
}
