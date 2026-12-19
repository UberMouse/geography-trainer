// The CIA World Factbook's final edition, from the factbook/factbook.json archive at a pinned commit.
import type { FactsHttp } from './http';

export const FACTBOOK_COMMIT = '144d6977b2b01ac1cbd220de754c0a005616760b';
export const FACTBOOK_TREE_URL = `https://api.github.com/repos/factbook/factbook.json/git/trees/${FACTBOOK_COMMIT}?recursive=1`;

export function factbookFileUrl(path: string): string {
  return `https://raw.githubusercontent.com/factbook/factbook.json/${FACTBOOK_COMMIT}/${path}`;
}

/** The archive's country files by their two-letter code: `<folder>/<gec>.json`. */
export function factbookFiles(tree: unknown): Map<string, string> {
  const answer = tree as { truncated?: boolean; tree?: Array<{ path: string; type: string }> };
  if (!Array.isArray(answer.tree)) throw new Error('Factbook file list has no tree');
  if (answer.truncated) throw new Error('Factbook file list is truncated');
  const files = new Map<string, string>();
  for (const { path, type } of answer.tree) {
    const match = type === 'blob' ? /^[^/]+\/([a-z]{2})\.json$/.exec(path) : null;
    if (match) files.set(match[1]!, path);
  }
  return files;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/** Tags removed, the common entities decoded, whitespace collapsed and trimmed. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, ' ')
    .trim();
}

export interface FactbookFacts {
  industries: string | null;
  exports: string | null;
  resources: string | null;
}

/** The three fields of a Factbook entry, as plain text; `null` when missing or empty. */
export function factbookFacts(entry: unknown): FactbookFacts {
  const field = (section: string, name: string): string | null => {
    const text = (entry as Record<string, Record<string, { text?: unknown }> | undefined>)[
      section
    ]?.[name]?.text;
    return typeof text === 'string' ? plainText(text) || null : null;
  };
  return {
    industries: field('Economy', 'Industries'),
    exports: field('Economy', 'Exports - commodities'),
    resources: field('Geography', 'Natural resources'),
  };
}

/** Each entry's facts by Factbook code, for the codes the archive has a file for. */
export async function fetchFactbook(
  http: FactsHttp,
  codes: Iterable<string>,
): Promise<Map<string, FactbookFacts>> {
  const files = factbookFiles(await http.getJson(FACTBOOK_TREE_URL));
  const facts = new Map<string, FactbookFacts>();
  for (const code of [...new Set(codes)].sort()) {
    const path = files.get(code);
    if (!path) continue;
    const body = await http.getCached(factbookFileUrl(path));
    facts.set(code, factbookFacts(JSON.parse(body.toString('utf8'))));
  }
  return facts;
}
