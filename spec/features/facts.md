# Facts (FCT)

Facts about each country and region: its flag, capital, currency and languages, and a
country's industries, exports and natural resources. They are shown, never asked: nothing about
them is scheduled, saved or exported. `npm run build:facts` gathers them from Wikidata, Wikimedia
Commons and the CIA World Factbook's final edition into `public/facts/`, which is committed; the
site never contacts those sources. The file formats and constants are in `contracts/facts.md`.

## The fact card

### FCT-01 The reveal shows the item's fact card
Up: PRD-22

*Why:* the card names the item and shows its flag, so it waits for the answer, as the name on the
globe does (EXR-08).

```gherkin
Scenario Outline: a card after the answer
  Given a <tier> question answered in <where>
  When the reveal shows
  Then the fact card of the item the question was about shows under Next
    And it is the same card whether the answer was right or wrong
  Examples:
    | tier                | where                            |
    | country, any rung | a session          |
    | region, any rung  | a session          |
    | country name      | a session          |
    | country           | the placement test |
    | region            | a test-out         |

Scenario: a place question
  Given a place question answered
  Then the reveal shows no fact card

Scenario: before the answer
  Given a country or region question not yet answered
  Then no fact card shows, so nothing on the panel gives the answer away

Scenario: the next question
  Given a reveal showing a fact card
  When the learner presses Next
  Then the card goes with the reveal
```

### FCT-02 What a country's card shows
Up: PRD-22

```gherkin
Scenario: the card's parts, in order
  Given a country with every fact
  Then its card shows the flag beside the country's display name (EXR-25)
    And then its capital, its currency, its official languages, its industries, its top exports
      and its natural resources, each on a labelled line, all shown at once
    And then a line naming where the facts come from

Scenario Outline: a label counts what it labels
  Given a country with <n> <fact>
  Then its line is labelled <label>
    And the values are listed in the order the facts file gives, separated by commas
  Examples:
    | n | fact       | label      |
    | 1 | capital    | Capital    |
    | 3 | capitals   | Capitals   |
    | 1 | currency   | Currency   |
    | 2 | currencies | Currencies |
    | 1 | language   | Language   |
    | 4 | languages  | Languages  |

Scenario: the source line
  Given a country's card
  Then the source line names Wikidata
    And it names the CIA World Factbook's final edition only when the card has an industries,
      top exports or natural resources line
```

### FCT-03 A missing fact leaves its line out
Up: PRD-22

```gherkin
Scenario Outline: only the facts there are
  Given a country whose facts have <missing>
  Then its card <shows>
  Examples:
    | missing                                | shows                                                   |
    | no flag                                | the name with no flag beside it                         |
    | no currency                            | no currency line, and its other lines                   |
    | no Factbook entry                      | no industries, top exports or natural resources line    |
    | industries but no exports or resources | an industries line, and no top exports or resources one |
    | no flag and no fact at all             | no card                                                 |

Scenario: no fact is borrowed
  Given England, which has no Factbook entry of its own
  Then its card has no industries, top exports or natural resources line
    And nothing from the United Kingdom's facts stands in for it
```

### FCT-04 A region's card
Up: PRD-22

```gherkin
Scenario: a region's flag and capital
  Given a region with a flag and a capital
  Then its card shows the flag beside the region's name, then its capital
    And it has no currency, language, industries, top exports or natural resources line
    And its source line names Wikidata

Scenario: a region with nothing
  Given a region with no flag and no capital
  Then no card shows
```

### FCT-05 The Progress pages show the card too
Up: PRD-22

```gherkin
Scenario Outline: the card on a drill-down page
  Given the Progress page of <item>
  Then the item's fact card shows below the page's title, before its list
    And it shows whatever the item's state, locked items included
  Examples:
    | item      |
    | a country |
    | a region  |
```

### FCT-06 The card never holds up the question
Up: PRD-22, PRD-06

```gherkin
Scenario: facts not loaded yet
  Given the facts have not finished loading when the reveal shows
  Then the reveal shows without the card, and Next works
    And the card appears once the facts load, if the reveal is still showing

Scenario: facts fail to load
  Given the facts file fails to load
  Then the reveal and the page work as without a card, with no error shown
    And the next card to show tries the load again

Scenario: a flag image fails to load
  Given a card whose flag image fails to load
  Then the card shows without the flag
```

### FCT-07 The facts load once, and only when needed
Up: PRD-14, PRD-22

```gherkin
Scenario: the app starts without facts
  Given a first visit
  When Home has loaded
  Then no facts file and no flag has been fetched

Scenario: the country facts load once
  Given several cards show during a visit
  Then the countries' facts file is fetched once, under the site's base path

Scenario: a region's facts load with its country
  Given a region's card is needed
  Then its country's region facts file is fetched, once
    And no other country's region facts file is fetched

Scenario: flags load one at a time
  Given a card shows
  Then only that card's flag image is fetched
```

### FCT-08 The card fits a phone
Up: PRD-09, PRD-22

```gherkin
Scenario: at phone width
  Given a 360 px wide screen
  When a card with every line shows
  Then nothing scrolls sideways, and long values wrap within the card
```

## Building the facts

### FCT-09 The facts build reads the committed place data
Up: PRD-22, PRD-12

```gherkin
Scenario: one facts entry per country and region
  Given the committed public/data/
  When npm run build:facts runs
  Then it writes one country entry for every country in countries.topo.json
    And one region facts file for every regions-tier country, with an entry for every region in
      its region file
    And it never runs npm run build:data, fetches maptap's list or writes under public/data/
```

### FCT-10 Each country and region is matched to its Wikidata item
Up: PRD-22

```gherkin
Scenario: a country made of one Natural Earth unit
  Given a country whose ne list holds one unit
  Then its Wikidata item is that unit's Natural Earth Wikidata id

Scenario: a country the table settles
  Given a country in the country Wikidata table (FCT-C02)
  Then its Wikidata item is the table's, whatever its units say

Scenario: a country with no item fails the build
  Given a country with several units, or none, or one unit with no Wikidata id, and no entry
    in the table
  When the build runs
  Then it fails, naming the country

Scenario: a region the table settles
  Given a region in the region Wikidata table (FCT-C02)
  Then its Wikidata item is the table's, whatever its admin-1 rows say
    And a region the table gives none has no item, whatever its rows say

Scenario: a region made of one admin-1 row
  Given a region whose area holds the label point of exactly one Natural Earth admin-1 row
  Then its Wikidata item is that row's Wikidata id

Scenario: a region made of several rows
  Given a region whose area holds several rows' label points (a French région, an English region)
  Then its Wikidata item is the one item that every one of those rows' items is located in
    (Wikidata's located-in, P131), when there is exactly one

Scenario: a region never takes its country's item or another region's
  Given a region whose rows lead only to a country's item, or to an item another region also has
  Then the region gets no item from its rows
    And when several regions come to the same item, none of them takes it, unless the region
      table settles it

Scenario: a region the build cannot match
  Given a region left with no item, or with several
  When the build runs
  Then the region gets no facts, the build goes on
    And the report and the manifest name it
```

### FCT-11 A country's facts and a region's
Up: PRD-22

```gherkin
Scenario: the facts taken from Wikidata
  Given a country's or region's Wikidata item
  Then its capitals, currencies and official languages are the English labels of the item's
      current best-ranked values (FCT-C03)
    And a value with no English label, or one with an end time, is left out
    And a region keeps only its capitals: a region entry has no currency or languages

Scenario: the facts taken from the Factbook
  Given a country whose Wikidata item has a FIPS 10-4 code, or a Factbook code in the table
  Then its industries, top exports and natural resources are the Factbook entry's Industries,
      Exports - commodities and Natural resources texts, as plain text
    And a country with no Factbook entry has none of the three

Scenario: nothing is filled in from elsewhere
  Given a fact the item does not have
  Then the entry leaves it empty, and never takes it from the item's sovereign or country
```

### FCT-12 Flags are fetched from Commons with their licence
Up: PRD-22, PRD-13

```gherkin
Scenario: a flag is kept when its licence lets it be
  Given an item whose Wikidata item has a flag image
  Then the build fetches it from Wikimedia Commons as a PNG of the contract's width
    And it reads the file's licence and author from Commons
    And it keeps the flag only when the licence is one the contract allows, recording both

Scenario: a flag with another licence
  Given a flag image whose licence is not allowed, or unknown
  Then the item gets no flag, and the report and the manifest name it and its licence

Scenario: a flag that is neither a drawing nor a PNG
  Given a flag image whose file is not an SVG or a PNG, such as a GIF or a JPEG
  Then the item gets no flag, it is not fetched, and the report and the manifest name it

Scenario: several flags
  Given an item with several current best-ranked flag images
  Then it takes the first by file name, in code-unit order
```

### FCT-13 public/facts is replaced only by facts that validate
Up: PRD-22

```gherkin
Scenario: the new files go in only when they validate
  Given generated facts
  When the build writes them
  Then they are written to a staging directory outside public/ and validated there
    And only when validation finds no problem do they replace public/facts/ as a whole
    And otherwise public/facts/ is unchanged and no staging directory is left behind

Scenario Outline: facts with a problem fail validation
  Given a facts directory where <problem>
  When it is validated against public/data/
  Then validation reports it
  Examples:
    | problem                                                                    |
    | a country in countries.topo.json has no entry, or an entry has no country  |
    | a regions-tier country has no region facts file, or one has no such country|
    | a region in a region file has no entry, or an entry has no region          |
    | an entry names a flag file that is not there, or a flag file has no entry  |
    | a flag is over the size limit, or all of them together are                 |
    | a flag's licence is not one the contract allows                            |
    | two entries share an id                                                    |
    | a region's item is a country's item, or another region's                   |
```

### FCT-14 The output is ordered, so a rebuild diffs cleanly
Up: PRD-22

```gherkin
Scenario: a fixed order
  Given the generated facts
  Then entries are in id order, sorting by code unit
    And each list of values is sorted by code unit
```

### FCT-15 A failed or stalled download fails the build
Up: PRD-22

```gherkin
Scenario: a source that does not answer
  Given Wikidata, Commons or the Factbook archive answers with an HTTP error, or not within its
    time limit
  When the build fetches from it
  Then the build fails, naming the URL, and public/facts/ is unchanged

Scenario: a source that asks the build to slow down
  Given Wikidata or Commons answers that it has too many requests, or is briefly unavailable
  When the build fetches from it
  Then the build waits as long as the answer asks, within the contract's limit, and tries again
    And only when the contract's retries are used up does the build fail, naming the URL

Scenario: the build paces its requests
  Given the build fetches from Wikidata or Commons
  Then it leaves the contract's pause between one request and the next
```

### FCT-16 SOURCE.md says where the facts came from
Up: PRD-22, PRD-13

```gherkin
Scenario: the facts directory credits its sources
  Given a build that succeeded
  Then SOURCE.md gives the build time and the Factbook archive's commit
    And it credits Wikidata (CC0), Wikimedia Commons for the flags, and the CIA World Factbook
      (public domain, final edition)
    And it gives the counts: countries, regions, regions with no item, items with a flag, and
      countries with Factbook facts
```

### FCT-17 The build prints a report for review
Up: PRD-22
Verified: manual — console output of the network build (`npm run build:facts`), read by the person who runs it

```gherkin
Scenario: a successful build prints what a reviewer should look at
  When npm run build:facts runs
  Then it prints the countries and the regions matched by their tables, the regions with no item, the items whose
      flag was left out and why, and the countries with no Factbook entry
    And whether validation passed, or each problem it found, exiting non-zero on any problem
```

## The committed facts

### FCT-18 The committed facts validate
Up: PRD-22

```gherkin
Scenario: the committed facts pass the build's validation as they are
  Given public/facts/ and public/data/ as committed
  When the facts are validated
  Then there are no problems
    And a missing facts directory fails, rather than being skipped

Scenario: spot checks
  Given the committed facts
  Then France's capital is Paris, its currencies include the euro, its languages are French,
      and it has a flag, industries, exports and natural resources
    And Germany's flag is a PNG of the contract's width
    And Bavaria's (germany.bayern) capital is Munich and it has a flag
    And England (england) has a flag and no Factbook facts
```
