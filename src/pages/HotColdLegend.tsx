import { ColorSwatch, Group, Stack, Text } from '@mantine/core';
import {
  HOT_COLD_BANDS,
  HOT_COLD_LEGEND_CAPTION,
  HOT_COLD_LEGEND_LABELS,
  HOT_COLD_LEGEND_TOUCHING,
  HOT_COLD_LEGEND_TARGET,
  HOT_COLD_TARGET,
  HOT_COLD_TOUCHING,
} from './hotColdView';

const COLOURS = [HOT_COLD_TOUCHING, ...HOT_COLD_BANDS.map((band) => band.colour)];

/**
 * What the guesses' colours mean (GAM-13): a bar of the touching colour and the bands, closer to
 * farther, with each boundary's distance under it, and the hidden country's colour.
 */
export default function HotColdLegend() {
  return (
    <Stack gap={6} role="group" aria-label="Legend" data-testid="hot-cold-legend">
      <Text size="sm">{HOT_COLD_LEGEND_CAPTION}</Text>
      <div aria-hidden style={{ display: 'flex', height: 12 }}>
        {COLOURS.map((colour) => (
          <div key={colour} data-swatch={colour} style={{ flex: 1, background: colour }} />
        ))}
      </div>
      {/* `touching` from the bar's start (centred, it is wider than its segment and would be cut off), then one label under each later boundary: 7 colours have 6, the first of which has no label. */}
      <div style={{ position: 'relative', height: 18 }}>
        <Text size="xs" c="dimmed" style={{ position: 'absolute', whiteSpace: 'nowrap', left: 0 }}>
          {HOT_COLD_LEGEND_TOUCHING}
        </Text>
        {HOT_COLD_LEGEND_LABELS.map((label, i) => (
          <Text
            key={label}
            size="xs"
            c="dimmed"
            style={{
              position: 'absolute',
              whiteSpace: 'nowrap',
              // The last label, with its unit, would run into the one before it, so it ends at the bar's end.
              ...(i === HOT_COLD_LEGEND_LABELS.length - 1
                ? { right: 0 }
                : { left: `${((i + 2) / COLOURS.length) * 100}%`, transform: 'translateX(-50%)' }),
            }}
          >
            {label}
          </Text>
        ))}
      </div>
      <Group gap={6} wrap="nowrap" align="flex-start">
        <ColorSwatch color={HOT_COLD_TARGET} size={14} radius={0} withShadow={false} mt={2} />
        <Text size="sm">{HOT_COLD_LEGEND_TARGET}</Text>
      </Group>
    </Stack>
  );
}
