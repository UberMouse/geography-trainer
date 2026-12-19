/**
 * Reads the spec's markdown into entries: one per heading that starts with an ID.
 *
 * Tiers, by file and ID shape (see spec/README.md):
 * - L0 `spec/00-product.md`, IDs `PRD-01`
 * - L1 `spec/features/*.md`, IDs `SES-03`
 * - L2 `spec/contracts/*.md`, IDs `SES-C03`
 */

export type Tier = 0 | 1 | 2;

export const VERIFIED_KINDS = ['manual', 'typecheck', 'lint', 'build:data'] as const;
export type VerifiedKind = (typeof VERIFIED_KINDS)[number];

export interface SpecEntry {
  id: string;
  tier: Tier;
  title: string;
  file: string;
  line: number;
  /** IDs one tier up that this entry refines (`Up:` line). */
  up: string[];
  /** Set when the entry is checked by something other than a tagged test (`Verified:` line). */
  verified?: { kind: string; reason: string };
  /** Whether the entry's body holds a ```gherkin block with a Scenario in it. */
  hasScenario: boolean;
  /**
   * The line of the first text after the entry's first gherkin block, outside any gherkin block
   * (anything but blank lines, up to the entry's end); set only when there is such text.
   */
  proseAfterScenarios?: number;
}

/** A spec file's prefix, read from the first word inside the brackets of its first `# ` heading. */
export interface SpecFileTitle {
  file: string;
  /** The line of the first `# ` heading (1 when there is none). */
  line: number;
  /** The prefix, or null when the heading has no brackets (or the file no heading). */
  prefix: string | null;
}

/** The IDs `## Retired IDs` lists in a README, each with its line. */
export interface RetiredId {
  id: string;
  file: string;
  line: number;
}

/** An ID anywhere: an area of 2–4 capitals, a dash, an optional C (contract), 2–3 digits. */
export const ID_SOURCE = '[A-Z]{2,4}-C?\\d{2,3}';
const HEADING = new RegExp(`^#{2,4}\\s+(${ID_SOURCE})\\b[\\s:.—-]*(.*)$`);
const ID_IN_TEXT = new RegExp(`\\b${ID_SOURCE}\\b`, 'g');

/** The tier an ID's shape claims: PRD-nn is L0, AREA-Cnn is L2, AREA-nn is L1. */
export function tierOfId(id: string): Tier {
  if (id.startsWith('PRD-')) return 0;
  return /-C\d/.test(id) ? 2 : 1;
}

/** The tier a spec file holds, by its path relative to the repo root; null for other files. */
export function tierOfFile(file: string): Tier | null {
  if (file === 'spec/00-product.md') return 0;
  if (/^spec\/features\/[^/]+\.md$/.test(file)) return 1;
  if (/^spec\/contracts\/[^/]+\.md$/.test(file)) return 2;
  return null;
}

/** An open code fence: its marker (``` or ~~~, at its length) and info string. */
export interface Fence {
  marker: string;
  lang: string;
}

/**
 * One line of fence tracking, shared by every parser here. Outside a fence, a run of three or more
 * backticks or tildes opens one. Inside, only a bare run of the same character, at least as long,
 * closes it; any other line (a nested fence included) is the fence's content.
 */
export function stepFence(
  fence: Fence | null,
  line: string,
): { fence: Fence | null; opened?: Fence; closed?: Fence } {
  if (fence) {
    const close = /^\s*(`{3,}|~{3,})$/.exec(line);
    if (close && close[1]![0] === fence.marker[0] && close[1]!.length >= fence.marker.length)
      return { fence: null, closed: fence };
    return { fence };
  }
  const open = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(line);
  if (!open) return { fence: null };
  const opened = { marker: open[1]!, lang: open[2] ?? '' };
  return { fence: opened, opened };
}

/** The prefix a spec file's first `# ` heading names: `SES` in `# Session (SES)` (TLG-C05). */
export function parseFileTitle(file: string, text: string): SpecFileTitle {
  let fence: Fence | null = null;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trimEnd();
    const step = stepFence(fence, line);
    const inside = fence !== null || step.opened !== undefined;
    fence = step.fence;
    if (inside || !/^#\s/.test(line)) continue;
    const word = /\(\s*([^\s)]+)/.exec(line);
    return { file, line: i + 1, prefix: word ? word[1]! : null };
  }
  return { file, line: 1, prefix: null };
}

/** The list items under the `## Retired IDs` heading of a README, each starting with an ID in backticks. */
export function parseRetiredIds(file: string, text: string): RetiredId[] {
  const retired: RetiredId[] = [];
  let inSection = false;
  let fence: Fence | null = null;
  text.split('\n').forEach((raw, i) => {
    const line = raw.trimEnd();
    const step = stepFence(fence, line);
    const inside = fence !== null || step.opened !== undefined;
    fence = step.fence;
    if (inside) return;
    if (/^##\s/.test(line)) inSection = /^##\s+Retired IDs\s*$/.test(line);
    else if (inSection) {
      const m = new RegExp(`^\\s*[-*]\\s+\`(${ID_SOURCE})\``).exec(line);
      if (m) retired.push({ id: m[1]!, file, line: i + 1 });
    }
  });
  return retired;
}

export function parseSpecFile(file: string, text: string, tier: Tier): SpecEntry[] {
  const entries: SpecEntry[] = [];
  const lines = text.split('\n');
  let current: SpecEntry | null = null;
  /** The heading level (number of #) of the current entry. */
  let currentLevel = 0;
  let fence: Fence | null = null;
  let fenceHasScenario = false;
  /** Whether the current entry's first gherkin block has closed. */
  let blockDone = false;
  const prose = (line: number) => {
    if (current && blockDone && current.proseAfterScenarios === undefined)
      current.proseAfterScenarios = line;
  };

  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    const inFence = fence;
    const step = stepFence(fence, line);
    fence = step.fence;
    if (inFence) {
      if (step.closed) {
        if (current && inFence.lang === 'gherkin' && fenceHasScenario) current.hasScenario = true;
        if (current && inFence.lang === 'gherkin') blockDone = true;
      } else if (/^\s*Scenario( Outline)?:/.test(line)) fenceHasScenario = true;
      return;
    }
    if (step.opened) {
      if (step.opened.lang !== 'gherkin') prose(i + 1);
      fenceHasScenario = false;
      return;
    }
    const heading = /^(#{1,6})\s/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const m = HEADING.exec(line);
      if (m) {
        current = {
          id: m[1]!,
          tier,
          title: (m[2] ?? '').trim(),
          file,
          line: i + 1,
          up: [],
          hasScenario: false,
        };
        currentLevel = level;
        blockDone = false;
        entries.push(current);
      } else if (level <= currentLevel) {
        // A heading at the entry's level or above ends it; a deeper one (#### Notes) is inside it.
        current = null;
        currentLevel = 0;
      } else prose(i + 1);
      return;
    }
    if (!current) return;
    if (line.trim()) prose(i + 1);
    const up = /^\s*Up:\s*(.*)$/.exec(line);
    if (up) {
      current.up.push(...(up[1]!.match(ID_IN_TEXT) ?? []));
      return;
    }
    // The kind is a word, or two joined by a colon (build:data); a colon after it is a separator.
    const verified = /^\s*Verified:\s*([a-z]+(?::[a-z]+)?)\s*(?:[—–-]+|:)?\s*(.*)$/.exec(line);
    if (verified) current.verified = { kind: verified[1]!, reason: verified[2]!.trim() };
  });
  return entries;
}
