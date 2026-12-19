# Exercises (EXR)

The three exercise types as the learner sees them on the shared globe: what each shows, where it
puts the camera, the reveal after an answer, and how an answer becomes a result for the scheduler.
How a result is rated (thresholds, speeds) is in `grading.md`.

## The three exercise types

### EXR-01 Each rung sets up its own globe and way to answer
Up: PRD-03, PRD-08

```gherkin
Scenario Outline: a question's globe and answer by rung
  Given an item asked at rung <rung>
  When the question starts
  Then the globe shows <globe>
    And the learner answers by <answer>
  Examples:
    | rung | globe                                                              | answer                                      |
    | L1   | the item shaded (a place as a dot) with its tier's context borders | choosing its name from the options          |
    | L2   | the borders of the item's tier                                     | pressing and holding where it is            |
    | L3   | imagery only: no borders, no highlight (a region: see EXR-02)       | pressing and holding where it is            |
```

### EXR-02 The borders drawn follow the item's tier
Up: PRD-03, PRD-08

*Why:* the region tier tests where in its country a region lies, not where on the globe. An
overseas region's island shows in its country's outline; that give-away is accepted (L2 has it
too).

```gherkin
Scenario Outline: context borders at L1 and borders at L2
  Given a <tier> item
  When it is asked at L1 or L2
  Then the borders drawn are <borders>
  Examples:
    | tier                                   | borders                                         |
    | country                                | every country's border                          |
    | region                                 | its country's outline and its region borders    |
    | place in a country with a regions tier | its country's outline and its region borders    |
    | place in a country without one         | its country's outline alone                     |

Scenario: a region at L3 is asked within its country's outline
  Given a region item
  When it is asked at L3
  Then its country's outline is drawn, and no region borders and no other country's border
    And a country or a place at L3 still has no borders at all
```

### EXR-03 The L1 prompt says what is shown
Up: PRD-03

```gherkin
Scenario Outline: the multiple-choice prompt by tier
  Given a <tier> item asked at L1
  When the question starts
  Then the prompt asks <asks>
  Examples:
    | tier    | asks                                                    |
    | country | which country is highlighted                            |
    | region  | which region of its country is highlighted (of France, of the United States) |
    | place   | which place is marked                                   |
```

### EXR-04 L1 offers the item and three wrong names
Up: PRD-03

```gherkin
Scenario: four options
  Given an item with at least three possible wrong options
  When it is asked at L1
  Then four options show: its own name and three wrong ones, each once
    And the order and the wrong ones are the same for the same question seed

Scenario: fewer options when the tier is small
  Given an item with only two possible wrong options
  When it is asked at L1
  Then three options show: its own name and both wrong ones
```

### EXR-06 L1 is graded on the first choice
Up: PRD-03, PRD-04

```gherkin
Scenario: the first choice is the answer
  Given an L1 question
  When the learner chooses an option
  Then it is graded at once and reported once
    And the right option is marked, and so is the chosen one if it was wrong
    And the options are then disabled

Scenario: later choices change nothing
  Given an answered L1 question
  When the learner clicks another option
  Then the verdict, the marks and the reported result stay as they were
```

### EXR-07 L2 and L3: pressing and holding the globe answers
Up: PRD-01, PRD-03

*Why:* as on maptap, one gesture picks the point and commits to it; a separate pin and Confirm
button made every answer two steps. The point held is the question's tap, as `grading.md` and the
reveal call it.

```gherkin
Scenario: a hold answers
  Given an unanswered L2 or L3 question
  When the learner presses a point on the globe and holds until the ring around it fills (GLB-41)
  Then that point is graded and reported once
    And there is no pin and no Confirm button at any point

Scenario: a short tap says how to answer
  Given an unanswered L2 or L3 question
  When the learner taps the globe and lets go before the ring fills
  Then nothing is graded or reported
    And a hint says to press and hold to answer, and stays until the question is answered

Scenario: holds after the answer are ignored
  Given an answered L2 or L3 question
  When the learner presses and holds the globe
  Then no ring shows and the reported result is unchanged
```

### EXR-24 A tap question names a region with its country
Up: PRD-01, PRD-03

*Why:* maptap names a place with its country (and its region where it gives one), so the
learner is never asked to find a name anywhere on Earth. A region is asked the same way.

```gherkin
Scenario Outline: the name a tap question asks for
  Given a <tier> item asked at L2 or L3
  When the question starts
  Then the prompt asks the learner to tap <named>
  Examples:
    | tier    | named                                                   |
    | country | its name (France)                                       |
    | region  | its name, then its country's (Texas, United States)     |
    | place   | maptap's name for it, unchanged (Abilene, Texas, USA)   |

Scenario: a wrong answer names a region with its country
  Given a region question at any rung
  When it is answered incorrectly
  Then the verdict says which region it was, with its country (Bretagne, France)
    And the name shown on the globe at its answer point is the region's alone
```

### EXR-25 A territory is named with the state it belongs to
Up: PRD-01, PRD-03

*Why:* maptap lists territories as countries (Bermuda, Guam), and its "United Kingdom" is only
Gibraltar and the British bases on Cyprus. The bare name sent the learner to the wrong place, or
asked them to remember what it meant.

```gherkin
Scenario Outline: a country's name carries its state, or its note, in brackets
  Given the country <country>
  When the app names it
  Then the name is <named>
  Examples:
    | country                                          | named                                           |
    | Bermuda, which belongs to the United Kingdom     | Bermuda (UK)                                    |
    | Guam, which belongs to the United States         | Guam (US)                                       |
    | Greenland, which belongs to Denmark              | Greenland (Denmark)                             |
    | the United Kingdom, whose note says what it covers | United Kingdom (Gibraltar and the Cyprus bases) |
    | France, which belongs to no other state          | France                                          |

Scenario: a question names the country the same way throughout
  Given a country item that belongs to another state
  When it is asked at any rung and answered
  Then the L1 options offer its bracketed name, and an L2 or L3 question asks the learner to tap it
    And the verdict and the name on the globe at its answer point use it too
    And a place's name in it stays maptap's, unchanged (Hamilton, Bermuda)
```

### EXR-08 Nothing names the item on the globe before the answer
Up: PRD-08

```gherkin
Scenario: an unanswered question
  Given a question that has not been answered
  Then the globe carries no name and no reveal
    And there is no pin and no hint until the first short tap brings the hint (EXR-07)
    And the verdict area is present but empty, so a screen reader announces it when it fills
```

## The camera

### EXR-09 Where a question puts the camera
Up: PRD-08

A country's *main part* is its largest landmass; an item *outside it* is defined in EXR-12. The
*neighbourhood* is the small view around a place (`NEIGHBOURHOOD_VIEW_KM`, GLB-C13); the
*continent view* is the larger view an open-view question opens to (`CONTINENT_VIEW_KM`,
EXR-C06); the *whole world* is the zoom the app opens on. An area *in its surroundings* is a view
centred on its main part, wide enough that the main part takes up a good share of the globe
area's shorter side, never narrower than a floor (the neighbourhood for a country, a smaller one
for a region) and never so wide that the main part shrinks to a speck. The scale, the floors and
the limit are EXR-C06's. A country too large for that fills the whole sphere, centred on it.

*Why:* an L1 learner recognises a highlighted shape by what is around it: the neighbours it
borders and the coast it sits on. Fitted edge to edge, it is only an outline.

```gherkin
Scenario Outline: the camera as a question starts
  Given a <item>
  When it is asked at L1, the camera goes to <L1>
  When it is asked at L2, the camera goes to <L2>
  Examples:
    | item                                   | L1                              | L2                                                                       |
    | country with an area                   | the country in its surroundings | its centre kept, out to the continent view (EXR-10)                      |
    | point-only country                     | the neighbourhood of its point  | its centre kept, out to the continent view (EXR-10)                      |
    | region                                 | the region in its surroundings  | fit its country's main part                                              |
    | region outside its country's main part | the region in its surroundings  | the whole world, centred halfway between the main part and the region   |
    | place                                  | the neighbourhood of the place  | fit its country's main part                                              |
    | place outside its country's main part  | the neighbourhood of the place  | the whole world, centred halfway between the main part and the place    |
    | place in a point-only country          | the neighbourhood of the place  | the neighbourhood of its country's point                                 |

Scenario: an L1 highlight is shown among its neighbours
  Given a country or region with an area asked at L1
  When the camera settles
  Then its main part is centred and whole, with a wide band of what surrounds it in view on every
    side (unless it fills the whole sphere)
    And however small it is (Monaco, a city district), it still shows as a shape, never a speck

Scenario: an item outside the main part stays in view at L2
  Given a region or place outside its country's main part
  When it is asked at L2
  Then its answer point is well on the near side of the globe and inside the globe's area

Scenario Outline: a region at L3 is framed as at L2
  Given a <region>
  When it is asked at L3
  Then the camera goes to <view>, as it does at L2
  Examples:
    | region                                 | view                                                                   |
    | region                                 | fit its country's main part                                            |
    | region outside its country's main part | the whole world, centred halfway between the main part and the region |
```

### EXR-10 An open-view question keeps the centre and zooms out to the continent view
Up: PRD-01, PRD-08

An *open-view question* is a country question at L2 or L3, or a place question at L3: the
learner finds the answer on the globe from wherever it is looking.

*Why:* in a maptap round the globe stays where the last question left it, and the camera never
hints where to look. The reveal leaves it close up on the last answer, though, and from there the
learner would have to zoom out by hand before panning to the next guess; jumping to a fixed view
instead would start every guess from the same place.
So an open-view question eases out to the continent view around the same centre, and never pans.
maptap never asks a region, so an L3 region is framed on its country instead (EXR-09).

```gherkin
Scenario: an open-view question after a close-up
  Given the camera shows less than the continent view, as the reveal of the last answer leaves it
  When an open-view question starts
  Then the camera eases out until it shows about the continent view across the globe's shorter side
    And its centre stays where it was

Scenario: a view already as wide as the continent view
  Given the camera shows the continent view or more
  When an open-view question starts
  Then the camera does not move

Scenario: Next while the reveal is still flying
  Given the camera is flying to a reveal's framing
  When the learner presses Next and the next question is an open-view question
  Then the flight stops where it has reached
    And the camera eases out from there to the continent view, its centre where the flight stopped,
      unless it already shows that much or more

Scenario: the learner takes the globe while it eases out
  Given the camera is easing out for an open-view question
  When the learner presses or drags the globe
  Then the easing stops where it has reached
    And the learner's own move takes over

Scenario: the first question a page shows
  Given a page opens on an open-view question
  When it starts
  Then the camera goes to the whole world first
    And L1 questions, L2 region and place questions, and L3 region questions make their own move
      whether or not they open a page
```

### EXR-11 A new question's move replaces the reveal's flight
Up: PRD-08

```gherkin
Scenario: Next while the reveal is still flying
  Given the camera is flying to a reveal's framing
  When the learner presses Next
  Then the camera ends at the next question's own view, not the reveal's
```

### EXR-12 What lies outside a country's main part
Up: PRD-08

```gherkin
Scenario: overseas and far-off items are set apart
  Given a region or place whose answer point lies beyond its country's main part and a margin around it
  Then it counts as outside the main part (Hawaii and Réunion do; Bretagne does not)
    And a country itself never does
```

## The reveal

### EXR-13 The verdict in plain words
Up: PRD-01, PRD-04

The reveal says how the answer went without naming the scheduler's ratings.

```gherkin
Scenario Outline: the verdict for each outcome
  Given a question answered <how>
  Then the verdict reads as <verdict> in <colour>
    And when it is incorrect, it also says which item it was
  Examples:
    | how                                            | verdict                  | colour |
    | with the right option, fast                    | correct, spot on         | green  |
    | with the right option                          | correct                  | green  |
    | with the right option, slowly                  | correct, slow            | green  |
    | with a tap rated Easy                          | correct, spot on         | green  |
    | with a tap rated Good                          | correct                  | green  |
    | with a tap that is a near miss (rated Hard)    | incorrect, near miss     | yellow |
    | with a wrong option, or a tap rated Again      | incorrect                | red    |
```

### EXR-14 How far off, and maptap's score
Up: PRD-01

```gherkin
Scenario Outline: the distance line after a tap
  Given a tap answer to a <tier> item, <km> km off
  Then the reveal says <wording>
    And beside it shows maptap's score for the tap
  Examples:
    | tier    | km      | wording                       |
    | country | 0       | the tap is inside the border  |
    | region  | 4.06    | 4.1 km outside the border     |
    | country | 18840.4 | 18,840 km outside the border  |
    | place   | 0       | 0.0 km away                   |
    | place   | 21      | 21 km away                    |

Scenario Outline: distances are rounded before they are formatted
  Given a distance of <km> km
  Then it reads <shown>
  Examples:
    | km     | shown |
    | 9.97   | 10    |
    | 9.94   | 9.9   |
    | 0      | 0.0   |
    | 1234.4 | 1,234 |

Scenario: a multiple-choice answer
  Given an L1 question answered
  Then the reveal shows no distance and no score
```

### EXR-15 The reveal on the globe
Up: PRD-08

```gherkin
Scenario: after any answer
  Given a question has been answered
  Then the target is outlined (a place is dotted)
    And the item's name shows on the globe at its answer point
    And no hold ring and no hint are left

Scenario: after a tap
  Given an L2 or L3 question answered by a tap
  Then the tap and the answer point are marked, with a line between them

Scenario: after a choice
  Given an L1 question answered
  Then there is no tap, answer point or line, and the shading stays
```

### EXR-16 Where the reveal puts the camera
Up: PRD-01, PRD-08

```gherkin
Scenario Outline: the camera after a tap's answer
  Given a tap <distance> from the answer point
  When the hold on it answers the question
  Then the camera <moves>
  Examples:
    | distance                    | moves                                                                                   |
    | up to 5,000 km              | frames the tap, the answer point and (for a country or region) its whole outline       |
    | over 5,000 km, up to 9,000  | shows the whole globe, centred halfway between the tap and the answer point            |
    | over 9,000 km               | shows the whole globe, centred on the answer point                                      |

Scenario: after a choice
  Given an L1 question answered
  Then the camera does not move
```

### EXR-17 Next starts a fresh question
Up: PRD-03, PRD-06

*Why:* the Next button has focus when the reveal shows, but a click on the panel or a Tab can take
focus away from it, and the keys still move on. A key held down never skips a question unseen.

```gherkin
Scenario: the next question starts clean
  Given an answered question
  When the learner presses Next
  Then the next question shows with an empty verdict, no marked or disabled options and no hint
    And the globe has no name and no reveal left from the last one
    And the next question makes its own camera move

Scenario: Space or Enter is Next
  Given an answered question
    And focus is not on a link, a button, or a field that takes typing
  When the learner presses Space or Enter
  Then it is the same as pressing Next once, and the page does not scroll

Scenario Outline: a key that is not Next
  Given <state>
  When the learner presses <key>
  Then the question stays as it is, and the key does what it would have done anyway
  Examples:
    | state                                                               | key                                       |
    | an unanswered question                                              | Space or Enter                            |
    | an answered question, with focus on another button or a link        | Space or Enter                            |
    | an answered question                                                | Space or Enter with Ctrl, Alt or Meta held |
    | an answered question just moved on from by Space, the key still held | Space, repeating while held down          |
```

## The answer as a result

### EXR-18 A multiple-choice answer's result
Up: PRD-04

```gherkin
Scenario: a choice becomes a result
  Given an L1 question
  When the learner chooses an option
  Then the result is correct exactly when the item's own name was chosen
    And its rating is by speed (see grading.md), timed from when the question first showed
    And it has no distance and no score

Scenario: a slow right answer
  Given an L1 question left for longer than the slow limit
  When the learner chooses the right option
  Then the result is correct and rated Hard, and the verdict says it was slow
```

### EXR-19 A tap's result
Up: PRD-01, PRD-04

```gherkin
Scenario: a held tap becomes a result
  Given an L2 or L3 question answered by a hold
  Then the rating is the tap's grade for the item's tier (see grading.md)
    And the result is correct only when that rating is Good or Easy, so a near miss is not
    And its distance is from the place's point, or outside the country's or region's border (0 inside)
    And its maptap score is from the answer point, and 100 inside the target
```

## The item

### EXR-20 What an item targets
Up: PRD-01, PRD-03

```gherkin
Scenario Outline: an item's target
  Given a <tier> item
  Then it is tapped against <target>
    And it belongs to <country>
  Examples:
    | tier    | target                                                                      | country       |
    | country | its outline, with its answer point at the centre of its main part           | itself        |
    | region  | its outline, with its own answer point                                      | its country   |
    | place   | its point                                                                   | its country   |
```

### EXR-21 Same-named sibling regions count as one
Up: PRD-01

*Why:* the learner can't tell two regions apart by a name they share.

```gherkin
Scenario: a region shares its name with another of its country's regions
  Given a region whose name another region of the same country also has
  When a tap lands inside that other region
  Then it counts as inside the target: 0 km off and maptap 100
```

### EXR-22 An item that cannot be built is an error
Up: PRD-03

```gherkin
Scenario Outline: the item is not built
  Given <case>
  When the item is built
  Then it fails with an error rather than showing a broken question
  Examples:
    | case                                                                      |
    | an unknown id, or an id with an unknown tier or no tier                    |
    | a region or regions-tier place without its country's regions data         |
    | another country's regions data, or empty regions data                      |
    | a place in a country with a regions tier whose region is not in the data   |
```

## Typed country names

### EXR-26 A typed name is matched to a country, or offered back
Up: PRD-18

Matching ignores letter case, accents, punctuation, extra spaces and a leading "the"; it reads
"&" as "and" and "St" as "Saint", and it knows a country by its name, its name without the
bracket (EXR-25) and the other names it is commonly called. A name two countries share, such as
"Congo", is never taken as either: both are offered back.

```gherkin
Scenario Outline: what typed text matches
  When the learner types <text>
  Then it <matches>
  Examples:
    | text                                            | matches                                    |
    | france, FRANCE, or France with spaces around it | is France, exactly                         |
    | cote divoire                                    | is Côte d'Ivoire, exactly                  |
    | Ivory Coast                                     | is Côte d'Ivoire, exactly, by another name |
    | USA, or America                                 | is the United States, exactly              |
    | Turkey                                          | is Türkiye, exactly                        |
    | Georgia                                         | is Georgia (Country), exactly              |
    | Bermuda, or Bermuda (UK)                        | is Bermuda, exactly                        |
    | St Lucia                                        | is Saint Lucia, exactly                    |
    | Trinidad & Tobago                               | is Trinidad and Tobago, exactly            |
    | The Gambia                                      | is Gambia, exactly                         |
    | Frnace                                          | is offered back as France                  |
    | Phillipines                                     | is offered back as the Philippines         |
    | Malt                                            | is offered back as Mali and as Malta       |
    | Congo, or Korea                                 | is offered back as both countries so named |
    | Atlantis                                        | matches nothing                            |
    | nothing, or only spaces                         | is empty                                   |

Scenario: a near miss is never taken as an exact match
  When the learner types a name one letter off a country's
  Then it is offered back, not taken
```

### EXR-27 A name question shades the country and asks for its name
Up: PRD-18, PRD-08

```gherkin
Scenario: the question
  Given a country's name card
  When it is asked
  Then the globe and the camera are as for the country at L1 (EXR-01, EXR-09): shaded among every country's borders, a point-only country as its small disc near its point
    And the prompt asks which country this is, with a text field, a submit button and an "I don't know" button
    And no options are offered, and nothing names it on the globe (EXR-08)
    And the field has focus, and the browser offers no autocomplete or autocorrection
```

### EXR-28 Only an exact name is taken; a near one is offered back
Up: PRD-18

```gherkin
Scenario Outline: what a submission does
  Given an unanswered name question
  When the learner submits text that <is>
  Then <outcome>
  Examples:
    | is                                             | outcome                                                                                    |
    | empty (EXR-26)                                 | nothing happens, and nothing is graded                                                     |
    | an exact match for a country (EXR-26)          | it is graded at once as that country                                                       |
    | offered back as one or more countries (EXR-26) | "did you mean" offers each of them as a button, and nothing is graded                      |
    | a match for nothing                            | it says no country is called that, to try again or say they don't know; nothing is graded |

Scenario: picking a suggestion
  Given "did you mean" offers France
  When the learner picks France
  Then the answer is graded as France

Scenario: typing again replaces the suggestions
  Given "did you mean" is showing
  When the learner changes the text
  Then the suggestions go, and the next submission is judged afresh

Scenario: giving up
  When the learner presses "I don't know", with or without text typed
  Then the answer is graded as incorrect

Scenario: one answer per question
  Given an answered name question
  Then the field and its buttons are disabled, keeping what was typed, and another submission changes nothing
```

### EXR-29 The name question's reveal
Up: PRD-18, PRD-01

```gherkin
Scenario Outline: the reveal
  Given a name question answered with <answer>
  Then the verdict is as for its rating (EXR-13), and <then>
    And the shading stays, the country is outlined and its name shows at its answer point, as after a choice (EXR-15)
    And there is no distance and no score
  Examples:
    | answer          | then                                                          |
    | the country     | nothing more                                                  |
    | another country | it names the country it is, and the country the learner named |
    | "I don't know"  | it names the country it is                                    |

Scenario: a territory is named with its state
  Given Bermuda's name card, answered
  Then the reveal names it Bermuda (UK), as everywhere (EXR-25)
```

### EXR-30 Enter submits, then Next, never both at once
Up: PRD-18, PRD-06

```gherkin
Scenario: Enter in the field submits
  Given an unanswered name question with text typed
  When the learner presses Enter
  Then the text is submitted
    And Space in the field types a space

Scenario: the Enter that answers does not also move on
  When the learner answers with Enter and keeps it held
  Then the reveal stays, with Next focused
  When they press Enter or Space again
  Then it is Next (EXR-17)
```

### EXR-31 A phone's keyboard does not hide the question
Up: PRD-18, PRD-09
Verified: manual — Playwright cannot raise a soft keyboard; checked in a phone browser. The page's viewport setting that shrinks the layout above the keyboard (`interactive-widget=resizes-content`) is unit-tested

```gherkin
Scenario: the keyboard is up
  Given a phone-width screen and a name question with the field focused
  When the on-screen keyboard opens
  Then the prompt, the field, its buttons and any message stay visible above the keyboard
    And the shaded country stays on screen
    And nothing scrolls sideways
```

### EXR-32 A name question and its suggestions fit a phone
Up: PRD-18, PRD-09

```gherkin
Scenario: phone width
  Given a phone-width screen
  When a name question shows, with "did you mean" offering three countries
  Then everything is within the panel at a 16px gutter, and nothing scrolls sideways
```

## Layout

### EXR-23 No sideways scroll at phone width
Up: PRD-09

```gherkin
Scenario: every rung at phone width
  Given a 360 px wide screen
  When a country, a region or a place is asked at L1, L2 or L3
  Then the page does not scroll sideways
```
