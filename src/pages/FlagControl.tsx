import { Button, Group, Text } from '@mantine/core';
import { useId } from 'react';
import {
  FLAG_LABEL,
  FLAG_NEW_TEXT,
  FLAG_REVIEW_TEXT,
  FLAGGED_LABEL,
  type FlagKind,
  type FlagStatus,
} from './playView';

/**
 * The button that sends a round's place to study (GAM-08), aria-disabled with what unlocks the place
 * when it is locked, and once pressed a line of what the flag did. A flagged place is no longer
 * locked or new, so `flagged` (what its press did) decides before `status`.
 */
export default function FlagControl({
  status,
  flagged,
  onFlag,
}: {
  status: FlagStatus;
  flagged: FlagKind | undefined;
  onFlag: (kind: FlagKind) => void;
}) {
  const reasonId = useId();
  if (flagged) {
    return (
      <Group gap="xs" data-testid="flag-control">
        {/* aria-disabled, not disabled: the pressed button keeps focus. */}
        <Button
          size="xs"
          variant="default"
          aria-disabled="true"
          data-disabled
          onClick={(event) => event.preventDefault()}
        >
          {FLAGGED_LABEL}
        </Button>
        <Text size="sm" role="status">
          {flagged === 'review' ? FLAG_REVIEW_TEXT : FLAG_NEW_TEXT}
        </Text>
      </Group>
    );
  }
  const locked = status.kind === 'locked';
  return (
    <Group gap="xs" data-testid="flag-control">
      {/* aria-disabled, not disabled, so a locked button stays focusable and its reason is heard. */}
      <Button
        size="xs"
        variant="default"
        {...(locked && {
          'aria-disabled': true,
          'aria-describedby': reasonId,
          'data-disabled': true,
        })}
        onClick={() => status.kind !== 'locked' && onFlag(status.kind)}
      >
        {FLAG_LABEL}
      </Button>
      {status.kind === 'locked' && (
        <Text size="sm" id={reasonId}>
          Locked: {status.reason}
        </Text>
      )}
    </Group>
  );
}
