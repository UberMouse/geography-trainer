# Geography Trainer: product (L0)

Geography Trainer is a public website that trains the skill maptap.gg tests: given a place name,
tap it on a bare globe with no borders or labels. maptap scores a tap by its distance from the
answer. The site teaches countries first, then a country's regions, then the cities and landmarks
in them. Spaced repetition keeps what was learned, and a placement test skips what the learner
already knows.

Each item below is a promise the product keeps. The scenarios in `features/` say how; see
`README.md` for the tiers.

## PRD-01 Train the tap
The core exercise is maptap's own: a place is named, and the learner taps where it is on a bare
globe. The app shows maptap's score for each tap so the numbers feel familiar, but it schedules
learning on the raw distance, because maptap's curve is too flat to tell a near miss from a far one.

## PRD-02 Countries, then regions, then places
Learning runs down a tree. Countries come first. Mastering a country unlocks its regions (for
countries with enough places to need them), and mastering a region unlocks its cities and
landmarks. Unlocking is per country, so a learner can go deep on one country while others stay
at the country tier. Going deep waits until the learner knows the world well: nothing below a
country opens until they have mastered many countries, and the countries maptap asks about most
open first. Even then, new countries keep arriving alongside the deeper tiers, so the easiest
regions do not crowd them out.

## PRD-03 Each item climbs from recognising to recalling
An item is learned in rungs, all on the globe. First the learner picks its name from four
choices while it is highlighted. Then they tap it with borders drawn. Finally they tap it on the
bare globe, as in maptap. An item reviewed later is asked at the highest rung it has reached.
One answer never moves an item: it climbs a rung only once it is passed twice in a row, and
drops one only once it is missed twice in a row, each answer hours after the last. An item is
never asked again within a couple of hours of its last answer, so the learner is not asked
straight after being shown where it is, and every answer counts.

A region is always asked within its country: its name comes with its country's, and at the top
rung the camera goes to the country with only the country's outline drawn. The region tier
teaches where in the country a region lies, as a step towards the places in it; maptap itself
never asks a region. Places keep maptap's own top rung: maptap's name for them (which already
names the country, and the region where maptap gives one), on the bare globe.

A mastered country is then also learned the other way round: shown, the learner names it
(PRD-18).

## PRD-04 Spaced repetition keeps what was learned
Every answer is graded and fed to an FSRS scheduler, which decides when each item comes back. Fast
and close answers push an item further out; misses bring it back soon. Mastered items stay in
review indefinitely.

## PRD-05 A placement test skips what the learner knows
On first launch, a short adaptive test estimates how much the learner already knows and places
countries accordingly. When a tier unlocks, the learner can test out of it the same way. Nothing
is skipped outright: items the learner passes come back soon to confirm.

## PRD-06 A daily session
A session asks the reviews that are due first, then introduces new items, up to a daily limit.
It mixes the rungs so it isn't one long run of the same exercise. It survives a reload, and the
learner can leave it and carry on later the same day. It ends with a summary.

## PRD-07 Progress is visible on the globe
Home says what there is to study today and shows progress on the globe. The Progress pages color
each country, and then each region within it, by how far the learner has got, and let them drill
down.

## PRD-08 One globe, imagery only
Every screen shares one 3D globe of satellite imagery that stays mounted as the learner moves
between pages. Pages and exercises change what the globe shows (borders, highlights, progress)
and where it looks. The globe carries no labels; names appear only after an answer. Grading is
done against the app's own geometry, never against what the globe drew.

## PRD-09 Works on a phone and on a desktop
The layout works at phone width with touch: drag to rotate and pinch to zoom. Nothing scrolls
sideways. On a desktop the question column sits beside the globe; on a phone the globe sits above
the panel.

## PRD-10 Progress stays on the device, and is portable
There is no account and no backend. Progress is saved in the browser, and the learner can export
it to a file and import it again, here or on another device. Device settings stay out of the file.
The learner can reset all progress.

## PRD-11 The learner controls the pace
The learner sets how many new items a day the app introduces.

## PRD-12 maptap's place list, prepared offline
The places are maptap's own list, used with permission. A script fetches that list, matches it to
Natural Earth boundaries, assigns regions and writes the app's data files, which are committed,
so the site itself never contacts maptap. The script never runs maptap's code.

## PRD-13 Credits and licence terms are kept
The site credits MapTap.gg for the place list, Natural Earth for the boundaries, and EOX for the
Sentinel-2 imagery. The imagery licence is non-commercial, so the site stays non-commercial. It
credits Wikidata and the CIA World Factbook for the facts, and Wikimedia Commons for the flags,
naming each flag's author and licence where its licence asks for that.

## PRD-14 A static site
The site is static files with no server of its own. It is deployed to GitHub Pages and works from
a sub-path, including on a reload of a deep link.

## PRD-15 The spec is enforced
This spec is the source of truth for behaviour. Every scenario and contract entry is checked by a
test (or says how it is checked), and every test traces to the spec, so the two cannot drift
apart unnoticed.

## PRD-16 Developers can see the globe and exercises in isolation
A development-only playground shows the globe's layer modes and each exercise type with sample
data, for checking changes by eye.

## PRD-17 The learner can always find their way
Every page offers Home, Play, Progress and Settings in one step, from the same place, including
while a session, a test or a game is running and when a page fails to load. Leaving an activity
goes back to where it began: a session and the placement test to Home, a test-out to the page of
the country or region it tests, a game to Play.

## PRD-18 A mastered country is also named from the globe
Once a country is mastered, the learner also learns to name it: the country is shaded on the globe
and they type its name, with no options to choose from. A typed name is taken only when it matches
a country's name, or another name it is known by, letter case, accents and punctuation aside. A
near miss is offered back as "did you mean", never accepted on its own. Naming a country has its
own spaced-repetition schedule and joins the daily session like any other item; it never moves the
country's own rungs or its mastery.

## PRD-19 Games on the same globe
A Play page holds games played on the same globe. Five Taps: five places, from easy to hard, each
answered with the press-and-hold tap and scored as maptap scores it, the later rounds counting
double and triple, for a total out of 1000; each reveal draws the countries' borders and names the
country the tap landed in, so a miss shows where it went. Hot & Cold (PRD-21): find a hidden country by typing
guesses. Games are for fun and practice: the learner plays as many as they like, nothing about a
game is kept, and a game never changes what the learner is studying, except through PRD-20.

## PRD-20 A game can send a place or a country to study
After a round, or at the end of a game, the learner can say they didn't really know a place or
country the game showed. If they have already started it, that counts as a miss in their study,
so it comes back soon by the same rules as any miss. If it is unlocked but not yet started, it goes
to the front of the new items, still within the daily limit. A place that is still locked cannot
be sent, and the game says what unlocks it. A country is never locked.

## PRD-21 Hot & Cold: find a hidden country by distance
One of the app's countries or territories is hidden. The learner types the names of countries; each
is drawn on the globe in a colour for how far its border is from the hidden one's, closer reading
hotter, with a legend, and listed with its distance. A typed name is matched as the name card
matches it, and a near miss is only ever offered back. The game ends when the hidden country is
guessed or the learner gives up, and it then shows the country.

## PRD-22 Facts about each country and region
After a country or region question is answered, the reveal shows a card of facts about it: its
flag, its capital, and for a country its currency, official languages, industries, top exports and
natural resources. A country's or region's Progress page shows the same card. The facts are shown,
never asked: nothing about them is scheduled, saved or exported. They are gathered offline, by a
script of their own, from Wikidata, Wikimedia Commons and the CIA World Factbook's final edition,
and committed, so the site never contacts those sources. A fact a place does not have is left out,
never borrowed from another.
