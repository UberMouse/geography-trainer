# Curriculum (CUR)

What there is to learn and in what order: the country → regions → places tree, which items are
unlocked, the order new items arrive in, and how hard each item is. When an item counts as mastered
is `grading.md`'s (GRD-15); which countries get a regions tier is decided when the data is built
(DAT-21). How the Progress pages show all this is `screens.md`'s.

## The tree

### CUR-01 Every country is at the top of the tree and unlocked from the start
Up: PRD-02

```gherkin
Scenario: a first-run learner can start on any country
  Given a learner with no progress
  When the unlocked items are listed
  Then every country in the data is listed, and no region or place is
    And a country drawn only as a point (Bonaire, Vatican City) is a country like any other
```

### CUR-03 Regions sit between a country and its places only in a regions-tier country
Up: PRD-02

```gherkin
Scenario: a regions-tier country
  Given a country with a regions tier
  Then its children are its regions: first the ones holding places, in the order its places first
    name them, then the ones holding none, by id
    And each region's children are its places
    And every one of its places belongs to one of its regions

Scenario: a country without a regions tier
  Given a country without a regions tier
  Then its children are its places directly, and it has no region items

Scenario: a region maptap has no places in is still one of its country's regions
  Given a region of a regions-tier country that holds no place (Wan Chai, a Hong Kong district of
    China)
  Then it is a region item of its country, with no children
```

### CUR-04 Landmarks are places, beside the cities
Up: PRD-02

```gherkin
Scenario: every maptap place type is in the places tier
  Given the committed place list, with cities, capitals, monuments, mountains, islands,
    religious sites, natural wonders, national parks, lakes and the rest
  When the tree is built
  Then each of them is a place item under its region or country, exactly as a city is
```

### CUR-05 A place may share its id with a country
Up: PRD-02

```gherkin
Scenario: the place Cyprus and the country Cyprus are two items
  Given a place whose id is the same as a country's (Cyprus, Bonaire)
  Then the place and the country are separate items with their own progress
    And the country's page shows the place as a place, not as the country's outline
```

### CUR-06 Inconsistent data is refused
Up: PRD-12

```gherkin
Scenario Outline: the tree is not built from inconsistent data
  Given <problem>
  When the tree is built
  Then building fails, naming the offending id
  Examples:
    | problem                                                            |
    | two countries, two regions or two places with the same id          |
    | a region or place of a country that is not in the data             |
    | a place of a regions-tier country with no region, or an unknown one |
    | a place that names a region of another country                     |
```

### CUR-07 Each country and region has a centre
Up: PRD-08

```gherkin
Scenario: the centre is the spherical mean of the item's places
  Given a country or region with places
  Then its centre is the mean of its places' points on the sphere
    And a group of places across the antimeridian has its centre near 180°, not near 0°
    And a place's centre is its own point
    And a region with no places has no centre
```

## Unlocking

### CUR-08 Mastering a country unlocks its next tier, and only its own
Up: PRD-02

```gherkin
Scenario Outline: what a mastered country unlocks once its gate is open
  Given a learner who has mastered <country>
    And enough other countries that its gate is open (CUR-21)
  When the unlocked items are listed
  Then <unlocked> are unlocked
    And the regions and places of every country not mastered stay locked
    And the regions' places stay locked
  Examples:
    | country                          | unlocked          |
    | France (a regions-tier country)  | France's regions that hold places |
    | Tuvalu (no regions tier)         | Tuvalu's places   |

Scenario: the next session asks the newly unlocked regions once easier countries are learned
  Given a learner who has mastered Germany and opened its gate
    And no new country of band 4 or easier is left
  When they start a session
  Then the session asks a Germany region

Scenario: an early country's regions are asked soon after it is mastered
  Given a learner who has mastered the United States and 1 country in all
    And no new country of band 1 is left
  When they start a session
  Then the session asks a United States region
```

### CUR-09 Mastering a region unlocks its places
Up: PRD-02

```gherkin
Scenario: a mastered region
  Given a learner who has mastered France and Bretagne
  When the unlocked items are listed
  Then Bretagne's places are unlocked
    And the places of France's other regions stay locked
```

### CUR-10 An item that is not yet mastered unlocks nothing
Up: PRD-02

```gherkin
Scenario: a country in progress
  Given a learner who has started France but not mastered it
  When the unlocked items are listed
  Then none of France's regions are unlocked
```

### CUR-11 A lapse does not re-lock anything
Up: PRD-04

```gherkin
Scenario: a mastered country is missed at the top rung
  Given a learner who has mastered Tuvalu by L3 passes on two different days
  When they miss Tuvalu at the top rung and it drops back a rung
  Then Tuvalu is still mastered
    And Tuvalu's places stay unlocked
    And Tuvalu shows as learning until it is passed at L3 again (GRD-28)
```

### CUR-24 A missed placement confirmation takes back what it opened, but nothing already answered
Up: PRD-02, PRD-05

*Why:* a country the placement test skipped counts as mastered at once (GRD-15), so it opens its
regions and counts towards every gate (CUR-21) straight away; when its confirmation review is
missed it is no longer mastered, and only what the learner has not touched closes again.

```gherkin
Scenario: a skipped country opens its regions at once
  Given a placement test sent the United States to L3 review, and it is not yet answered
  When the unlocked items are listed
  Then the United States counts as mastered, and its regions are unlocked

Scenario: a skipped country counts towards the gates
  Given 59 countries mastered by L3 passes, and one more sent to L3 review by a placement test
    And Türkiye among the mastered
  When the unlocked items are listed
  Then the first-wave gate is open, and Türkiye's children are unlocked

Scenario: a missed confirmation
  Given a placement test sent the United States to L3 review and its regions unlocked
    And the learner has answered Texas in a session, and never answered California
  When the United States' confirmation review is missed
  Then the United States is learning, not mastered
    And Texas stays unlocked and keeps its state
    And California is locked again

Scenario: a missed confirmation can close a gate
  Given a gate that is open only because of a country still awaiting its confirmation review
  When that review is missed
  Then the gate is shut again, and the children never answered of every country it held open
    are locked again
```

### CUR-21 Nothing below a country opens until enough countries are mastered, but for maptap's top eight
Up: PRD-02

*Why:* regions and a country's places are niche next to the countries themselves, so the learner
masters a broad base of countries first, and the deeper tiers open first for the countries
maptap asks about most. The regions of the eight countries with the most places matter most for
maptap, so those open as soon as the country itself is mastered.

```gherkin
Scenario Outline: a country's gate
  Given a learner who has mastered <country> and <mastered> countries in all, it among them
  When the unlocked items are listed
  Then <country>'s children are <state>
  Examples:
    | country                        | mastered | state    |
    | the United States (625 places) | 1        | unlocked |
    | Japan (129 places, 8th)        | 1        | unlocked |
    | Türkiye (115 places, 9th)      | 59       | locked   |
    | Türkiye (115 places, 9th)      | 60       | unlocked |
    | Poland (42 places)             | 60       | locked   |
    | Poland (42 places)             | 149      | locked   |
    | Poland (42 places)             | 150      | unlocked |
    | Tuvalu (no regions tier)       | 149      | locked   |
    | Tuvalu (no regions tier)       | 150      | unlocked |

Scenario: the gate is on the country's own children only
  Given a country whose gate is open, and one of its regions mastered
  Then that region's places unlock as CUR-09 says, with no gate of their own

Scenario: the waves on the committed data
  Given the committed countries and places
  Then the early countries are the 8 with the most places: the United States, China, India,
    Brazil, Russia, Indonesia, Canada and Japan
    And the countries in the first wave are the other 20 with 50 or more places,
    from Türkiye (115) down to South Africa (52)
    And every other country is in the second wave

Scenario: a gate that has opened stays open
  Given a learner whose mastered countries have opened a gate
  When a country mastered by L3 passes on two different days lapses at the top rung
  Then it is still mastered (GRD-15), so the count does not fall and the gate stays open
```

### CUR-22 The gate never locks an item the learner has already answered
Up: PRD-02, PRD-04

*Why:* progress made before the gate existed, or through a test-out, keeps being reviewed.

```gherkin
Scenario: a region answered before the gate
  Given a learner who has mastered Germany and 10 countries in all
    And has answered Bayern in a session
  When the unlocked items are listed
  Then Bayern is unlocked and keeps its state
    And the Germany regions never answered stay locked

Scenario: a test-out pass counts as answered
  Given a region passed in a test-out, so its progress has an answered card
  Then the gate does not lock it

Scenario: a seed that was never answered is held
  Given a region with only a close-miss or failed placement seed, and its country's gate shut
  Then it is locked

Scenario: an answered item stays unlocked whatever its parent
  Given an item with an answered card (answered in a session, or passed in a test-out)
  When its parent is not mastered, or its country's gate is shut
  Then it is unlocked and keeps its state
```

### CUR-23 A country's regions maptap has no places in open after the ones it has
Up: PRD-02

*Why:* the app trains for maptap, so a country teaches the regions maptap asks about first; the
others are extra, for once those are known.

```gherkin
Scenario Outline: a region with no places waits for its country's other regions
  Given a learner who has mastered China, whose gate is open (CUR-21)
    And <mastered> of China's 35 regions that hold places are mastered
  When the unlocked items are listed
  Then Wan Chai, a China region that holds no place, is <state>
  Examples:
    | mastered | state    |
    | 0        | locked   |
    | 34       | locked   |
    | 35       | unlocked |

Scenario: a country whose regions all hold places
  Given a learner who has mastered the United States, where every region holds a place
  When the unlocked items are listed
  Then all of its regions are unlocked

Scenario: a region with no places already answered stays unlocked
  Given a learner who has answered Wan Chai in a session
    And not every China region that holds places is mastered
  When the unlocked items are listed
  Then Wan Chai is unlocked and keeps its state

Scenario: a lapse does not re-lock them
  Given a learner whose China regions with no places have opened
  When a China region that holds places, mastered by L3 passes on two different days, lapses at
    the top rung
  Then it is still mastered (GRD-15), and they stay open

Scenario: a place-type filter
  Given a place-type filter
  When the unlocked or new items are listed
  Then a region with no places is left out, as CUR-12 says for any region with no place of the
    chosen types
```

### CUR-12 A place-type filter narrows the places, never the countries
Up: PRD-02

The filter is an option of the engine; no screen sets it yet.

```gherkin
Scenario: only places of the chosen types
  Given a place-type filter
  When the unlocked or new items are listed
  Then places of other types are left out
    And a region with no place of a chosen type is left out
    And every country is kept
    And an empty filter leaves out every place, and no filter keeps every place
```

## Name cards

A *name card* is a country's second item: the country shaded, the learner types its name (PRD-18).

### CUR-25 Mastering a country opens its name card
Up: PRD-18, PRD-02

```gherkin
Scenario: every country has a name card, opened by the country's mastery alone
  Given a country that is mastered, whatever its gate (CUR-21)
  When the unlocked items are listed
  Then its name card is unlocked
    And the name card of a country that is not mastered is locked

Scenario: a name card is not under its country
  Given a mastered country
  Then its name card is not one of its regions or places
    And it counts toward none of the country's subtree counts, colours or unlock lines (CUR-15, CUR-17)

Scenario: an answered name card stays open
  Given a name card that has been answered
    And its country's placement confirmation was later missed (CUR-24)
  Then the name card stays unlocked

Scenario: a place-type filter keeps name cards
  Given a place-type filter
  Then every unlocked name card is still listed
```

### CUR-26 A name card arrives as late as a region
Up: PRD-18, PRD-06

*Why:* countries are mastered about as fast as they are introduced, so name cards sorted with
their country's band would take half of each day's new items.

```gherkin
Scenario: a name card sorts three bands after its country
  Given new items: the name card of a band-1 country, a band-3 country, and a band-4 country with fewer places than the first
  Then the order is the band-3 country, the name card, the band-4 country
```

## Item states and counts

### CUR-14 Each item is locked, new, learning or mastered
Up: PRD-07

*Why:* the state is what the learner sees. A mastered item that is relearning (GRD-28) still
unlocks what it did, but shows as learning.

```gherkin
Scenario Outline: an item's state
  Given an item <situation>
  Then its state is <state>
  Examples:
    | situation                                                    | state    |
    | never answered, whose parent is not mastered                 | locked   |
    | a country's child, never answered, while its gate is shut   | locked   |
    | a country's child already answered, while its gate is shut  | as if the gate were open |
    | a region with no places, never answered, while a region of its country that holds places is not mastered | locked |
    | that is unlocked and has never been answered                 | new      |
    | that is unlocked with only a close-miss or probably-known placement seed, unanswered | new |
    | with a passed or likely-known placement seed, unanswered (GRD-15) | mastered |
    | that has been answered in a session and is not mastered      | learning |
    | that is mastered and relearning (GRD-28)                     | learning |
    | that is mastered and not relearning                          | mastered |
```

### CUR-15 Progress under an item counts its whole subtree
Up: PRD-07

```gherkin
Scenario: counts below an item
  Given a country or region
  Then the counts below it cover all its descendants (regions and places), not itself:
    how many in all, mastered, learning, and not locked, each by its state (CUR-14)
    And its mastered share is mastered over all, 0 when it has no descendants
```

### CUR-16 Each tier is counted on its own
Up: PRD-07

```gherkin
Scenario: tier totals
  Given any progress
  Then each tier (countries, regions, places) has a total, a learning count and a learned count
    And learned means its state is mastered (CUR-14), so a relearning item is not learned
    And learning means answered in a session and not learned
    And progress for ids not in the tree, and name cards, are ignored
```

### CUR-17 Mastering an item names what it unlocks
Up: PRD-02

```gherkin
Scenario: what an item unlocks
  Given an item
  Then what mastering it unlocks is its children and their tier (regions or places)
    And a place, a region with no places, or a country with nothing under it, unlocks nothing
```

## New items

### CUR-18 New items are the unlocked items never answered
Up: PRD-06

```gherkin
Scenario: which items are new
  Given some unlocked items
  Then an item with no progress, or with progress never answered, is new
    And a placement seed that starts below L3 (a close miss, or probably known) is still new
    And an item placement sent to L3 review (passed, or likely known), or answered in a session,
      is not new
```

### CUR-19 New items arrive easiest first, countries ahead, then by how much maptap asks about the country
Up: PRD-02, PRD-06

*Why:* maptap asks most about the countries with the most places, so those come first among equals.
A region or place counts as three bands harder than it is, so new countries keep arriving after
a gate opens instead of being swamped by the easiest regions. The regions of the eight early
countries (CUR-21) matter more to maptap than most countries do, so they
count as hard as they are.

```gherkin
Scenario: the order of new items
  Given new items of any tiers
  Then they are ordered by difficulty, lowest first,
    a region's or a place's counting three bands more than its own,
    except a region of an early country (CUR-21), which counts its own
    And detached regions with places count as at most band 3 once unlocked
    And ties go to the item whose country has more places
    And remaining ties are broken by id
    And a place-type filter changes which items are listed, not their difficulty or country counts

Scenario: a band-1 region sorts among band-4 countries
  Given new items: a band-3 country, a band-4 country with fewer places than Germany,
    and a band-1 Germany region
  Then the order is the band-3 country, the Germany region, the band-4 country

Scenario: an early country's band-1 region sorts among band-1 countries
  Given new items: a band-1 country with fewer places than the United States, a band-2 country,
    a band-1 United States region, and a band-1 place of a United States region
  Then the order is the United States region, the band-1 country, the band-2 country, the place
```

### CUR-27 A place flagged for study comes first among new items
Up: PRD-20, PRD-06

```gherkin
Scenario: flagged new items lead the order
  Given new items: a band-1 country, and a level-8 place flagged for study from a game (GAM-08)
  Then the order is the place, then the country

Scenario: the latest flag first
  Given two new places flagged at 10:00 and at 11:00
  Then the one flagged at 11:00 comes first
  When the 10:00 one is flagged again at 12:00
  Then it comes first

Scenario: a flag neither unlocks nor introduces
  Given a flagged place that has never been answered
  Then it is new while it is unlocked (CUR-14), and not introduced or studied
    And when it is locked again (CUR-24), it is no new item until it is unlocked again
    And a test-out of its region or country leaves it out (it has progress, PLC-C07)
  When it is answered
  Then it is introduced, and its flag orders nothing any more
```

## Difficulty

### CUR-20 Countries and regions are banded by how much maptap asks and how hard its places are
Up: PRD-02, PRD-05

```gherkin
Scenario: banding siblings
  Given a group of siblings: every country, or one country's regions
  When they are ranked by many places first, and easy places next
  Then the ranking is cut into eight equal bands, 1 the easiest
    And of two items with as many places, the one with harder places ranks harder
    And a region with no places is in the hardest band, 8

Scenario: the committed data
  Given the committed countries and places
  Then countries spread evenly over the eight bands
    And the United States, China, Brazil, Japan and France are in band 1
    And Tuvalu is in band 7 or 8

Scenario: a place's difficulty
  Given a place
  Then its difficulty is maptap's level for it
```
