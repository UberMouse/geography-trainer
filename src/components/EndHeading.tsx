import { Title } from '@mantine/core';
import type { ReactNode, Ref } from 'react';

/**
 * The heading a finished run (a session, a placement test, a game) moves focus to: `endRef` is
 * `useFocusOnChange`'s. It takes focus but shows no outline, as the question frame does.
 */
export default function EndHeading({
  endRef,
  children,
}: {
  endRef: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <Title order={2} size="h4" ref={endRef} tabIndex={-1} className="session-summary">
      {children}
    </Title>
  );
}
