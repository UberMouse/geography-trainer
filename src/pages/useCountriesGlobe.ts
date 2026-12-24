import { regionItemId } from '../engine/curriculum';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { moveCamera, useGlobe } from '../maps/globeContext';
import { countriesMode, worldProgressFeatures } from './progressGlobe';
import { itemLook, lookOrLocked, type CountryLook } from './progressView';
import type { WorldData } from './worldData';

/**
 * Home's and Progress's globe: every country filled by its look, a tap on one opening its
 * drill-down page. The camera goes to the whole world once the page has loaded its data.
 */
export function useCountriesGlobe(data: WorldData, looks: ReadonlyMap<string, CountryLook>) {
  const navigate = useNavigate();
  const features = useMemo(() => worldProgressFeatures(data.countries.features), [data.countries]);
  const mode = useMemo(
    () =>
      countriesMode(features, (id) =>
        data.curriculum.items.has(regionItemId(id))
          ? itemLook(data.curriculum, data.progress, regionItemId(id))
          : lookOrLocked(looks)(id),
      ),
    [features, data.curriculum, data.progress, looks],
  );
  const camera = useGlobe({
    mode,
    onSelect: (id) => {
      if (id === null) return;
      void navigate(
        id.includes('.') ? '/progress/' + id.split('.')[0] + '/' + id : '/progress/' + id,
      );
    },
  });
  useEffect(() => {
    moveCamera(camera, { kind: 'world' });
  }, [camera]);
}
