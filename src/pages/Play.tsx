import { Button, Card, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { usePageTitle } from '../components/usePageTitle';
import { GAMES } from './playView';

/** The Play page: the games, each with a button to start it. It sets nothing on the globe. */
export default function Play() {
  usePageTitle('Play');
  return (
    <Stack gap="sm">
      <Title order={1} size="h3">
        Play
      </Title>
      {GAMES.map((game) => (
        <Card key={game.id} withBorder padding="sm">
          <Stack gap="xs" align="flex-start">
            <Title order={2} size="h4">
              {game.name}
            </Title>
            <Text>{game.blurb}</Text>
            <Button component={Link} to={game.path} aria-label={`Start ${game.name}`}>
              Start
            </Button>
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}
