import { MantineProvider } from '@mantine/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SettingsContent } from './Settings';

// The store opens IndexedDB: not needed to render.
vi.mock('../storage/progressStore', () => ({ progressStore: {} }));

const render = (busy: boolean) =>
  renderToString(
    <MantineProvider>
      <SettingsContent
        data={{ progress: {}, dailyNewCap: 20 }}
        reload={() => undefined}
        writes={{ busy, notice: null, setBusy: () => undefined, setNotice: () => undefined }}
      />
    </MantineProvider>,
  );

/** The tag of the button named `label`. */
const control = (html: string, label: string) =>
  [...html.matchAll(/<button\b(?:(?!<\/button>).)*<\/button>/gs)]
    .map((m) => m[0])
    .filter((tag) => tag.includes(`>${label}</span>`))
    .join('');

// The unit tests have no DOM, so a write cannot be held pending here: this checks the one state
// every section reads, `busy`, and what it disables. That a running write sets it, and that the
// import and reset dialogs ignore dismissal while it is set, is left to the guards in Settings.tsx.
describe('[SCR-24] Settings runs one write at a time', () => {
  const writeButtons = ['Save', 'Export progress', 'Import progress', 'Reset all progress'];

  it.each(writeButtons)('disables %s while a write runs, and only then', (label) => {
    expect(control(render(false), label)).not.toMatch(/\bdisabled\b/);
    expect(control(render(true), label)).toMatch(/\bdisabled\b/);
  });
});
