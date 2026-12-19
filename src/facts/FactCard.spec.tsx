import { MantineProvider } from '@mantine/core';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import FactCard, { FactCardPanel } from './FactCard';
import { SOURCE_WIKIDATA, SOURCE_WITH_FACTBOOK, type FactCardView } from './factCardView';

const load = vi.hoisted(() => vi.fn());
vi.mock('./loadFactCard', () => ({ loadFactCard: load }));

/** Markup without Mantine's style tag and React's markers between adjacent text parts. */
const render = (node: ReactNode) =>
  renderToString(<MantineProvider>{node}</MantineProvider>)
    .replace(/<style[^>]*>[\s\S]*?<\/style>/g, '')
    .replaceAll('<!-- -->', '');

const france: FactCardView = {
  name: 'France',
  flag: '/facts/flags/france.png',
  lines: [
    { label: 'Capital', value: 'Paris' },
    { label: 'Industries', value: 'machinery, chemicals' },
  ],
  source: SOURCE_WITH_FACTBOOK,
};

describe('[FCT-C09] FactCard', () => {
  it('[FCT-06] renders nothing before its facts load', () => {
    load.mockReturnValue(new Promise(() => {}));
    expect(render(<FactCard itemId="country:france" />)).toBe('');
  });

  it('[FCT-02] shows the flag beside the name, the lines as a definition list, then the source', () => {
    const out = render(<FactCardPanel view={france} />);
    expect(out).toMatch(
      /<img[^>]*src="\/facts\/flags\/france.png"[^>]*alt="Flag of France"[^>]*width="72"/,
    );
    expect(out).toMatch(
      /<dl[^>]*><dt>Capital<\/dt><dd>Paris<\/dd><dt>Industries<\/dt><dd>machinery, chemicals<\/dd><\/dl>/,
    );
    const order = ['Flag of France', '>France<', '<dl', SOURCE_WITH_FACTBOOK].map((s) =>
      out.indexOf(s),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('[FCT-03] shows the name with no image when there is no flag, and no list with no line', () => {
    const out = render(
      <FactCardPanel view={{ name: 'Bavaria', flag: null, lines: [], source: SOURCE_WIKIDATA }} />,
    );
    expect(out).not.toContain('<img');
    expect(out).not.toContain('<dl');
    expect(out).toContain('>Bavaria<');
    expect(out).toContain(SOURCE_WIKIDATA);
  });
});
