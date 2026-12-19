# App shell (SHL)

The frame every page sits in: the layout around the one globe (GLB-01), the pages and their
paths, the app bar, the credits footer, focus and scroll on a new page, the tab titles, and the
sub-path the site is served from.

### SHL-01 On a wide screen the column sits left of the globe
Up: PRD-09

```gherkin
Scenario: a screen at least 768px wide
  When any page is shown
  Then the page's column is a 320px strip at the left, the full height of the screen
    And the globe fills the rest
    And the page scrolls neither down nor sideways
```

### SHL-02 At phone width the globe sits above the panel
Up: PRD-09

```gherkin
Scenario: a screen narrower than 768px
  When a page with the globe is shown
  Then the globe is at the top, at least half the screen's height
    And the column is below it, reaching the bottom of the screen
    And the column's content keeps a 16px gutter at each side
    And nothing scrolls sideways
```

### SHL-03 Settings and Credits hide the globe at phone width
Up: PRD-09, PRD-08

```gherkin
Scenario: a page without the globe on a phone
  Given a screen narrower than 768px
  When Settings or Credits is shown
  Then the globe is hidden and the column fills the screen
  When the learner goes back to a page with the globe
  Then it is the same globe, sized to its area, its camera where it was
```

### SHL-04 The pages and their paths
Up: PRD-07, PRD-05, PRD-06, PRD-10, PRD-16, PRD-19

This table is the one place a path is tied to its page. Other entries name a page, not its path,
or point here.

```gherkin
Scenario Outline: each path shows its page in the column
  When the learner opens <path>
  Then the column shows <page>
    And at phone width the globe is <globe>
  Examples:
    | path                             | page                               | globe  |
    | /                                | Home                               | shown  |
    | /progress                        | Progress                           | shown  |
    | /progress/<country>              | the country's drill-down           | shown  |
    | /progress/<country>/<region>     | the region's drill-down            | shown  |
    | /placement                       | the placement test                 | shown  |
    | /placement/<country>             | the country's test-out             | shown  |
    | /placement/<country>/<region>    | the region's test-out              | shown  |
    | /session                         | a session                          | shown  |
    | /play                            | Play, the list of games            | shown  |
    | /play/five-taps                  | a new game of Five Taps            | shown  |
    | /play/hot-and-cold               | a new game of Hot & Cold           | shown  |
    | /settings                        | Settings                           | hidden |
    | /credits                         | Credits                            | hidden |
    | /playground                      | the playground, in development builds only | shown |

Scenario: an unknown path
  When the learner opens a path that is not one of these
  Then the app replaces it with Home's path and shows Home

Scenario: one dark theme
  When any page is shown
  Then it uses the dark colour scheme
```

### SHL-05 Every page's column ends with the credits footer
Up: PRD-13

```gherkin
Scenario: the footer
  When any page is shown
  Then below the page, its column credits MapTap.gg for the place list and Natural Earth for the boundaries, each linked to its site
    And it links to the Credits page
```

### SHL-06 Every page's column starts with the app bar
Up: PRD-17, PRD-09, PRD-19

*Why:* a page that makes its own way out can have none back to Home (Progress, its drill-down
pages and a failed load are such pages). The bar gives every page the same ways on.

```gherkin
Scenario: the bar
  When any page is shown, while it loads, after its load fails, and during a session, a test or a game
  Then the top of its column shows the app's name, linking to Home, and links to Play, to Progress and to Settings
    And the link to the page shown is marked as the current page, Progress's also on its drill-down pages and Play's on a game
    And the bar stays in view at the top of the column while the column scrolls

Scenario: pages do not repeat the bar
  When a page is shown
  Then it has no links of its own to Home, Play, Progress or Settings
    But a session, a test or a game keeps its own way out, which says where it leads: its link out
      while it runs, and a link back on its summary, its result or its nothing-to-ask message
    And a page keeps its link back up a level: a drill-down page's, a not-found address's and
      an unavailable test-out's link back to the world or to the country (SCR-13, SCR-14, PLC-23)

Scenario: phone width
  Given a phone-width screen
  When any page is shown
  Then the bar fits on one line inside the 16px gutters, and nothing scrolls sideways

Scenario: leaving a session, a test or a game by the bar
  Given a session, a test or a game is in progress
  When the learner follows a link in the bar
  Then it is the same as leaving by its own link: a session is kept for the day (SES-27), a
    test keeps the answers already saved and stores no finished-test marker (PLC-19), and a game
    is dropped (GAM-06)
    And no hold ring or reveal is left on the globe
```

### SHL-07 A new page starts at its top, with focus on it
Up: PRD-17

*Why:* the link that had focus unmounts with the old page, so focus would fall back to the
document and a screen reader would announce nothing.

```gherkin
Scenario: following a link to another page
  Given the column was scrolled down and a link in it had focus
  When the learner follows a link to another page
  Then the column shows the new page from its top
    And focus moves to the new page's main heading, or to the column when the page has none

Scenario: the same page
  When the learner follows the bar's link to the page already shown
  Then nothing moves: the page keeps its scroll and its state
```

### SHL-08 The tab title names the page
Up: PRD-17

```gherkin
Scenario Outline: the browser tab's title
  When <page> is shown
  Then the tab's title is <title>
  Examples:
    | page                         | title                                     |
    | Home                         | the app's name alone                      |
    | Progress                     | Progress, then the app's name             |
    | Play                         | Play, then the app's name                 |
    | a game                       | the game's name (Five Taps, Hot & Cold), then the app's name |
    | a country's or region's page | its name, then the app's name             |
    | a session                    | Study, then the app's name                |
    | the placement test           | Placement test, then the app's name       |
    | a test-out                   | the test-out's heading, then the app's name |
    | Settings, Credits            | the page's name, then the app's name      |
```

### SHL-09 The site works from a sub-path
Up: PRD-14
Verified: manual — the e2e server serves the app at `/`; the sub-path build (`npm run build:pages`) is checked on the deployed GitHub Pages site, including a reload of a deep link. The router's base, taken from the build's, is unit-tested

```gherkin
Scenario: deployed under a sub-path
  Given the site is built for a sub-path such as /geography-trainer/
  When the learner opens or reloads any page's link under it
  Then the page is shown, and links stay under the sub-path
```
