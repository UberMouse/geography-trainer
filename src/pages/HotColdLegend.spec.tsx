import { MantineProvider } from '@mantine/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import HotColdLegend from './HotColdLegend';
import { HOT_COLD_BANDS, HOT_COLD_TARGET, HOT_COLD_TOUCHING } from './hotColdView';

const html = renderToString(
  <MantineProvider>
    <HotColdLegend />
  </MantineProvider>,
).replace(/<!-- -->/g, '');

describe('[GAM-13, GAM-C05] the legend', () => {
  it('has the caption, the touching label and the five boundary labels in order, and the hidden country line', () => {
    expect(html).toContain('Border to border, from the hidden country');
    const labels = ['touching', '250', '1,000', '2,500', '5,000', '10,000 km'].map((l) =>
      html.indexOf(`>${l}</p>`),
    );
    expect(labels.every((i) => i >= 0)).toBe(true);
    expect([...labels].sort((a, b) => a - b)).toEqual(labels);
    expect(html).toContain('>The hidden country</p>');
  });

  it('has one swatch per band after the touching one, in order, and the target swatch', () => {
    const swatches = [...html.matchAll(/data-swatch="([^"]+)"/g)].map((m) => m[1]);
    expect(swatches).toEqual([HOT_COLD_TOUCHING, ...HOT_COLD_BANDS.map((b) => b.colour)]);
    expect(html).toContain(HOT_COLD_TARGET);
  });
});
