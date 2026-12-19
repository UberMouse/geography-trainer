import { MantineProvider } from '@mantine/core';
import { renderToString } from 'react-dom/server';
import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import Reveal from './Reveal';
import type { ExerciseItem, ExerciseResult } from './types';

const item = { tier: 'place', label: 'Oslo' } as ExerciseItem;
const result: ExerciseResult = {
  rating: Rating.Again,
  correct: false,
  timeMs: 900,
  km: 420,
  maptapScore: 81,
};

const html = (verdict?: boolean, tapCountry?: string) =>
  renderToString(
    <MantineProvider>
      <Reveal
        item={item}
        result={result}
        onNext={() => {}}
        verdict={verdict}
        tapCountry={tapCountry}
      />
    </MantineProvider>,
  );

describe('[EXR-C05, GAM-04] the reveal verdict', () => {
  it('shows the verdict line by default', () => {
    expect(html()).toMatch(/it is (<!-- -->)?Oslo/);
  });

  it('leaves the verdict line out with verdict false, and keeps the distance and score', () => {
    const out = html(false);
    expect(out).not.toMatch(/it is/);
    expect(out).not.toMatch(/Correct|Incorrect|Missed|Wrong/i);
    expect(out).toContain('420 km away');
    expect(out).toContain('>81<');
    expect(out).toContain('Next');
  });

  it('with verdict false the status region announces the distance and score', () => {
    const out = html(false);
    const status = /<p[^>]*role="status"[^>]*>(.*?)<\/p>/.exec(out)?.[1] ?? '';
    expect(status).toContain('420 km away');
    expect(status).toContain('>81<');
  });

  it('with the verdict the status region holds the verdict, not the distance', () => {
    const status = /<p[^>]*role="status"[^>]*>(.*?)<\/p>/.exec(html())?.[1] ?? '';
    expect(status).toMatch(/it is (<!-- -->)?Oslo/);
    expect(status).not.toContain('420 km');
  });

  it('[EXR-C05] with the verdict the tap country line is inside the status region', () => {
    const status =
      /<p[^>]*role="status"[^>]*>(.*?)<\/p>/.exec(html(true, 'Your tap: Poland'))?.[1] ?? '';
    expect(status).toContain('Your tap: Poland');
  });
});

describe('[EXR-C05, GAM-04] the reveal tap country line', () => {
  const statusOf = (out: string) => /<p[^>]*role="status"[^>]*>(.*?)<\/p>/.exec(out)?.[1] ?? '';

  it('is in the status region after the distance and score, on its own line', () => {
    const status = statusOf(html(false, 'Your tap: Poland'));
    expect(status).toContain('Your tap: Poland');
    expect(status.indexOf('Your tap: Poland')).toBeGreaterThan(status.indexOf('>81<'));
    expect(status).toMatch(/<span style="display:block">Your tap: Poland<\/span>/);
  });

  it('is absent when not given', () => {
    expect(html(false)).not.toContain('Your tap');
    expect(html()).not.toContain('Your tap');
  });
});
