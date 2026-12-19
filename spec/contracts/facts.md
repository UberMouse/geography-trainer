# Facts contracts (FCT)

`npm run build:facts` (`scripts/build-facts/`), the files it writes to `public/facts/`, and the
app code that loads and shows them (`src/facts/`).

## The build

### FCT-C01 Sources, cache and time limits
Up: FCT-09, FCT-12, FCT-15

| Name | Value | Lives in |
|---|---|---|
| Script | `npm run build:facts` = `scripts/slot.sh build-facts tsx scripts/build-facts/index.ts` | `package.json` |
| Place data read | `public/data/countries.topo.json` and `public/data/regions/<country id>.topo.json`, as committed | `scripts/build-facts/index.ts` |
| Natural Earth | the build-data cache and loader (DAT-C01): `loadNaturalEarth(<repo>/.cache/natural-earth)`, for the map units' `WIKIDATAID` and the admin-1 rows' `wikidataid` and label points | `scripts/build-facts/index.ts` |
| Wikidata query URL | `https://query.wikidata.org/sparql`, `POST`, form field `query`, `Accept: application/sparql-results+json` | `scripts/build-facts/wikidata.ts` `WIKIDATA_SPARQL_URL` |
| Items per query | 200 (`VALUES` lists are split into batches of this size) | `wikidata.ts` `WIKIDATA_BATCH` |
| Flag download URL | the licence answer's `imageinfo[0].thumburl` for the file, as given; it must be `https://` on `thumb.wikimedia.org` or `upload.wikimedia.org`, or the build fails naming it | `scripts/build-facts/flags.ts` |
| Commons licence URL | `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata\|url&iiurlwidth=<FLAG_WIDTH>&iiextmetadatafilter=LicenseShortName\|Artist&redirects=1&titles=File:<a>\|File:<b>…` | `flags.ts` `licenceUrl` |
| Files per licence request | 50 | `flags.ts` `LICENCE_BATCH` |
| Factbook archive | `factbook/factbook.json` on GitHub at commit `144d6977b2b01ac1cbd220de754c0a005616760b` (CC0; the CIA's final edition, data last updated January 2026) | `scripts/build-facts/factbook.ts` `FACTBOOK_COMMIT` |
| Factbook file list | `https://api.github.com/repos/factbook/factbook.json/git/trees/<commit>?recursive=1`; an entry is a path `<folder>/<gec>.json`, `<gec>` two lowercase letters | `factbook.ts` |
| Factbook file URL | `https://raw.githubusercontent.com/factbook/factbook.json/<commit>/<folder>/<gec>.json` | `factbook.ts` |
| User-Agent | `geography-trainer-build/1.0 (static site facts build)` on every request | `scripts/build-facts/http.ts` |
| Time limit | 60 000 ms per request, for the whole response | `http.ts` `FACTS_FETCH_TIMEOUT_MS` |
| Requests | one at a time, never in parallel | `http.ts` |
| Pause | at least 500 ms from the end of one request to a Wikimedia host (`query.wikidata.org`, `commons.wikimedia.org`, `thumb.wikimedia.org`, `upload.wikimedia.org`) to the start of the next one to any of them; a cache hit is no request | `http.ts` `WIKIMEDIA_PAUSE_MS` |
| Slow-down answers | an HTTP 429 or 503 is retried after its `Retry-After` seconds (30 s when it is missing or not a whole number; at most 300 s), up to 5 retries per URL; the answer after the last retry is treated as any other answer | `http.ts` `MAX_RETRIES` |
| Download cache | `<repo>/.cache/facts/`, gitignored: each Commons PNG and Factbook file by its URL's SHA-256, reused on a rerun; Wikidata answers are never cached | `http.ts` |
| Staging | `<repo>/.cache/facts-tmp-<pid>` (and `facts-old-<pid>` during the swap) | `scripts/build-facts/emit.ts` |

A non-2xx answer fails with `fetching <url>: HTTP <status>`; the limit fails with
`fetching <url>: no complete response within <s> s`.

### FCT-C02 The country and region tables
Up: FCT-10, FCT-11

A country whose `ne` list holds exactly one Natural Earth map unit takes that unit's `WIKIDATAID`,
unless `COUNTRY_WIKIDATA` lists it. Every other country must be in `COUNTRY_WIKIDATA`.

`COUNTRY_WIKIDATA` (`scripts/build-facts/tables.ts`):

| Country id | Item | | Country id | Item |
|---|---|---|---|---|
| `antigua-and-barbuda` | `Q781` | | `north-korea` | `Q423` |
| `ascension-island` | `Q46197` | | `norway` | `Q20` |
| `australia` | `Q408` | | `palestine` | `Q219060` |
| `belgium` | `Q31` | | `papua-new-guinea` | `Q691` |
| `bonaire` | `Q25396` | | `portugal` | `Q45` |
| `bosnia-and-herzegovina` | `Q225` | | `saba` | `Q25528` |
| `china` | `Q148` | | `saint-helena` | `Q34497` |
| `cyprus` | `Q229` | | `serbia` | `Q403` |
| `finland` | `Q33` | | `sint-eustatius` | `Q26180` |
| `france` | `Q142` | | `somalia` | `Q1045` |
| `georgia-country` | `Q230` | | `south-korea` | `Q884` |
| `iraq` | `Q796` | | `syria` | `Q858` |
| `kazakhstan` | `Q232` | | `tanzania` | `Q924` |
| `united-kingdom` | `Q145` | | `tristan-da-cunha` | `Q220982` |

A key that names no country in `countries.topo.json` fails the build.

A region in `REGION_WIKIDATA` takes the table's item, whatever its admin-1 rows say; every other
region is matched by its rows (FCT-C03). The table holds the regions whose rows mix levels (a
region's own row beside its parts, a county beside a unitary authority, a stray row of a
neighbouring country), whose label points fall outside them, or whose rows lead only to a
country's item or to an item another region also has (a division split off after Natural Earth's
row ids were set, whose row still carries its parent's id; a city beside the county around it),
each checked by hand against its item's territory. A table value of `none` gives the region no
item, whatever its rows say: a region that Wikidata has no item for and whose rows lead to a
wider one (an Irish county area without its city, whose row carries the whole traditional
county's id). A region of a former division takes the former division's item (Natural
Earth draws Morocco's pre-2015 regions and the Philippines' ARMM); `ukraine.crimea` takes the
Autonomous Republic of Crimea.

`REGION_WIKIDATA` (`scripts/build-facts/tables.ts`):

| Region id | Item |
|---|---|
| `afghanistan.daykundi` | `Q181220` |
| `afghanistan.panjshir` | `Q181235` |
| `afghanistan.parwan` | `Q188157` |
| `afghanistan.uruzgan` | `Q183028` |
| `angola.cuanza-norte` | `Q216834` |
| `angola.cuanza-sul` | `Q216998` |
| `australia.lord-howe-island` | `Q104784` |
| `austria.vorarlberg` | `Q38981` |
| `england.east` | `Q48006` |
| `england.east-midlands` | `Q47994` |
| `england.greater-london` | `Q23939248` |
| `england.north-east` | `Q47983` |
| `england.north-west` | `Q47967` |
| `england.south-east` | `Q48015` |
| `england.south-west` | `Q48026` |
| `england.west-midlands` | `Q48038` |
| `england.yorkshire-and-the-humber` | `Q48063` |
| `finland.brando` | `Q179706` |
| `finland.kumlinge` | `Q179726` |
| `finland.mariehamn` | `Q48329` |
| `france.ile-de-france` | `Q13917` |
| `hungary.zala` | `Q185374` |
| `india.andhra-pradesh` | `Q1159` |
| `india.jammu-and-kashmir` | `Q66278313` |
| `india.ladakh` | `Q200667` |
| `india.telangana` | `Q677037` |
| `iraq.al-muthannia` | `Q212761` |
| `iraq.al-qadisiyyah` | `Q62987` |
| `ireland.cork-city` | `Q36647` |
| `ireland.cork-county` | `none` |
| `ireland.galway-city` | `Q133862337` |
| `ireland.galway-county` | `none` |
| `ireland.limerick-city` | `Q133315` |
| `ireland.limerick-county` | `none` |
| `ireland.north-tipperary` | `Q1076424` |
| `ireland.south-tipperary` | `Q1076415` |
| `ireland.waterford-city` | `Q183551` |
| `ireland.waterford-county` | `none` |
| `italy.friuli-venezia-giulia` | `Q1250` |
| `italy.liguria` | `Q1256` |
| `italy.trentino-alto-adige` | `Q1237` |
| `morocco.laayoune-boujdour-sakia-el-hamra` | `Q818739` |
| `morocco.oriental` | `Q648160` |
| `papua-new-guinea.milne-bay` | `Q874962` |
| `peru.lima` | `Q211795` |
| `peru.lima-province` | `Q579240` |
| `philippines.autonomous-region-in-muslim-mindanao-armm` | `Q13708` |
| `philippines.central-visayas-region-vii` | `Q13669` |
| `philippines.davao-region-xi` | `Q13694` |
| `philippines.national-capital-region` | `Q13580` |
| `philippines.western-visayas-region-vi` | `Q13665` |
| `philippines.zamboanga-peninsula-region-ix` | `Q13682` |
| `portugal.castelo-branco` | `Q273529` |
| `portugal.guarda` | `Q273533` |
| `russia.altay` | `Q5942` |
| `russia.gorno-altay` | `Q5971` |
| `uganda.kiruhura` | `Q1318865` |
| `uganda.mbarara` | `Q1091595` |
| `ukraine.crimea` | `Q756294` |
| `ukraine.kiev` | `Q170036` |
| `ukraine.kiev-city` | `Q1899` |
| `yemen.amanat-al-asimah` | `Q32130189` |
| `yemen.sana-a` | `Q388291` |

A key that names no region in the committed region files fails the build.

A country's Factbook entry is the archive file whose `<gec>` is its item's FIPS 10-4 code (P901)
lower-cased, unless `FACTBOOK_CODE` lists it; a code with no file in the archive means no entry.

`FACTBOOK_CODE` (`tables.ts`): `denmark` → `da`, `saint-helena` → `sh`.

### FCT-C03 The Wikidata facts
Up: FCT-10, FCT-11, FCT-12

| Fact | Property | Kept for |
|---|---|---|
| capitals | `P36` capital | countries and regions |
| currencies | `P38` currency | countries |
| languages | `P37` official language | countries |
| flag | `P41` flag image (a Commons file name) | countries and regions |
| FIPS 10-4 code | `P901` | countries, to find the Factbook entry |
| located in | `P131` located in the administrative territorial entity | an admin-1 row's item, to match a region made of several rows |

A value is taken from the item's truthy statements (`wdt:`, the best rank) that have no `P582`
end time qualifier, as the English label of the value (`rdfs:label`, language `en`). A value with
no English label is dropped. Each list is de-duplicated and sorted by code unit.

A region not in `REGION_WIKIDATA` (FCT-C02) is matched by its rows. A region's rows are the Natural Earth admin-1 rows, of any country, whose label point
(`longitude`, `latitude`) lies inside the region's geometry as its committed region file gives it
(`areaContains`, DAT-C12), rows sharing a `wikidataid` counted once. One row: the region takes
its item, or none when the row has no `wikidataid` or its item is a country's. Several rows: it takes the item `X` such that
every row that has a `wikidataid` has `wdt:P131 X`, never one row's own item and never a country's
item (any country's, as FCT-C02 gives them). No row, no row with an id, or zero or several such
`X`, leaves the region with no item (FCT-10). Then, among the regions matched by their rows, an
item that a row match gives to more than one region, or that `REGION_WIKIDATA` already gives to a
region, is taken by none of them: each is left with no item, reported as sharing it (FCT-10).
`REGION_WIKIDATA`'s own items (its values other than `none`) are distinct. A country unit whose
`WIKIDATAID` is empty counts as having no item. The SPARQL text is the build's own. Lives in
`scripts/build-facts/wikidata.ts` and `scripts/build-facts/match.ts`.

### FCT-C04 The Factbook facts
Up: FCT-11

| Fact | Factbook field |
|---|---|
| `industries` | `Economy` → `Industries` → `text` |
| `exports` | `Economy` → `Exports - commodities` → `text` |
| `resources` | `Geography` → `Natural resources` → `text` |

`plainText(html)`: tags removed, the entities `&amp;` `&lt;` `&gt;` `&quot;` `&#39;` `&nbsp;`
decoded, runs of whitespace collapsed to one space, trimmed. A field that is missing or plain-texts
to the empty string is `null`. Lives in `scripts/build-facts/factbook.ts`.

### FCT-C05 Flags
Up: FCT-12, FCT-13

| Name | Value | Lives in |
|---|---|---|
| `FLAG_WIDTH` | 250 px, one of Commons' standard thumbnail widths (it serves another width rounded up to the next standard one); Commons renders the PNG | `flags.ts` |
| Allowed licences | Commons `LicenseShortName`, trimmed, matching (case-insensitive) `^Public domain$`, `^CC0( 1\.0)?$`, `^CC BY( \d(\.\d)?)?$` or `^CC BY-SA( \d(\.\d)?)?$` | `flags.ts` `ALLOWED_LICENCE` |
| Per-flag limit | 100 000 bytes | `scripts/build-facts/validate.ts` `MAX_FLAG_BYTES` |
| All flags limit | 25 000 000 bytes | `validate.ts` `MAX_FLAGS_BYTES` |

A flag's file is `flags/<id>.png`, `<id>` the country or region id. A 2xx answer whose
`Content-Type` is not `image/png` fails the build, as an HTTP error does (FCT-15). A file for which
Commons gives no `imageinfo` or no `LicenseShortName` has an unknown licence (FCT-12); one with a licence but no `thumburl` is left out the same way, as having no flag to fetch, and so is one whose file name does not end in `.svg` or `.png` (any case), without fetching it: Commons renders a thumbnail in its source's own format, so a GIF or JPEG source gives no PNG. Its `artist` is Commons'
`Artist` value through `plainText` (FCT-C04), or `null` when that is empty. A file at a limit
passes; one byte over fails.

### FCT-C06 The facts directory
Up: FCT-09, FCT-13, FCT-14, FCT-16

```
public/facts/
  countries.json
  regions/<country id>.json    one per regions-tier country
  flags/<id>.png
  flags.json
  manifest.json
  SOURCE.md
```

Nothing else is written; a build replaces the whole directory. JSON files are compact
(`JSON.stringify`, no spaces) with a final newline, except `manifest.json`, indented by 2 spaces.

`countries.json`: an array, one entry per country, sorted by `id`:

```json
{
  "id": "france",
  "wikidata": "Q142",
  "flag": "flags/france.png",
  "capitals": ["Paris"],
  "currencies": ["CFP franc", "euro"],
  "languages": ["French"],
  "industries": "machinery, chemicals, automobiles, …",
  "exports": "aircraft, cars, packaged medicine, gas turbines, vehicle parts/accessories (2023)",
  "resources": "metropolitan France: coal, iron ore, …"
}
```

`regions/<country id>.json`: an array, one entry per region of the country's region file, sorted
by `id`: `{ "id", "wikidata", "flag", "capitals" }`. A region with no item has `wikidata: null`,
`flag: null` and `capitals: []`.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | the country or region id in `public/data/` |
| `wikidata` | string \| null | the item, `Q` and digits; `null` only for a region |
| `flag` | string \| null | the flag's path under `public/facts/` |
| `capitals`, `currencies`, `languages` | string[] | FCT-C03; possibly empty |
| `industries`, `exports`, `resources` | string \| null | FCT-C04 |

The keys appear in those orders, and no others.

`flags.json`: an array, one entry per flag file, sorted by `file`:
`{ "file": "flags/france.png", "name": "France", "commons": "Flag of France.svg", "licence": "Public domain", "artist": null }`,
`name` being the country's display name (STO-C10) or the region's name followed by `, <country display name>`.

`manifest.json`: `{ "builtAt", "factbookCommit", "counts": { "countries", "regions", "regionsWithoutItem", "flags", "withFactbook" }, "regionsWithoutItem": [{ "id", "reason" }], "flagsLeftOut": [{ "id", "commons", "licence" }], "withoutFactbook": [ids] }`, lists sorted by id.

`SOURCE.md`: `# Facts source`, a line saying it is generated by `npm run build:facts` and not
edited by hand, then `Built:` and `Factbook archive:` lines, then the credit lines
`Facts: Wikidata (CC0)`, `Flags: Wikimedia Commons (see flags.json for each file's licence and
author)` and `Economy and resources: CIA World Factbook, final edition (public domain)`, then
`## Counts` with the manifest's counts.

### FCT-C07 Validation
Up: FCT-13, FCT-18

`validateFacts(files, data)` (`validate.ts`) takes the facts directory's files and the place data's
country and region ids, and returns one line per problem, empty when consistent; it reads only
local files, so it runs offline. `validateFactsDir(factsDir, dataDir)` reads both directories and
fails on a missing one.

`publishFacts(dir, stagingParent, files, validate)` (`emit.ts`) writes to staging, validates
there, and swaps the directory in only when validation returns nothing, as `publishData` does
(DAT-24).

## The app

### FCT-C08 Loading facts
Up: FCT-06, FCT-07, SCR-27

`src/facts/loaders.ts`, through the fetch cache (STO-C11):

| Loader | File | Returns |
|---|---|---|
| `loadCountryFacts()` | `facts/countries.json` | `ReadonlyMap<countryId, CountryFacts>` |
| `loadRegionFacts(countryId)` | `facts/regions/<countryId>.json` | `ReadonlyMap<regionId, RegionFacts>` |
| `loadFlagCredits()` | `facts/flags.json` | `FlagCredit[]` as stored, for the Credits page (SCR-27) |
| `flagSrc(flag)` | – | `dataUrl('facts/' + flag)` |

Each caches its result with `once('facts:countries', …)`, `once('facts:regions:<countryId>', …)` and
`once('facts:flags', …)`;
a rejected load is dropped from the cache, so the next card tries again. Keys are the plain data
ids (`france`, `france.alsace`), not item ids.

### FCT-C09 The card
Up: FCT-01, FCT-02, FCT-03, FCT-04, FCT-05, FCT-08

`factCardView(facts, name) → FactCardView | null` (`src/facts/factCardView.ts`, pure), for a
country's or region's facts and its display name:

```ts
interface FactCardView {
  name: string;
  flag: string | null;           // the src, flagSrc(facts.flag)
  lines: { label: string; value: string }[];      // capitals, currencies, languages, industries, exports, resources, in that order
  source: string;
}
```

A line is left out when its fact is empty (`[]` or `null`). It returns `null` when there is no
flag and no line. `name` is the display name from the loaded place data: `Country.name`
(STO-C10), or a region's `name`. A value list joins with `, `.

| Line | Label for one | Label for several |
|---|---|---|
| capitals | `Capital` | `Capitals` |
| currencies | `Currency` | `Currencies` |
| languages | `Language` | `Languages` |
| industries | `Industries` | |
| exports | `Top exports` | |
| resources | `Natural resources` | |

| Constant | Value |
|---|---|
| `SOURCE_WIKIDATA` | `Facts from Wikidata` |
| `SOURCE_WITH_FACTBOOK` | `Facts from Wikidata and the CIA World Factbook (final edition, 2026)` |

`source` is `SOURCE_WITH_FACTBOOK` when an industries, exports or resources line is shown, else
`SOURCE_WIKIDATA`.

`<FactCard itemId>` (`src/facts/FactCard.tsx`) takes a `country:`, `region:` or `name:` item id
(a name item shows its country's card) and renders nothing for any other tier, or for an id
missing from its facts file. It loads the facts,
renders nothing until they load and nothing on a failed load, then renders the view: the flag
(`alt` "Flag of <name>", width 72 px, hidden if it fails to load), the name, `lines` as a
definition list, and `source`. The exercise reveal (EXR-C07) renders it as its last part, after
Next and any note; the games, which ask only places or do not use the exercise reveal, show none.
The drill-down page renders it under its title.
