import { MantineProvider } from '@mantine/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import EndHeading from './EndHeading';

describe('[GAM-C08, GAM-05, GAM-16, SES-18, PLC-20] the end heading', () => {
  const html = renderToString(
    <MantineProvider>
      <EndHeading endRef={null}>Found in 2 guesses</EndHeading>
    </MantineProvider>,
  );

  it('is a focusable level-2 heading that shows no focus outline: it has the summary class', () => {
    expect(html).toMatch(/<h2 [^>]*tabindex="-1"/);
    expect(html).toMatch(/<h2 [^>]*class="[^"]*\bsession-summary\b/);
    expect(html).toContain('>Found in 2 guesses</h2>');
  });
});
