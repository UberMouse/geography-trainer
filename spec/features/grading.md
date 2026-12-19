# Grading (GRD)

How an answer becomes an FSRS rating, how that rating moves an item along the three-rung
exercise ladder and schedules its next review, and how multiple-choice options are chosen. All of
it is pure engine logic: the same inputs, clock and seed always give the same result.

The rungs: **L1** the item is highlighted and the learner picks its name from four choices; **L2**
the learner taps it with borders drawn; **L3** the learner taps it on the bare globe (a region within its country's outline). The ratings
are FSRS's four: Again, Hard, Good, Easy. A *pass* is Good or Easy. On the ladder (GRD-09) a
slow but correct L1 pick, Hard, also moves the learner forward; that is a *ladder pass*, and it
is not a pass.

The *answer gap* is the least time between two counted answers of one item (`ANSWER_GAP_MS`,
GRD-C06). A *counted answer* is an answer at the item's current rung given at least the answer
gap after its last counted answer (GRD-27). Only counted answers move an item on the ladder;
every answer, counted or not, is scheduled by FSRS.

## Ratings

### GRD-01 Good and Easy pass; Hard and Again do not
Up: PRD-04

*Why:* a pass is what mastery counts (GRD-15). Only the L1 ladder is kinder to Hard, as a ladder
pass (GRD-09); it is not a pass anywhere else.

```gherkin
Scenario Outline: which ratings pass
  Given an answer rated <rating>
  Then it <passes> as a pass
  Examples:
    | rating | passes      |
    | Again  | does not count |
    | Hard   | does not count |
    | Good   | counts      |
    | Easy   | counts      |
```

### GRD-02 A multiple-choice answer is rated by correctness and speed
Up: PRD-03, PRD-04

*Why:* a fast correct pick shows the learner knows it; a slow one shows they had to work it out.

```gherkin
Scenario Outline: a multiple-choice answer's rating
  Given an L1 question
  When the learner picks the <choice> option after <seconds> s
  Then the answer is rated <rating>
  Examples:
    | choice  | seconds | rating |
    | wrong   | 0       | Again  |
    | wrong   | 50      | Again  |
    | right   | 3.999   | Easy   |
    | right   | 4       | Good   |
    | right   | 12      | Good   |
    | right   | 12.001  | Hard   |

Scenario: an impossible answer time is an error
  When a multiple-choice answer is graded with a negative or not-a-number time
  Then grading fails with a range error instead of returning a rating
```

### GRD-03 A tap inside a country or region is Good, or Easy near its answer point
Up: PRD-01, PRD-04

*Why:* a region's answer point is not always its centre (Nunavut's is Iqaluit), so anywhere inside
the polygon is correct; landing near the answer point as well earns Easy.

```gherkin
Scenario Outline: inside the target
  Given a <tier> question whose target is 1000 km in size
  When the tap lands inside the target, <km> km from its answer point
  Then the answer is rated <rating>
  Examples:
    | tier    | km    | rating |
    | country | 250   | Easy   |
    | country | 250.1 | Good   |
    | region  | 250   | Easy   |
    | region  | 900   | Good   |

Scenario: a target with no measurable size is never Easy
  Given a country or region question whose target's size is zero or less
  When the tap lands inside it, on its answer point
  Then the answer is rated Good

Scenario: the border distance does not matter inside
  When the tap lands inside the target
  Then how far the tap is from the border plays no part in the rating
```

### GRD-04 A tap outside a country or region is a near miss or a miss
Up: PRD-01, PRD-04

```gherkin
Scenario Outline: outside the target
  Given a <tier> question
  When the tap lands outside the target, <km> km from its border
  Then the answer is rated <rating>
  Examples:
    | tier    | km    | rating |
    | country | 150   | Hard   |
    | country | 150.1 | Again  |
    | region  | 50    | Hard   |
    | region  | 50.1  | Again  |
```

### GRD-05 A place tap is rated by its distance from the place
Up: PRD-01, PRD-04

*Why:* a place is a point, so only raw distance counts; maptap's score is too flat to grade on.

```gherkin
Scenario Outline: place taps
  Given a place question
  When the tap lands <km> km from the place
  Then the answer is rated <rating>
  Examples:
    | km    | rating |
    | 24.9  | Easy   |
    | 25    | Good   |
    | 74.9  | Good   |
    | 75    | Hard   |
    | 199.9 | Hard   |
    | 200   | Again  |

Scenario: a place has no polygon to be inside
  Given a place question
  When the tap is reported as inside, 500 km from the place
  Then the answer is rated Again
```

### GRD-06 A tap measurement the grading cannot use is an error
Up: PRD-01

```gherkin
Scenario: a negative or not-a-number distance that the rule uses fails
  Given a place question, or a tap inside a country or region, or a tap outside one
  When the distance that case grades on is negative or not a number
    Or, inside a country or region, the target's size is not a number
  Then grading fails with a range error instead of returning a rating

Scenario: distances the rule does not use are not checked
  Given a tap inside a country
  When its distance from the border is not a number
  Then the tap is still graded

Scenario: an infinite distance is a miss
  When a place tap, or a tap outside a country, is infinitely far away
  Then the answer is rated Again
```

## maptap's score

### GRD-07 Each tap shows maptap's own score
Up: PRD-01

The score is maptap's: 100 inside the target, otherwise 100·exp(−3.5·km / 16,250), rounded, and
0 from 16,250 km on. It is shown, never graded on.

```gherkin
Scenario Outline: maptap's score for a tap
  When a tap lands <km> km from the answer point, <where>
  Then maptap's score is <score>
  Examples:
    | km     | where              | score |
    | 0      | outside the target | 100   |
    | 23     | outside the target | 100   |
    | 1000   | outside the target | 81    |
    | 16249  | outside the target | 3     |
    | 16250  | outside the target | 0     |
    | 20000  | outside the target | 0     |
    | 5000   | inside the target  | 100   |

Scenario: before rounding, a 23 km tap scores at least 99.5
  When a tap lands 23 km from the answer point, outside the target
  Then maptap's unrounded score is at least 99.5

Scenario: an impossible distance is an error
  When the score is asked for a negative or not-a-number distance outside the target
  Then it fails with a range error
```

## The ladder

### GRD-08 A new item starts at L1
Up: PRD-03

```gherkin
Scenario: a fresh item
  Given an item the learner has never seen
  When its progress is created
  Then it is at L1, the highest rung it has reached is L1
    And it has one new L1 card, due now
    And it has no L3 pass days, no L3 lapse, and is not mastered
    And it has nothing counted on the ladder
    And it has not been introduced
```

### GRD-09 Two counted passes in a row climb a rung; two counted misses in a row drop one
Up: PRD-03

*Why:* one answer can be a lucky guess or a slip; two in a row, hours apart, show the learner
does (or does not) know where the item is. A slow but correct pick at L1 is still correct,
so it is a ladder pass there; Hard at L2 and L3 is a near miss, which is neither a ladder pass nor
a miss and ends a run of either. Two fast picks at L1 skip a rung, so a country the learner plainly knows by
name goes straight to L3.

The *run* is the item's counted answers at its current rung since it last moved, oldest first,
each at least the answer gap after the one before (GRD-27). "In a row" means the latest answers of the
run.

```gherkin
Scenario Outline: moving on the ladder
  Given an item at L<from> whose run so far is <run>
  When its next counted answer, at L<from>, is rated <rating>
  Then it is at L<to>
  Examples:
    | from | run         | rating | to |
    | 1    | empty       | Good   | 1  |
    | 1    | empty       | Easy   | 1  |
    | 1    | Good        | Good   | 2  |
    | 1    | Hard        | Good   | 2  |
    | 1    | Good        | Hard   | 2  |
    | 1    | Good        | Easy   | 2  |
    | 1    | Easy        | Good   | 2  |
    | 1    | Easy        | Easy   | 3  |
    | 1    | Good        | Again  | 1  |
    | 1    | Again       | Good   | 1  |
    | 1    | Again       | Again  | 1  |
    | 2    | empty       | Good   | 2  |
    | 2    | Good        | Good   | 3  |
    | 2    | Good        | Easy   | 3  |
    | 2    | Good        | Hard   | 2  |
    | 2    | Good, Hard  | Good   | 2  |
    | 2    | empty       | Again  | 2  |
    | 2    | Again       | Again  | 1  |
    | 2    | Again       | Good   | 2  |
    | 2    | Again, Hard | Again  | 2  |
    | 2    | Again, Good | Good   | 3  |
    | 3    | empty       | Again  | 3  |
    | 3    | Again       | Again  | 2  |
    | 3    | Again       | Hard   | 3  |
    | 3    | Good        | Good   | 3  |
    | 3    | Easy        | Easy   | 3  |

Scenario: a move starts a new run
  Given an item that has just climbed or dropped a rung
  Then its run at the new rung is empty

Scenario: the highest rung reached never falls
  Given an item that has reached L2 or L3
  When two counted misses drop it a rung
  Then the highest rung it has reached is unchanged
```

### GRD-10 An L3 lapse is remembered until the item is back at L3
Up: PRD-03, PRD-04

```gherkin
Scenario: a lapse at L3 and the way back
  Given an item at L3
  When two counted misses in a row at L3 drop it
  Then it is at L2 and marked as in an L3 lapse
  When two counted passes in a row at L2 then climb it
  Then it is back at L3 and no longer in a lapse

Scenario: the lapse mark stays through further slips
  Given an item in an L3 lapse, at L2
  When its next counted answer at L2 is Hard
  Then it stays at L2, still in the lapse
  When its next two counted answers at L2 are Again
  Then it is at L1, still in the lapse
  When it then climbs from L1 to L2 and from L2 to L3
  Then it is back at L3 and no longer in the lapse

Scenario: a drop from L2 outside a lapse sets no lapse mark
  Given an item at L2 that has never lapsed at L3
  When two counted misses drop it to L1
  Then it is at L1 and not marked as in an L3 lapse
```

### GRD-11 Each rung has its own card, made when the rung is first reached
Up: PRD-03, PRD-04

```gherkin
Scenario: reaching a rung for the first time
  Given an item reaches a rung it has never been on
  Then that rung gets a new card, due at the time of the answer

Scenario: a rung skipped by two Easy picks has no card until it is needed
  Given an item that went from L1 straight to L3 with two Easy picks
  Then it has cards for L1 and L3 only
  When two counted misses drop it from L3
  Then a new L2 card is made, due at the time of the answer
```

### GRD-12 Stepping down asks the lower rung again once the answer gap has passed
Up: PRD-03, PRD-04

```gherkin
Scenario: the lower rung's card keeps its history but comes due now
  Given an item whose L2 (or L1) card was last scheduled for days ahead
  When a second counted miss in a row steps the item down to that rung
  Then that card is due at the time of the answer
    And its stability, difficulty, reps and lapses are unchanged
    And the item is next due the answer gap after the answer (GRD-14)
```

### GRD-13 An answer off the current rung schedules only that rung
Up: PRD-03, PRD-04

```gherkin
Scenario: answering a lower rung
  Given an item at L3
  When it is answered at L1
  Then the L1 card is rescheduled
    And the item stays at L3, its run unchanged

Scenario: an answer off the rung is never counted and does not restart the answer gap
  Given an item at L2 with an empty run
  When it is answered at L1 and then, a minute later, passed at L2
  Then the L2 pass is counted: the run is that one pass

Scenario: answering L3 during a lapse
  Given an item in an L3 lapse, at L2
  When it is passed at L3
  Then the item stays at L2, still in the lapse
    And no L3 pass day is added

Scenario: a rung above the highest reached cannot be answered
  Given an item that has only reached L1
  When an answer at L3 is applied
  Then it fails with an error
```

### GRD-14 An item is asked at its current rung, once that rung's card is due and the answer gap has passed
Up: PRD-03, PRD-06

```gherkin
Scenario: the rung and due time asked
  Given an item at some rung, including L2 during an L3 lapse
  Then it is asked at that rung
    And it is next due when that rung's card is due, or the answer gap after its last answer at that
      rung or its last counted answer, whichever is latest

Scenario: a card due sooner waits out the answer gap
  Given an item missed at 10:00, whose card FSRS makes due at 10:01
  Then it is next due at 12:00

Scenario: an answer that is not counted still holds the item back
  Given an item answered at its rung at 10:00, and counted
  When it is missed at 11:30, from another tab, and not counted
  Then it is next due at 13:30, the answer gap after the miss
```

### GRD-27 Only an answer at least the answer gap after the item's last counted answer is counted
Up: PRD-03, PRD-04

*Why:* the app asks an item again only once the answer gap has passed (GRD-14, SES-11), so in the
app every answer at the item's rung is counted. The engine still holds to the gap, so an answer
from another tab, or from a session kept from earlier, can never move an item twice within them: an
answer given straight after a reveal showed where the item is shows short-term memory, not
knowledge.

```gherkin
Scenario: a second answer within the answer gap is not counted
  Given an item at L2 whose run is one pass, made yesterday
  When it is answered Again at 10:00, and then Good at 11:00
  Then the Again is counted and the Good is not
    And it is at L2, its run that pass and that miss

Scenario Outline: two passes climb only the answer gap apart (2 hours, GRD-C06)
  Given a fresh item passed at L1 at 09:00
  When it is passed at L1 again at <time>
  Then it is at L<rung>
  Examples:
    | time  | rung |
    | 10:59 | 1    |
    | 11:00 | 2    |

Scenario: a move restarts the answer gap
  Given an item that climbed or dropped a rung at 09:00
  When it is answered at its new rung before 11:00, at any rating
  Then it does not move, and its run at the new rung stays empty

Scenario: an answer that is not counted is still scheduled
  Given an item whose last counted answer was under the answer gap ago
  When it is answered again
  Then its rung's card is rescheduled by FSRS, as for any answer

Scenario: an answer timed before the last counted one is not counted
  Given an item whose last counted answer was at 10:00
  When it is answered at 09:00 the same day (the clock moved back)
  Then the answer is not counted

Scenario: progress saved before answers were counted
  Given an item's progress with no ladder count (saved before this rule, or seeded by placement)
  Then its run is empty
    And its next answer at its rung is counted
```

## Mastery

### GRD-15 Mastery is L3 passed on two different local days, and once earned is never lost
Up: PRD-02, PRD-04, PRD-05

*Why:* an item the placement test passed or found very likely known counts as mastered from the
start, so the learner sees what they already know as learned; its confirmation review (its first
answer, whenever it comes) either earns that mastery for good or takes it back.

```gherkin
Scenario: two passes on one day are one pass day
  Given an item at L3
  When it is passed at L3 twice on the same local day
  Then it has one L3 pass day and is not mastered
  When it is passed at L3 on a later day
  Then it has two pass days and is mastered

Scenario: only L3 passes count
  Given an item at L3
  When it is rated Hard or Again at L3, or passed at L1 or L2
  Then no L3 pass day is added

Scenario: a lapse does not undo mastery
  Given an item mastered by L3 passes on two different days
  When it lapses at L3
  Then it is in an L3 lapse and still mastered

Scenario: a placement review seed is mastered until it is answered
  Given an item placement seeded as passed or as likely known (GRD-19), never answered
  Then it is mastered

Scenario Outline: its confirmation review keeps or takes back that mastery
  Given an item placement seeded as passed or as likely known on one day
  When its first answer is rated <rating> at L3
  Then it is <after>
  Examples:
    | rating | after                                                                          |
    | Easy   | mastered, with two L3 pass days, and never loses it after                      |
    | Good   | mastered, with two L3 pass days, and never loses it after                      |
    | Hard   | not mastered, still at L3, with one L3 pass day                                |
    | Again  | not mastered, still at L3 with one miss counted (GRD-09), with one L3 pass day |
```

### GRD-28 A lapse shows a mastered item as relearning until it is passed at L3 again
Up: PRD-04, PRD-07

*Why:* mastery is never lost (GRD-15), so what it unlocked stays open (CUR-11), but a learner who
can no longer place an item should not see it as learned. From a lapse at L3 until it is passed at
L3 again, an item is *relearning*, and it shows as learning (CUR-14).

```gherkin
Scenario: a mastered item that lapses is relearning until it is passed at L3 again
  Given an item mastered by L3 passes on two different days
  When two counted misses in a row at L3 drop it to L2
  Then it is still mastered
    And it is relearning
  When two counted passes in a row at L2 climb it back to L3
  Then it is still relearning
  When it is next passed at L3
  Then it is no longer relearning

Scenario: a near miss or a miss after the climb back keeps it relearning
  Given a relearning item back at L3
  When it is rated Hard or Again at L3
  Then it is still relearning

Scenario: a pass at L3 during the lapse does not end it
  Given a relearning item in an L3 lapse, at L2
  When it is passed at L3 (an answer off its rung, GRD-13)
  Then it is still relearning

Scenario: an item that has never lapsed is not relearning
  Given a fresh item, or one that has never dropped from L3
  Then it is not relearning
```

### GRD-16 Pass days are the learner's local calendar days
Up: PRD-04

```gherkin
Scenario Outline: the local day of an instant
  Given the instant 2026-12-31 20:00 UTC
  When the learner's clock is <offset> minutes east of UTC
  Then the local day is <day>
  Examples:
    | offset | day        |
    | 0      | 2026-12-31 |
    | 780    | 2027-01-01 |
    | -300   | 2026-12-31 |
```

## New and studied items

### GRD-17 An item is introduced by its first answer
Up: PRD-06, PRD-11

*Why:* the daily new-item limit counts items whose first answer fell on that day.

```gherkin
Scenario: the first answer stamps the introduction time
  Given an item that has never been answered (fresh, or seeded at L2 by placement)
  When it is answered, at any rating
  Then it counts as introduced
    And its introduction time is the time of that answer
  When it is answered again later
  Then its introduction time is unchanged

Scenario: a placement review seed is introduced but never stamped
  Given an item seeded by placement as an L3 review (passed, or likely known)
  Then it counts as introduced from the start
    And its introduction time stays empty, even after it is answered
```

### GRD-18 An item is studied once answered in a session
Up: PRD-06, PRD-07

```gherkin
Scenario Outline: whether an item has been studied
  Given <item>
  Then it <studied> as studied
  Examples:
    | item                                              | studied        |
    | a fresh item                                      | does not count |
    | any placement seed, before it is answered         | does not count |
    | a fresh item after one answer                     | counts         |
    | an L3 review seed after one answer in a session   | counts         |
```

## Placement seeds

### GRD-19 A placement outcome decides where an item starts
Up: PRD-05

Which outcome a placement test gives an item, and which outcomes it stores at all, is
`placement.md`'s (PLC-13, PLC-14); this is the progress each outcome makes.

*Why:* the test credits a likely-known item as known just as it credits a pass, so both start
with the test day as their first L3 pass day, count as mastered until answered (GRD-15), and one
confirmation pass on a later day masters either for good.

```gherkin
Scenario Outline: progress from a placement outcome
  Given a placement test left an item <outcome>
  When its progress is made from that outcome
  Then it is at L<rung> with <card>
    And it has <passDays> L3 pass days and <mastery>
  Examples:
    | outcome                  | rung | card                                         | passDays | mastery                                   |
    | passed                   | 3    | one L3 review card, due in 2 days            | 1        | is mastered until it is answered (GRD-15) |
    | likely known, untested   | 3    | one L3 review card, due at the date given    | 1        | is mastered until it is answered (GRD-15) |
    | a close miss             | 2    | one new L2 card, due now                     | 0        | is not mastered                           |
    | probably known, untested | 2    | one new L2 card, due now                     | 0        | is not mastered                           |
    | failed                   | 1    | a new L1 card, as for a fresh item           | 0        | is not mastered                           |
    | not placed               | 1    | a new L1 card, as for a fresh item           | 0        | is not mastered                           |

Scenario: a review seed comes back within days, never sooner than 2
  Given an item seeded as an L3 review
  Then its card's stability is its whole days until due, at least 2
    And without a due date given it is due in 2 days

Scenario: a review seed's confirmation falls on a later day than the test
  Given an item seeded today as passed, or as likely known
  Then it is first due at least 2 days on, so its first answer is on a later day than the test
  When that first answer is an L3 pass
  Then it has two L3 pass days and is mastered for good

Scenario: a pass on the test day itself does not confirm it
  Given an item seeded today as passed, or as likely known
  When its first answer is an L3 pass later the same day
  Then it has one L3 pass day and is not mastered
```

## Scheduling

### GRD-20 Every answer is scheduled by FSRS, deterministically
Up: PRD-04

```gherkin
Scenario: better answers come back later
  Given a new card
  Then a Good answer is next due later than an Again answer would be

Scenario: a lapse on a review card
  Given an L3 review card
  When it is rated Again
  Then its lapse count goes up by one and it is relearning

Scenario: no randomness in scheduling
  Given the same progress, answer, rating and time
  When the answer is applied twice
  Then both results are identical, interval fuzz and all
```

### GRD-21 Progress is plain data that survives a save
Up: PRD-10

```gherkin
Scenario: a JSON round trip
  Given an item's progress
  When it is written to JSON and read back
  Then it is equal to the original
    And applying the same answer to either gives the same result

Scenario: applying an answer leaves the old progress alone
  When an answer is applied to an item's progress
  Then the progress it was applied to is unchanged
```

## Name cards

### GRD-29 A typed name is rated by correctness and speed
Up: PRD-18, PRD-04

*Why:* typing a name takes a few seconds longer than picking an option.

```gherkin
Scenario Outline: a name answer's rating
  Given a name question
  When the learner gives <answer> after <seconds> s
  Then the answer is rated <rating>
  Examples:
    | answer                                  | seconds | rating |
    | another country                         | 2       | Again  |
    | "I don't know"                          | 3       | Again  |
    | the country                             | 7.999   | Easy   |
    | the country                             | 8       | Good   |
    | the country                             | 20      | Good   |
    | the country                             | 20.001  | Hard   |
    | the country, picked from "did you mean" | 5       | Easy   |

Scenario: the time runs to the answer that is graded
  Given the learner typed text that matched nothing, then typed again
  Then the time is from the question's start to the answer that was graded

Scenario: an impossible answer time is an error
  When a name answer is graded with a negative or not-a-number time
  Then grading fails with a range error
```

### GRD-30 A name card has one rung and never climbs
Up: PRD-18, PRD-03

```gherkin
Scenario: answers schedule its one card
  Given a name card answered on many days, at every rating
  Then it stays at its one rung, with one card, scheduled by FSRS
    And it is introduced by its first answer (GRD-17)
    And its country's rung, run, pass days and mastery are unchanged

Scenario: a name card is never mastered
  Then it counts as learning once answered, and never as mastered
```

### GRD-31 A flag for study is a miss at the item's current rung
Up: PRD-20, PRD-04, PRD-03

*Why:* "I didn't really know that one" is what a miss means, so a flag is scheduled exactly as a
miss in study: no rule of its own.

```gherkin
Scenario Outline: a flag on an introduced item
  Given an introduced place at L<rung> whose run is <run>, last answered yesterday
  When the learner flags it from a game
  Then it is rated Again at L<rung>, counted, and it is at L<to>
  Examples:
    | rung | run   | to |
    | 1    | Good  | 1  |
    | 2    | empty | 2  |
    | 2    | Again | 1  |
    | 3    | empty | 3  |
    | 3    | Again | 2  |

Scenario: it comes back the answer gap after the flag
  Given an introduced place flagged at 10:00
  Then it is next due at 12:00, at its current rung (GRD-14)

Scenario: a flag within the answer gap of a counted answer
  Given a place answered in a session at 09:30, and counted
  When it is flagged at 10:00
  Then the flag is not counted (GRD-27): its card is rescheduled, its run is unchanged
    And it is next due at 12:00

Scenario: a mastered place
  Given a place mastered by L3 passes on two days, at L3 with an empty run
  When it is flagged
  Then it is still mastered and not relearning, with one miss counted
  When it is flagged, or missed at L3, again at least the answer gap later
  Then it drops to L2 and is relearning (GRD-28)

Scenario: a placement review seed never answered
  Given a place a test-out passed, never answered
  When it is flagged
  Then it is no longer mastered, as for an Again confirmation (GRD-15)

Scenario: a flag introduces nothing
  Given an introduced place
  When it is flagged
  Then its introduction time is unchanged, so it counts toward no day's new items
    And the miss is logged as an answer marked as a flag (STO-24)
```

## Multiple-choice options

### GRD-22 A question offers the answer and three wrong options, shuffled
Up: PRD-03

```gherkin
Scenario: the options
  Given an item with at least three candidates for wrong options
  When its multiple-choice options are built
  Then they are the item and three wrong options, each exactly once
    And the item can be in any of the four positions

Scenario: the same seed gives the same question
  Given the same item, candidates and seed
  When the options are built twice
  Then the wrong options and their order are the same both times
    And over many seeds the chosen wrong options vary
```

### GRD-23 Wrong options are drawn from the candidates nearest the item
Up: PRD-03

*Why:* nearby wrong options make the learner tell neighbours apart, but a fixed set of the very
nearest would become memorable.

```gherkin
Scenario: drawn from the six nearest
  Given an item with twelve candidates at increasing distances
  When three wrong options are chosen
  Then they are three different candidates from the six nearest, never the item itself

Scenario: ties in distance go by id
  Given several candidates at the same distance
  Then the nearer pool takes the lower ids first

Scenario: too few candidates
  Given fewer candidates than wrong options wanted
  Then every candidate is used
    And with no candidates there are no wrong options
```

### GRD-24 No two options read the same
Up: PRD-03

```gherkin
Scenario: names are distinct
  Given candidates that share a name with each other or with the item
  When the candidate pool is built
  Then a candidate named like the item is left out
    And of candidates sharing a name, only the one nearest the item is kept
```

### GRD-25 Which items can be wrong options, per tier
Up: PRD-03

```gherkin
Scenario: a country
  Given a country question
  Then the candidates are every other country

Scenario: a region
  Given a region question
  Then the candidates are the other regions of its country that contain places

Scenario: a place widens its pool until it has enough
  Given a place question
  Then the candidates are the other places in its region
    But with fewer than three distinctly named ones, the other places in its country
    But with fewer than three of those too, every other place
    And a place with no region starts from its country

Scenario: a place too near the answer is never offered
  Given another place within 25 km of the question's place
  Then it is never a candidate, since a tap there would grade Easy for the answer
```

## Randomness

### GRD-26 Randomness is seeded and repeatable
Up: PRD-06

*Why:* a question rebuilt from its stored seed, after a reload, shows the same options in the same
order.

```gherkin
Scenario: the seeded generator
  Given a seed
  Then the generator gives the same sequence every time for that seed
    And a different sequence for a different seed
    And every number it gives is at least 0 and below 1
```
