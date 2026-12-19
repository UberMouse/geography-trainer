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
import classes from './HotColdLegend.module.css';

const COLOURS = [HOT_COLD_TOUCHING, ...HOT_COLD_BANDS.map((band) => band.colour)];

/**
 * What the guesses' colours mean (GAM-13): a bar of the touching colour and the bands, closer to
 * farther, with each boundary's distance under it, and the hidden country's colour.
 */
export default function HotColdLegend() {
  return (
    <Stack gap={6} role="group" aria-label="Legend" data-testid="hot-cold-legend">
      <Text size="sm">{HOT_COLD_LEGEND_CAPTION}</Text>
      <div aria-hidden className={classes.bar}>
        {COLOURS.map((colour) => (
          <div
            key={colour}
            className={classes.segment}
            data-swatch={colour}
            style={{ background: colour }}
          />
        ))}
      </div>
      {/* `touching` from the bar's start (centred, it is wider than its segment and would be cut off), then one label under each later boundary: 7 colours have 6, the first of which has no label. */}
      <div className={classes.labels}>
        <Text size="xs" c="dimmed" className={`${classes.label} ${classes.first}`}>
          {HOT_COLD_LEGEND_TOUCHING}
        </Text>
        {HOT_COLD_LEGEND_LABELS.map((label, i) =>
          i === HOT_COLD_LEGEND_LABELS.length - 1 ? (
            <Text key={label} size="xs" c="dimmed" className={`${classes.label} ${classes.last}`}>
              {label}
            </Text>
          ) : (
            <Text
              key={label}
              size="xs"
              c="dimmed"
              className={`${classes.label} ${classes.between}`}
              style={{ left: `${((i + 2) / COLOURS.length) * 100}%` }}
            >
              {label}
            </Text>
          ),
        )}
      </div>
      <Group gap={6} wrap="nowrap" align="flex-start">
        <ColorSwatch color={HOT_COLD_TARGET} size={14} radius={0} withShadow={false} mt={2} />
        <Text size="sm">{HOT_COLD_LEGEND_TARGET}</Text>
      </Group>
    </Stack>
  );
}
