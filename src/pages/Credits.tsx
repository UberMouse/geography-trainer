import { Anchor, List, Stack, Title } from '@mantine/core';
import { usePageTitle } from '../components/usePageTitle';
import { loadFlagCredits } from '../facts/loaders';
import { creditedFlags, DEPENDENCY_CREDITS, FACTS_LINKS } from './credits';
import Status from './LoadStatus';
import { useLoaded } from '../components/useLoaded';

/** Who the place list, the boundaries, the imagery, the facts, the flags and the libraries come from. */
export default function Credits() {
  usePageTitle('Credits');
  return (
    <Stack align="flex-start">
      <Title order={1}>Credits</Title>
      <Title order={2} size="h4">
        Data
      </Title>
      <List spacing={4}>
        <List.Item>
          Place list courtesy of <Anchor href="https://maptap.gg">MapTap.gg</Anchor>.
        </List.Item>
        <List.Item>
          Boundaries from <Anchor href="https://www.naturalearthdata.com">Natural Earth</Anchor>{' '}
          (public domain).
        </List.Item>
        <List.Item>
          Sentinel-2 cloudless – <Anchor href="https://s2maps.eu">https://s2maps.eu</Anchor> by EOX
          IT Services GmbH (Contains modified Copernicus Sentinel data 2025)
        </List.Item>
        <List.Item>
          Facts from <Anchor href={FACTS_LINKS.wikidata}>Wikidata</Anchor> (CC0).
        </List.Item>
        <List.Item>
          Industries, exports and natural resources from the{' '}
          <Anchor href={FACTS_LINKS.factbook}>CIA World Factbook</Anchor>, final edition (public
          domain).
        </List.Item>
        <List.Item>
          Flags from <Anchor href={FACTS_LINKS.commons}>Wikimedia Commons</Anchor>.
        </List.Item>
      </List>
      <FlagCredits />
      <Title order={2} size="h4">
        Libraries
      </Title>
      <List spacing={4}>
        {DEPENDENCY_CREDITS.map((c) => (
          <List.Item key={c.name}>
            <Anchor href={c.url}>{c.name}</Anchor>, {c.licence} licence
          </List.Item>
        ))}
      </List>
    </Stack>
  );
}

/** The flags whose licence asks for credit: nothing while they load, Retry if they fail. */
function FlagCredits() {
  const [state, retry] = useLoaded('flag-credits', loadFlagCredits);
  if (state.status === 'loading') return null;
  return (
    <>
      <Title order={2} size="h4">
        Flags
      </Title>
      <Status state={state} retry={retry} failure="Could not load the flag credits:">
        {(flags) => (
          <List spacing={4} data-testid="flag-credits">
            {creditedFlags(flags).map((f) => (
              <List.Item key={f.file}>
                <Anchor href={f.url}>{f.text}</Anchor>
              </List.Item>
            ))}
          </List>
        )}
      </Status>
    </>
  );
}
