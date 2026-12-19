import { Stack, Title } from '@mantine/core';
import { Fragment, useRef, useState, type ReactNode } from 'react';
import { usePageTitle } from '../components/usePageTitle';
import { useLoaded } from '../components/useLoaded';
import Status from './LoadStatus';
import { WORLD_LOAD_FAILURE } from './messages';
import { gameSeed } from './playView';

/**
 * A game's page: the heading and title `title`, and for each game, numbered from 1, one load
 * `useLoaded('<slug>#<game>', …)` with the game's seed (GAM-C04): `?seed=` in a dev build, the
 * first game's first load only, else drawn afresh, so a retry and Play again draw again. A failed
 * load shows `WORLD_LOAD_FAILURE` with Retry. `children` renders the loaded game, keyed by its
 * number so Play again remounts everything; `onPlayAgain` starts the next.
 */
export default function GamePage<T>({
  title,
  slug,
  load,
  children,
}: {
  title: string;
  slug: string;
  load: (seed: number) => Promise<T>;
  children: (data: T, game: { number: number; onPlayAgain: () => void }) => ReactNode;
}) {
  usePageTitle(title);
  const [game, setGame] = useState(1);
  const retried = useRef(false);
  const [data, reload] = useLoaded(`${slug}#${game}`, () => {
    const fresh = !retried.current;
    return load(
      gameSeed(window.location.search, import.meta.env.DEV && game === 1 && fresh, Math.random),
    );
  });
  const retry = () => {
    retried.current = true;
    reload();
  };
  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        {title}
      </Title>
      <Status state={data} retry={retry} failure={WORLD_LOAD_FAILURE}>
        {(loaded) => (
          <Fragment key={game}>
            {children(loaded, { number: game, onPlayAgain: () => setGame(game + 1) })}
          </Fragment>
        )}
      </Status>
    </Stack>
  );
}
