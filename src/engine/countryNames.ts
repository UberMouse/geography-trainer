/** Matching a typed country name to a country (EXR-26, EXR-C10). Pure: no DOM, storage or maps. */

export type NameMatch =
  | { kind: 'empty' }
  | { kind: 'exact'; countryId: string }
  | { kind: 'suggest'; countryIds: string[] }
  | { kind: 'none' };

/** The most countries a near miss offers back (EXR-C10). */
export const MATCH_MAX_SUGGESTIONS = 3;

/** Other names a country is commonly called, keyed by country item id (EXR-C10). */
export const COUNTRY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'country:united-states': ['USA', 'US', 'America', 'United States of America'],
  'country:united-kingdom': ['UK'],
  'country:cote-d-ivoire': ['Ivory Coast'],
  'country:czechia': ['Czech Republic'],
  'country:turkiye': ['Turkey'],
  'country:eswatini': ['Swaziland'],
  'country:timor-leste': ['East Timor'],
  'country:myanmar': ['Burma'],
  'country:naoero': ['Nauru'],
  'country:democratic-republic-of-the-congo': ['DRC', 'DR Congo', 'Congo-Kinshasa'],
  'country:republic-of-the-congo': ['Congo-Brazzaville'],
  'country:cape-verde': ['Cabo Verde'],
  'country:north-macedonia': ['Macedonia'],
  'country:federated-states-of-micronesia': ['Micronesia'],
  'country:vatican-city': ['Vatican', 'Holy See'],
  'country:united-arab-emirates': ['UAE'],
  'country:bosnia-and-herzegovina': ['Bosnia'],
  'country:south-korea': ['Republic of Korea'],
  'country:north-korea': ['DPRK'],
  'country:netherlands': ['Holland'],
  'country:turks-and-caicos': ['Turks and Caicos Islands'],
  'country:us-virgin-islands': ['United States Virgin Islands'],
  'country:falkland-islands': ['Falklands'],
  'country:south-georgia': ['South Georgia and the South Sandwich Islands'],
  'country:pitcairn-islands': ['Pitcairn'],
  'country:midway-atoll': ['Midway'],
  'country:northern-mariana-islands': ['Northern Marianas'],
  'country:russia': ['Russian Federation'],
  'country:vietnam': ['Viet Nam'],
  'country:laos': ['Lao'],
  'country:palestine': ['State of Palestine'],
  'country:sao-tome-and-principe': ['Sao Tome'],
};

/** Names two countries share, which are never taken as either: their countries are offered back (EXR-C10). */
export const SHARED_NAMES: Readonly<Record<string, readonly string[]>> = {
  Congo: ['country:democratic-republic-of-the-congo', 'country:republic-of-the-congo'],
  Korea: ['country:north-korea', 'country:south-korea'],
  'Virgin Islands': ['country:british-virgin-islands', 'country:us-virgin-islands'],
};

/** Lower case, no accents or punctuation, "&" as "and", "St" as "Saint", no leading "the". */
export function normalizeName(s: string): string {
  const words = s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’ʼ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(' ')
    .filter(Boolean);
  if (words[0] === 'the') words.shift();
  return words.map((w) => (w === 'st' ? 'saint' : w)).join(' ');
}

/** Optimal string alignment distance: insertions, deletions, substitutions, adjacent transpositions. */
function osaDistance(a: string, b: string): number {
  const w = b.length + 1;
  const d = new Array<number>((a.length + 1) * w).fill(0);
  const at = (i: number, j: number) => d[i * w + j] ?? 0;
  for (let i = 0; i <= a.length; i++) d[i * w] = i;
  for (let j = 0; j <= b.length; j++) d[j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        best = Math.min(best, at(i - 2, j - 2) + 1);
      d[i * w + j] = best;
    }
  }
  return at(a.length, b.length);
}

/** A country's normalized forms: its name, its name without a trailing bracket, and its aliases. */
function formsOf(id: string, name: string): Set<string> {
  const forms = new Set([
    normalizeName(name),
    normalizeName(name.replace(/\s*\([^()]*\)\s*$/, '')),
  ]);
  for (const alias of COUNTRY_ALIASES[id] ?? []) forms.add(normalizeName(alias));
  forms.delete('');
  return forms;
}

/**
 * What a typed name means: nothing, one country exactly, the countries a shared name (`SHARED_NAMES`)
 * names, up to `MATCH_MAX_SUGGESTIONS` nearby countries to offer back, or nothing. Throws when two countries share an exact form.
 */
export function matchCountryName(
  text: string,
  countries: readonly { id: string; name: string }[],
): NameMatch {
  const owner = new Map<string, string>();
  const forms = countries.map((c) => {
    const own = formsOf(c.id, c.name);
    for (const form of own) {
      const other = owner.get(form);
      if (other !== undefined && other !== c.id) {
        throw new Error(`Countries "${other}" and "${c.id}" share the name form "${form}"`);
      }
      owner.set(form, c.id);
    }
    return own;
  });

  if (text.trim() === '') return { kind: 'empty' };
  const typed = normalizeName(text);
  for (const [name, ids] of Object.entries(SHARED_NAMES)) {
    if (normalizeName(name) !== typed) continue;
    const named = countries
      .filter((c) => ids.includes(c.id))
      .sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
    if (named.length > 0) return { kind: 'suggest', countryIds: named.map((c) => c.id) };
  }
  const exact = owner.get(typed);
  if (exact !== undefined) return { kind: 'exact', countryId: exact };

  const allowed = typed.length < 4 ? 0 : typed.length < 8 ? 1 : 2;
  let best = Infinity;
  let nearest: { id: string; name: string }[] = [];
  countries.forEach((c, i) => {
    let distance = Infinity;
    for (const form of forms[i] ?? []) distance = Math.min(distance, osaDistance(typed, form));
    if (distance < best) {
      best = distance;
      nearest = [c];
    } else if (distance === best) nearest.push(c);
  });
  if (best > allowed) return { kind: 'none' };
  nearest.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  return { kind: 'suggest', countryIds: nearest.slice(0, MATCH_MAX_SUGGESTIONS).map((c) => c.id) };
}
