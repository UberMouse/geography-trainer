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
    And the games are Five Taps, then Hot & Cold
    And the page sets nothing on the globe (GLB-13)
  When they start Five Taps
  Then its first round starts
  When they start Hot & Cold instead
  Then a new game starts with no guesses, the camera at the whole world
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
out the study reveal's verdict line. The borders and the tap's country show where a miss went;
the question itself stays bare (GAM-03).

```gherkin
Scenario: the reveal
  Given a round answered by a hold
  Then the reveal is the study reveal without its verdict line: how far off the tap was and maptap's score,
    the place marked and named, the tap and the line between them, and the camera's framing (EXR-14 to EXR-16)
    And it says neither correct nor incorrect
    And it also shows the round's points, which are maptap's score times the round's multiplier, and the game's total so far
    And the globe draws every country's border, as at L2 for a country (EXR-02), with the reveal on top
    And the next round's question is bare again

Scenario Outline: where the tap landed
  Given a round answered by a hold <where>
  Then under the distance and score the reveal says <says>
  Examples:
    | where                                  | says                  |
    | in Poland                              | `Your tap: Poland`    |
    | in the sea, in no country or territory | `Your tap: in the sea` |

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

## Flagging for study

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

## Hot & Cold

### GAM-10 A game hides one country or territory
Up: PRD-21, PRD-19

```gherkin
Scenario: the hidden country
  Given a new game of Hot & Cold
  Then one of the app's countries and territories is hidden, every one as likely as any other
    And it can be any of them, whatever the learner's progress, a territory or a tiny island included
    And the same random draw hides the same country

Scenario: games are unlimited and never kept
  Given the learner has played any number of games
  Then they can start another, and each hides a country drawn afresh
    And no game, guess or result is stored, and the export holds none
  When the learner reloads mid-game or on its end
  Then a new game starts with no guesses, and flags already given stay saved

Scenario: leaving
  Given a game in progress
  When the learner follows the link back to Play, or a link in the bar
  Then the game is dropped and nothing of it is left on the globe

Scenario: no study progress changes without a flag
  When the learner plays a game through, won or given up, flagging nothing
  Then every item's progress, the answer log and Home's numbers are as they were
```

### GAM-11 A guess is a typed name, matched as the name card matches it
Up: PRD-21, PRD-18

```gherkin
Scenario Outline: what a submission does
  Given a game in progress
  When the learner submits text that <is>
  Then <outcome>
  Examples:
    | is                                                       | outcome                                                                                 |
    | empty (EXR-26)                                           | nothing happens                                                                         |
    | an exact match for a country not yet guessed (EXR-26)    | it is guessed: drawn, listed and counted, the field emptied and still focused           |
    | an exact match for a country already guessed             | it says that country was already guessed; nothing is counted, drawn or moved           |
    | offered back as one or more countries (EXR-26)           | "did you mean" offers each as a button; nothing is guessed until one is picked          |
    | a match for nothing                                      | it says no country or territory is called that; nothing is counted                      |

Scenario: picking a suggestion
  Given "did you mean" offers France
  When the learner picks France
  Then France is guessed, unless it was already, which is said instead

Scenario: a shared name
  When the learner types Congo
  Then both Congos are offered, and neither is guessed

Scenario: a name the data uses narrowly
  When the learner guesses UK
  Then United Kingdom is guessed, listed and named as "United Kingdom (Gibraltar and the Cyprus bases)"

Scenario: typing again
  Given "did you mean" or a message is showing
  When the learner changes the text
  Then it goes

Scenario: every country is a guess
  Then any of the app's countries and territories can be guessed, the hidden one included
```

### GAM-12 A guess's distance is border to border
Up: PRD-21

*Why:* a centre-to-centre distance would call Russia far from Finland. The gap between the two
shapes is what "close" means on a map.

```gherkin
Scenario Outline: distances
  Given <hidden> is hidden
  When the learner guesses <country>
  Then its distance is <distance>
  Examples:
    | hidden      | country        | distance                                  |
    | Germany     | Poland         | touching: they share a border             |
    | Brazil      | France         | touching, by French Guiana                |
    | Morocco     | Spain          | touching, by Ceuta and Melilla            |
    | France      | England        | about 33 km, across the Channel           |
    | Türkiye     | Cyprus         | about 63 km                               |
    | Russia      | Canada         | about 1,230 km                            |
    | Spain       | New Zealand    | about 17,170 km                           |

Scenario: a territory is its own shape
  Given Germany is hidden
  When the learner guesses Denmark, then Greenland
  Then Denmark is touching and Greenland is not: each is measured from its own shape

Scenario: shapes closer than the data can tell apart
  When two shapes are less than 1 km apart
  Then they count as touching
```

### GAM-13 Each guess is coloured on the globe by its distance
Up: PRD-21, PRD-08

```gherkin
Scenario Outline: the colours
  When a guess is <distance> from the hidden country
  Then it is filled in the <band> colour, from the deepest red for touching to the palest yellow
  Examples:
    | distance              | band           |
    | touching              | touching       |
    | under 250 km          | under 250 km   |
    | 250 to 1,000 km       | 250–1,000      |
    | 1,000 to 2,500 km     | 1,000–2,500    |
    | 2,500 to 5,000 km     | 2,500–5,000    |
    | 5,000 to 10,000 km    | 5,000–10,000   |
    | 10,000 km or more     | 10,000+        |

Scenario: the legend
  Then a legend in the column shows each band's colour with its distances, closer to farther,
    and the colour of the hidden country

Scenario: small countries
  When the learner guesses a country under 100 km across
  Then it is also shown as a dot in its colour, which shows at the whole world's zoom

Scenario: what the globe shows
  Then every country's and territory's border is drawn, as when studying, and only the guesses are filled
    And nothing marks the hidden country until the game ends

Scenario: the camera
  When a guess is counted
  Then the camera flies to centre it, showing at least 4,000 km around it, or all of it when it is bigger
  When a submission counts nothing
  Then the camera stays
```

### GAM-14 The guesses are listed with their distances
Up: PRD-21

```gherkin
Scenario: the list
  Given guesses Japan (7,800 km), Poland (touching) and Spain (670 km), in that order
  Then the list is Poland, Spain, Japan, closest first, each with its colour, name and distance
    And Spain is marked as the latest guess
    And the count of guesses is 3

Scenario Outline: the line after a guess
  When a guess is counted, <when>
  Then a line names it with its distance, and <says>
  Examples:
    | when                                | says                                                        |
    | as the first guess                  | nothing more                                                |
    | closer than every guess before it   | that it is closer than any guess before                     |
    | as close as the closest so far      | that it is as close as the closest, naming it with its distance |
    | farther than the closest so far     | that it is not as close as the closest, naming it with its distance |
```

### GAM-15 A guessed country can be named on the globe
Up: PRD-21, PRD-08, PRD-09

```gherkin
Scenario: the selected country
  When a guess is counted
  Then it is the selected country: its name and distance show on the globe at it, and it is outlined
  When the learner taps or clicks a guessed country, or its dot
  Then that one is selected instead
  When they tap or click somewhere that is no guess
  Then nothing is selected, and nothing shows

Scenario: pointing
  When the pointer rests on a guessed country, or its dot
  Then its name and distance show at it, and it is outlined, in place of the selected one's
  When the pointer leaves it
  Then the selected country's show again, if one is selected

Scenario: a list row
  When the pointer rests on a row of the list, or it has focus
  Then that country is outlined on the globe and its name and distance show
  When the learner presses the row
  Then it is selected, and the camera flies to it

Scenario: unguessed land
  When the pointer rests on a country not guessed
  Then nothing shows for it, and the selected country's stay

Scenario: after the end
  Given the game has ended
  Then the hidden country is selected
    And pointing, tapping and the list's rows work as before, the hidden country among them
```

### GAM-16 The game ends when the country is found, or given up
Up: PRD-21

```gherkin
Scenario: a win
  When the learner guesses the hidden country
  Then it is filled in the hidden country's colour, named on the globe, and the camera flies to it
    And the heading says it was found and in how many guesses
    And the field and its buttons are disabled, with focus on the heading

Scenario: giving up
  When the learner presses Give up, at any point in the game
  Then the hidden country is drawn in its colour and named, and the camera flies to it
    And the heading names it
    And the guesses stay drawn and listed
    And the field and its buttons are disabled, with focus on the heading

Scenario: play again
  Given the game has ended
  When the learner presses Play again
  Then a new game starts with a country drawn afresh, no guesses, nothing left on the globe, and the camera at the whole world
```

### GAM-17 At the end, the hidden country and the guesses can be flagged for study
Up: PRD-20, PRD-21

```gherkin
Scenario: where the buttons are
  Given a game has ended, won or given up
  Then the hidden country, and each guess, has the button saying the learner didn't really know it (GAM-08)
    And while the game runs there are none

Scenario Outline: what a flag does
  Given a country that is <state>
  When the learner presses its button
  Then <outcome>, as for a place (GAM-08, GRD-31, CUR-27)
  Examples:
    | state                                              | outcome                                                                           |
    | started: answered in a session, or put in review   | it is recorded as a miss at its current rung, and a line says it comes back in 2 hours |
    | never answered                                     | it goes to the front of the new items, and a line says it is next among the new items |

Scenario: a country is never locked
  Then every country's button is enabled until it is pressed

Scenario: once per game
  When the learner flags a country
  Then its button reads as flagged and is disabled for the rest of the game
    And the flag is saved in turn with the answers (STO-02, STO-03)
```

### GAM-18 Hot & Cold fits a phone
Up: PRD-21, PRD-09

```gherkin
Scenario: phone width
  Given a phone-width screen
  When a game shows "did you mean" with three countries, the legend and ten guesses, and when its end shows with every flag button
  Then everything is within the column at a 16px gutter, and nothing scrolls sideways
```

### GAM-19 A phone's keyboard does not hide the guess field
Up: PRD-21, PRD-09
Verified: manual — Playwright cannot raise a soft keyboard; checked in a phone browser. The page's viewport setting that shrinks the layout above the keyboard (`interactive-widget=resizes-content`) is unit-tested

```gherkin
Scenario: the keyboard is up
  Given a phone-width screen with the guess field focused
  When the on-screen keyboard opens, and the learner makes several guesses
  Then the field, its buttons and the line under it stay visible above the keyboard
    And the keyboard stays up between guesses
    And part of the globe stays on screen
```
