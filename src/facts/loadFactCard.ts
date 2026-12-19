import { isNameItemId, itemKey, itemTier, regionCountryKey } from '../engine/curriculum';
import { loadCountries, loadRegions } from '../data/loaders';
import { factCardView, type FactCardView } from './factCardView';
import { loadCountryFacts, loadRegionFacts } from './loaders';

/**
 * The fact card of a `country:`, `region:` or `name:` item (a name item's is its country's), with
 * the item's display name from the place data. Null, without fetching, for any other tier, and null
 * for an id its facts file does not hold. Rejects when a file fails to load.
 */
export async function loadFactCard(itemId: string): Promise<FactCardView | null> {
  const key = itemKey(itemId);
  const tier = isNameItemId(itemId) ? 'country' : itemTier(itemId);
  if (tier === 'country') {
    const [facts, { countries }] = await Promise.all([loadCountryFacts(), loadCountries()]);
    const entry = facts.get(key);
    const country = countries.find((c) => c.id === key);
    return entry && country ? factCardView(entry, country.name) : null;
  }
  if (tier === 'region') {
    // A region id is `<country id>.<region>`.
    const countryId = regionCountryKey(key);
    const [facts, { regions }] = await Promise.all([
      loadRegionFacts(countryId),
      loadRegions(countryId),
    ]);
    const entry = facts.get(key);
    const region = regions.find((r) => r.id === key);
    return entry && region ? factCardView(entry, region.name) : null;
  }
  return null;
}
