# Public article reading improvements

## Reader experience

Published Intelligence articles and the dynamic News Reader now have an estimated reading time, an article-position bar, section jumps and a return-to-title control. The estimate uses visible story text; hidden Simple-view sections, source lists, related stories and page controls do not inflate it. The position bar describes location in the article, not proof that someone has read it.

The dynamic reader retains its existing desktop contents rail. The compact section picker appears on phones and in focus view, where that rail is hidden. Focus-mode offsets use the actual reading-controls height. On viewports at most 560px high, the guide scrolls with the page to leave room for the story.

Listen now ignores callbacks from cancelled utterances, handles pause/resume at paragraph boundaries, displays recoverable playback errors, and stops old narration when a reader accepts a changed story. A pending update does not interrupt the current article. Changing Simple/Full view stops the old queue; changing speed applies to the next paragraph.

## Release integration

The shared theme bootstrap loads the enhancements only on article pages. Scoped release pins refresh the bootstrap and its reading assets. The production presentation build updates generated page references, avoiding changes to individual published stories.

Shared account checks now run the existing presentation build before their unchanged cache-identity assertions. This matches the production order and validates published references. The workflow watches all scoped release pins so moving a pin between manifests does not remove coverage.

## Validation

- `npm run test:reading`: 19 behavioral tests passed, covering speech callback races, retries, page restoration, same-title revisions, visible text calculation, Simple/Full, section focus, short-screen offsets and progress boundaries.
- `npm test`: the existing project suite passed.
- `npm run build:site`: production presentation build passed in an isolated checkout.
- `npm run test:seo`: 89 tests passed, followed by the public-link check.
- Account and reader cache regression checks: 3 tests passed against the built output.
- Independent Chromium acceptance: 14 cases across Intelligence and News Reader, widths 320/390/1440, light/dark, larger text, Simple/Full, focus view, and short viewports 390×480 / 844×390. No page errors or horizontal overflow; all 36 visible new guide controls measured at least 44×44 pixels. Section jumps placed keyboard focus below the visible controls.

Browser acceptance used actual page markup and styles with deterministic article-service and speech fixtures. This verifies layout and interaction; real iOS/WebKit behavior and audible device voice quality were not tested.

## Actual article previews

![Mobile reading controls](screenshots/public-reading-guide-mobile.png)

![Desktop reading controls](screenshots/public-reading-guide-desktop.png)
