# Games (GAM)

The Play page and its games. A game uses the study exercises' globe and tap, but keeps nothing
and changes no study progress, except when the learner flags a place for study (PRD-20).

## The Play page

### GAM-01 The Play page lists the games
Up: PRD-19, PRD-17

```gherkin
Scenario: the page
  When the learner opens Play
  Then it is headed Play and lists the games, each with its name, a line on how it plays, and a button to start it
    And Five Taps is the one game listed
    And the page sets nothing on the globe (GLB-13)
  When they start Five Taps
  Then its first round starts
```

## Five Taps

### GAM-02 A game is five rounds, from easy to hard
Up: PRD-19

A place's difficulty is maptap's level for it (CUR-20).

```gherkin
Scenario Outline: the rounds
  Given a new game of Five Taps
  Then round <round> asks a <difficulty> place, one maptap rates level <levels>, and counts ×<multiplier>
  Examples:
    | round | difficulty | levels | multiplier |
    | 1     | easy       | 1 or 2 | 1          |
    | 2     | easy       | 1 or 2 | 1          |
    | 3     | medium     | 3      | 2          |
    | 4     | hard       | 4 to 8 | 3          |
    | 5     | hard       | 4 to 8 | 3          |

Scenario: the places
  Then each round's place is drawn at random, every place of its difficulty as likely as any other
    And it can be any place in the data, whatever the learner's progress, locked or not
    And a game never asks a country or a region
    And no place is asked twice in one game
    And the same random draws give the same game

Scenario: the committed data
  Then every difficulty has more places than a game asks of it
```

### GAM-03 A round is a tap on the bare globe, as at L3
Up: PRD-19, PRD-01

*Why:* in maptap every round starts from the whole globe. Easing out from where the last reveal
left the camera, as study does (EXR-10), would hint where the last place was.

```gherkin
Scenario: a round
  Given a Five Taps round starts
  Then the prompt names the place as maptap does (EXR-24), with the round's number, difficulty and multiplier, and the game's points so far
    And the globe is bare, as at L3: no borders and no highlight (EXR-01), and no name or hint (EXR-08)
    And the camera goes to the whole world at the opening view, whatever the last round's reveal left
  When the learner presses and holds a point until the ring fills
  Then that point is the round's answer, as at L3 (EXR-07)
    And a short tap only shows the hint to press and hold
```

### GAM-04 A round's reveal adds its points
Up: PRD-19, PRD-01

*Why:* the score is the verdict: a game round has no correct or incorrect, so its reveal leaves
out the study reveal's verdict line.

```gherkin
Scenario: the reveal
  Given a round answered by a hold
  Then the reveal is the study reveal without its verdict line: how far off the tap was and maptap's score,
    the place marked and named, the tap and the line between them, and the camera's framing (EXR-14 to EXR-16)
    And it says neither correct nor incorrect
    And it also shows the round's points, which are maptap's score times the round's multiplier, and the game's total so far

Scenario Outline: a round's points
  Given round <round>
  When the tap scores <score>
  Then the round's points are <points>
  Examples:
    | round | score | points |
    | 1     | 100   | 100    |
    | 2     | 81    | 81     |
    | 3     | 81    | 162    |
    | 4     | 0     | 0      |
    | 5     | 100   | 300    |

Scenario: Next
  When the learner presses Next, or Space or Enter (EXR-17)
  Then the next round starts, with focus on it
    And after the fifth round's reveal, the breakdown shows, with focus on its heading
```

### GAM-05 The game ends in a breakdown
Up: PRD-19

```gherkin
Scenario: the breakdown
  Given the fifth round's reveal, and the learner presses Next
  Then each round is listed in order with its place, how far off the tap was (EXR-14), maptap's score, its multiplier and its points
    And the game's total is shown out of 1000

Scenario Outline: the total
  Given rounds scoring <scores>, in order
  Then the total is <total>
  Examples:
    | scores                  | total |
    | 100, 100, 100, 100, 100 | 1000  |
    | 81, 90, 50, 20, 0       | 331   |
    | 0, 0, 0, 0, 0           | 0     |

Scenario: play again
  When the learner presses Play again
  Then a new game starts at round 1 with places drawn afresh, the camera at the whole world
    And nothing is left on the globe from the last game
```

### GAM-06 A game is never kept, and there is no limit
Up: PRD-19, PRD-17

```gherkin
Scenario: games are unlimited
  Given the learner has played any number of games today
  Then they can start another
    And games count toward no daily limit, the new-item limit included

Scenario: a reload starts a new game
  Given a game at round 3, or on its breakdown
  When the learner reloads
  Then a new game starts at round 1
    And flags already given stay saved

Scenario: a running game has a way out
  Given a round's question or reveal is showing
  Then beside the round number a link says it leaves for Play

Scenario: leaving mid-game
  Given a game in progress
  When the learner follows that link, or a link in the bar
  Then the game is dropped: opening Five Taps again starts a new game
    And no hold ring or reveal is left on the globe

Scenario: nothing about a game is stored
  When a game ends
  Then no score, history or best score is stored, and the export holds none
```

### GAM-07 A game changes no study progress, except by a flag
Up: PRD-19, PRD-20

```gherkin
Scenario: a game without flags
  Given the learner has progress
  When they play a game through without flagging anything
  Then every item's progress, the answer log and Home's numbers are as they were
```

## Flagging a place for study

### GAM-08 Each round's place can be flagged for study
Up: PRD-20

*Why:* a lucky tap near a place the learner could not really place should not pass as known.

```gherkin
Scenario: where the button is
  Then each round's reveal has a button that says the learner didn't really know the place
    And so does each row of the breakdown, for that round's place

Scenario Outline: what a flag does
  Given a round's place that is <state>
  When the learner presses its button
  Then <outcome>
  Examples:
    | state                                                                | outcome                                                                                                                         |
    | started: answered in a session, or put in review by a placement test | it is recorded as a miss (GRD-31), and a line says it comes back for review in 2 hours                                         |
    | unlocked and never answered                                          | it goes to the front of the new items without being introduced (CUR-27, SES-33), and a line says it is next among the new items |

Scenario: a locked place
  Given a round's place is locked
  Then its button is disabled
    And beside it, it says what unlocks the place, as the place's row on Progress does (SCR-14): mastering its region or country, or the gate's count of countries

Scenario: once per game
  When the learner flags a round's place, on its reveal or its breakdown row
  Then the button reads as flagged and is disabled in both places for the rest of the game
  When a later game asks the same place
  Then it can be flagged again: another miss, or to the front of the new items again

Scenario: a flag is saved like an answer
  When the learner flags a place
  Then the flag is saved in turn with the answers, and a failed save shows the banner and is retried (STO-02, STO-03)
```

### GAM-09 Five Taps fits a phone
Up: PRD-19, PRD-09

```gherkin
Scenario: phone width
  Given a phone-width screen
  When a round's reveal shows with its flag button and a locked place's reason, and when the breakdown shows
  Then everything is within the column at a 16px gutter, and nothing scrolls sideways
```
