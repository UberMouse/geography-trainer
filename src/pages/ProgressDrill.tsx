import { Anchor, List, Stack, Text, Title } from '@mantine/core';
import { Fragment, useEffect, useMemo, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  countryItemId,
  itemState,
  masteredCountryCount,
  placeItemId,
  regionItemId,
  unlockedBy,
  type Curriculum,
} from '../engine/curriculum';
import { usePageTitle } from '../components/usePageTitle';
import FactCard from '../facts/FactCard';
import { loadRegions, type RegionsData } from '../data/loaders';
import { moveCamera, useGlobe } from '../maps/globeContext';
import {
  childRows,
  noChildrenText,
  drillGlobe,
  resolveDrillRoute,
  sortOffMap,
  type DrillRoute,
} from './drillView';
import Status from './LoadStatus';
import { NOT_FOUND_TEXT, WORLD_LOAD_FAILURE } from './messages';
import { drillCamera, drillMode } from './progressGlobe';
import { PROGRESS_COLOURS, STATE_LABELS, itemLook } from './progressView';
import { showsTestOutLink, testOutLabel, testOutPath } from './testOutView';
import { useLoaded } from '../components/useLoaded';
import { loadWorldData, type WorldData } from './worldData';

/** `/progress/:country` and `/progress/:country/:region` (a full `<country>.<region>` id). */
export default function ProgressDrill() {
  usePageTitle('Progress');
  const { country = '', region } = useParams();
  const [data, reload] = useLoaded('progress-drill', loadWorldData);
  return (
    <Status state={data} retry={reload} failure={WORLD_LOAD_FAILURE}>
      {(loaded) => <Resolved data={loaded} countryId={country} regionId={region} />}
    </Status>
  );
}

function Resolved({
  data,
  countryId,
  regionId,
}: {
  data: WorldData;
  countryId: string;
  regionId: string | undefined;
}) {
  const { curriculum } = data;
  const route = useMemo(
    () => resolveDrillRoute(curriculum, data.countries.countries, countryId, regionId),
    [curriculum, data.countries.countries, countryId, regionId],
  );
  if (route.kind === 'not-found') {
    return <NotFound back={route.back} />;
  }
  // Only a regions-tier country has a topology to fetch, and only a resolved route gets here.
  const needsRegions = route.kind === 'region' || route.hasRegions;
  return needsRegions ? (
    <WithRegions countryId={route.countryId}>
      {(regions) => <Drill data={data} curriculum={curriculum} route={route} regions={regions} />}
    </WithRegions>
  ) : (
    <Drill data={data} curriculum={curriculum} route={route} regions={null} />
  );
}

function NotFound({ back }: { back: string }) {
  usePageTitle('Not found');
  return (
    <Stack align="flex-start">
      <Title order={1}>Not found</Title>
      <Text>{NOT_FOUND_TEXT}</Text>
      <Anchor component={Link} to={back}>
        {back === '/progress' ? 'Back to the world' : 'Back to the country'}
      </Anchor>
    </Stack>
  );
}

function WithRegions({
  countryId,
  children,
}: {
  countryId: string;
  children: (regions: RegionsData) => ReactNode;
}) {
  const [regions, reload] = useLoaded(`regions:${countryId}`, () => loadRegions(countryId));
  return (
    <Status state={regions} retry={reload} failure={WORLD_LOAD_FAILURE}>
      {children}
    </Status>
  );
}

function Drill({
  data,
  curriculum,
  route,
  regions,
}: {
  data: WorldData;
  curriculum: Curriculum;
  route: Exclude<DrillRoute, { kind: 'not-found' }>;
  regions: RegionsData | null;
}) {
  const navigate = useNavigate();
  const { countryId } = route;
  const country = data.countries.countries.find((c) => c.id === countryId)!;
  const itemId = route.kind === 'region' ? regionItemId(route.regionId) : countryItemId(countryId);

  const names = useMemo(() => {
    const out = new Map<string, string>();
    for (const c of data.countries.countries) out.set(countryItemId(c.id), c.name);
    for (const r of regions?.regions ?? []) out.set(regionItemId(r.id), r.name);
    for (const p of data.places) out.set(placeItemId(p.id), p.name);
    return out;
  }, [data.countries, data.places, regions]);

  const routeKind = route.kind;
  const regionId = route.kind === 'region' ? route.regionId : null;
  const outline = data.countries.features.find((f) => f.id === countryId)!;
  const { features, dots, offMap } = useMemo(
    () =>
      drillGlobe({
        places: data.places,
        countryId,
        outline,
        regions,
        route: routeKind === 'region' ? { kind: 'region', regionId: regionId! } : { kind: 'country' },
      }),
    [data.places, outline, regions, routeKind, regionId, countryId],
  );

  // Every region is a curriculum item (one with no places too), so each is filled and a link; a
  // feature that is not one stays unfilled. A place's dot is its state's own colour (a mastered
  // place `mastered`, not `complete`).
  const progress = data.progress;
  const mode = useMemo(() => {
    const masteredCountries = masteredCountryCount(curriculum, progress);
    return drillMode(
      features,
      (id) =>
        regions && curriculum.items.has(regionItemId(id))
          ? itemLook(curriculum, progress, regionItemId(id), masteredCountries).fill
          : null,
      dots,
      (id) =>
        curriculum.items.has(placeItemId(id))
          ? PROGRESS_COLOURS[itemState(curriculum, progress, placeItemId(id), masteredCountries)]
          : null,
    );
  }, [features, dots, regions, curriculum, progress]);
  const regionBase = `/progress/${countryId}`;
  const selects = route.kind === 'country' && regions !== null;
  const camera = useGlobe({
    mode,
    onSelect: selects
      ? (id) => {
          if (id !== null && curriculum.items.has(regionItemId(id))) void navigate(`${regionBase}/${id}`);
        }
      : undefined,
  });
  const shownRegion = route.kind === 'region' ? features[0] : undefined;
  useEffect(() => {
    moveCamera(camera, drillCamera(outline, shownRegion));
  }, [camera, outline, shownRegion]);

  const rows = childRows(curriculum, data.progress, itemId, names);
  const self = itemLook(curriculum, data.progress, itemId);
  const name = names.get(itemId) ?? itemId;
  usePageTitle(name);
  const isRegion = route.kind === 'region';
  const testOutTier = showsTestOutLink(curriculum, data.progress, data.finishedTests, itemId)
    ? (`${unlockedBy(curriculum, itemId)!.tier}s` as const)
    : null;

  return (
    <Stack align="flex-start">
      {isRegion ? (
        <Anchor component={Link} to={regionBase}>
          Back to {country.name}
        </Anchor>
      ) : (
        <Anchor component={Link} to="/progress">
          Back to the world
        </Anchor>
      )}
      <Title order={1}>
        {name} <span data-testid="drill-state">({STATE_LABELS[self.state]})</span>
      </Title>
      <FactCard itemId={itemId} />
      {testOutTier && (
        <Anchor component={Link} to={testOutPath(itemId)}>
          {testOutLabel(name, testOutTier)}
        </Anchor>
      )}
      {offMap.length > 0 && (
        <Text data-testid="off-map">
          Not on this map:{' '}
          {sortOffMap(offMap).map((e, i) => (
            <Fragment key={e.id}>
              {i > 0 && ', '}
              {e.isRegion && curriculum.items.has(regionItemId(e.id)) ? (
                <Anchor component={Link} to={`${regionBase}/${e.id}`}>
                  {e.name}
                </Anchor>
              ) : (
                e.name
              )}
            </Fragment>
          ))}
        </Text>
      )}
      {rows.length === 0 ? (
        <Text>{noChildrenText(isRegion ? 'region' : 'country')}</Text>
      ) : (
        <List listStyleType="none" spacing={2} data-testid="drill-list">
          {rows.map((row) => (
            <List.Item key={row.itemId} data-item-id={row.itemId} data-state={row.state}>
              {row.href ? (
                <Anchor component={Link} to={row.href}>
                  {row.name}
                </Anchor>
              ) : (
                row.name
              )}
              : {row.stateLabel}
              {row.unlockText && ` (${row.unlockText})`}
            </List.Item>
          ))}
        </List>
      )}
    </Stack>
  );
}
