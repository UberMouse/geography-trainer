import { Card, Group, Stack, Text } from '@mantine/core';
import { Fragment, useState } from 'react';
import { useLoaded } from '../components/useLoaded';
import classes from './FactCard.module.css';
import type { FactCardView } from './factCardView';
import { loadFactCard } from './loadFactCard';

/**
 * The fact card of a `country:`, `region:` or `name:` item (FCT-C09). Nothing until its facts load,
 * nothing when they fail (the next card tries again), and nothing for an item with no card.
 */
export default function FactCard({ itemId }: { itemId: string }) {
  const [state] = useLoaded(`fact-card:${itemId}`, () => loadFactCard(itemId));
  return state.status === 'ready' && state.data ? <FactCardPanel view={state.data} /> : null;
}

/** A loaded card: the flag beside the name, the labelled lines, and where they come from. */
export function FactCardPanel({ view }: { view: FactCardView }) {
  // The src whose image failed to load: that flag is left out.
  const [failedFlag, setFailedFlag] = useState<string | null>(null);
  const flag = view.flag !== failedFlag ? view.flag : null;
  return (
    <Card withBorder padding="sm" w="100%" data-testid="fact-card">
      <Stack gap="xs">
        <Group gap="sm" wrap="nowrap">
          {flag && (
            <img
              src={flag}
              alt={`Flag of ${view.name}`}
              width={72}
              style={{ height: 'auto', flexShrink: 0 }}
              onError={() => setFailedFlag(flag)}
            />
          )}
          <Text fw={700} size="lg">
            {view.name}
          </Text>
        </Group>
        {view.lines.length > 0 && (
          <dl className={classes.lines}>
            {view.lines.map((line) => (
              <Fragment key={line.label}>
                <dt>{line.label}</dt>
                <dd>{line.value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        <Text size="xs" c="dimmed">
          {view.source}
        </Text>
      </Stack>
    </Card>
  );
}
