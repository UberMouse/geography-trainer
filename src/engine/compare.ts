/** Orders two strings by code unit, the engine's tie-break for ids. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
