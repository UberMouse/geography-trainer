// Small predicates for the globe's hover reporting (GLB-C11 step 4), kept out of Globe.tsx so
// they are tested without a browser.

/** What the shown settings say about hover: whose they are and whether they listen. */
export interface HoverSettings {
  hovering: boolean;
  owner: string | undefined;
}

/**
 * Whether what was last reported is stale as the shown settings go from `prev` to `next`: they stop
 * listening for hover, or another caller's replace them. The same caller's new mode or markers
 * do not make it stale.
 */
export function hoverStale(prev: HoverSettings, next: HoverSettings): boolean {
  return !next.hovering || prev.owner !== next.owner;
}

/**
 * Whether a `mouseout` from the map leaves the globe: not when the pointer went to something
 * inside the canvas container, such as a name marker.
 */
export function leavesGlobe(
  container: Pick<Node, 'contains'>,
  relatedTarget: EventTarget | null,
): boolean {
  return !(relatedTarget !== null && container.contains(relatedTarget as Node));
}
