# Viz design system

The rules the D3 pages (landing page `viz/index.html`, `viz/trailerScope.html`, `viz/trailerView.html`;
their scripts in `viz/js/`, styles in `viz/styles/`) and the static figures (`figures/*.png`)
follow, the lessons that led to them, and each page's own design decisions (at the end). Method and
pipeline decisions stay in [design.md](design.md).

## Tokens

Colors are CSS custom properties on `:root` (`viz/styles/base.css`), redefined for dark mode under
`@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]`. Each page has a theme button
(`js/toggle-system.js`) that sets `data-theme` and remembers it in `localStorage` (inside try/catch, so
blocked storage only loses the memory); with nothing saved the page follows the system setting. The
figures use the same values from `src/trailercut/style.py`. Never write a hex in a chart; use a token.

| token | light | dark | role |
|---|---|---|---|
| `--page` / `--surface` | `#f9f9f7` / `#fcfcfb` | `#0d0d0d` / `#1a1a19` | page, cards |
| `--ink` / `--ink-2` | `#0b0b0b` / `#52514e` | `#f0efec` / `#c3c2b7` | primary, secondary text |
| `--muted` | `#6f6d68` | `#898781` | axis ticks, captions (both clear 4.5:1 on the surface) |
| `--grid` / `--axis` | `#e1e0d9` / `#c3c2b7` | `#2c2c2a` / `#383835` | gridlines, axis rules (hairline, solid) |
| `--matched` = `--pos` | `#2a78d6` | `#3987e5` | series 1: matched, "toward the trailer", "picked more often" |
| `--used` | `#eb6834` | `#d95926` | film shots a trailer used |
| `--speech` | `#1baf7a` | `#199e70` | dialogue found in the film |
| `--neg` | `#e34948` | `#e66767` | "away / less often" (diverging pole only) |
| `--unmatched` | `#d6d5ce` | `#383835` | neutral fills (loudness area); never a "no data" mark |

Data-driven colors are the one exception: the trailer strip and the film barcode fill each shot with
its frame's average color. TrailerScope's style (cluster) colors `--c1` to `--c8` start with the
same blue (`#2a7fa8`) and red (`#c8474f`) as the Findings page, so the site reads as one palette.
Every map has 2 styles since 2026-12-03, and that pair passes every palette-validator check on a
scatter. The other 6 (amber, green, purple, pink, olive, indigo) were for the old Speech (5 styles)
and Dialogue (8) maps; no map uses them now, but they stay for a map with more groups. They pass as
neighbors, not all pairs, so the clickable legend would be how you tell those apart.

## Color roles

- **Categorical (identity):** blue, orange, green, in that order. Validated together with
  `--pairs all` in both modes (worst colorblind ΔE 9.2 light / 9.4 dark, normal vision ≥ 20.9). A
  4th categorical hue on one chart needs a new validation run, or fold it into "other".
- **Diverging (direction):** blue vs red, with grey (`--muted`) when the interval crosses 1×. Grey
  means "no clear difference", not a third category.
- **Sequential (magnitude):** one hue, light to dark (`style.SEQ`, blue). No rainbow or viridis.
- **Text never wears a data color.** Values, labels and legends use the text tokens; a colored dot or
  swatch beside the text carries identity.
- **Absence beats a faint gray.** "No match" is an empty cell (legend: outline swatch), not a 1.4:1
  gray block.
- **Check, don't eyeball.** Run the palette validator from the dataviz skill on any new color set, in
  both modes, before shipping.
- **Light and dark can use different hues, but meanings never share a color** (2026-12-02, after the
  light theme rework). Light: more often / matched teal-blue `#2a7fa8`, less often `#c8474f`,
  used in trailer its own orange `#d98326`. TrailerScope styles were green `#2e9a6e` / purple / amber
  `#c07a2c` until 2026-12-03 and now reuse the blue and red (see TrailerScope below). `--muted` `#665d6f` clears 4.5:1 for small text; `--grid`
  `#d6d0c9` sits a step darker than the page so gridlines show.
- **TrailerScope genre: one genre at a time** (2026-12-03). A film has 2 to 3 genres, so a dot can't
  wear one genre color, and 11 hues can't be told apart on a scatter. So Color has one "Genre" option:
  the legend lists all 11 genres with counts (like Decade lists decades), dots start neutral grey, and
  clicking a genre lights its films up in that genre's own color (`--c1` to `--c11` in count order;
  only one genre is lit at a time, so the 11 hues only need to differ in the legend), drawn on top,
  dims the rest and opens its profile. The legend hint is the same as in every mode. The Genre menu
  does the other job: keep the style colors and dim every
  film not tagged with the genre. (Before: one Color entry per genre, with a legend like "Thriller
  (363) / not Thriller (717)"; before that, the 3 biggest primary genres plus a grey "Other",
  `--g1..--g3`, until primary genre turned out to be alphabetical, see the TrailerScope section.)
  **Decade: one blue ramp, older to newer** (`--seq-old` to `--seq-new`; newer gets more
  contrast in both themes), since decade is ordered and 9 hues repeated 1930s and 2010s. Dots
  recolor on a theme switch (`themechange` event from `js/toggle-system.js`).

## Marks

| mark | spec |
|---|---|
| bars | ≤ 24px thick; 4px rounded data end, square at the baseline (`bar()` helper in both pages) |
| lines | 2px; curves of many links 1.2px at 35% opacity, the highlighted one 3px solid |
| dots | r ≥ 4 with a 2px ring in the surface color; the current one gets an ink ring |
| areas | the series hue as a light wash (≈ 10 to 20% opacity), never a saturated block |
| touching cells | a 2px surface gap, no borders |
| grid / axes | 1px solid hairlines; dashes only for reference lines (1×, "in film order", "same moment") |
| secondary channel | dashed = sound (dialogue link) vs solid = picture (match links) |

## Text

- **Label, don't explain.** Short titles and labels ("Shot 6 at 0:37"); explanations live in the docs.
- **No separator symbols.** Never join pieces with a middle dot or bullet ("·", "•"). Use words ("at",
  "of"), a comma, parentheses, a colon, or space between separate elements (`.meta span + span`).
- **No status tags the picture already shows.** A trailer shot with a film frame beside it is matched;
  a "matched" chip next to it said nothing new, so it's gone.
- **Subtitles come from the data**, so they can't drift after a rerun (e.g. the strongest effect whose
  interval excludes 1×).
- **Effects read as percent vs the average shot, not as multipliers.** "×0.72" looked like model output
  to readers. Effects show as "+47%" / "−26%" (axis ticks: −50%, average, +50%), subtitles in words
  ("47% more often"), and the 1x line is labeled "average". The model chart is the exception: its bars
  are the share of the model's picks that made the trailer ("15%", random 5%), and its table adds
  "vs random" as a multiple ("2.83x"), since "+183%" is harder to picture. One meaning for % per chart:
  where % already means a position or a share (the "where in the film" chart, "longest 20%",
  "most typical 20%"), that chart's effects read as a multiple with a plain letter x ("1.5x as often",
  axis 0.5x, average, 1.5x). Never the × glyph. The Trailer View's reason bars
  show e^v − 1 as a percent: that is a change in odds, but picks are rare (about 5% of shots), so it is
  within a point or two of the change in chance near the average.
- **Header facts as one sentence.** The Trailer View header gives the model's result on this film in
  one line: "Model picked 88 candidates. 24% made the trailer." A row of label/number stats read as
  a dashboard and ran together when copied. The shot-count sentence above it ("31 shots in the
  trailer, 26 of them from the film. They use 25 of the film's 1,684 shots.") was dropped on
  2026-12-03 as not needed.
- `tabular-nums` only where numbers line up (axes, tables, clocks).
- **One type scale on both pages:** h1 20px/600; card title 15px/600 ink; subtitle and captions 13px
  ink-2; chart labels `.lbl` 12px ink, secondary `.lbl-2` 11px muted; axis ticks 11px muted; body
  14px/1.45.
- **Values in a column.** Dot-plot values sit right-aligned in the plot's right gutter, not next to the
  dot, so they never land on the 1× line.
- Escape anything that comes from data before it goes into HTML (transcripts, concept names).

## Interaction

- **One source of truth for state.** On the Trailer View it is the video clock: every click seeks,
  every highlight follows the time. A "lock" that's separate from the playhead is how the view
  drifted out of sync before.
- **Hover previews only while paused**; leaving the mark returns to the current state.
- **Hit targets ≥ 24px** (transparent circles behind 9px dots, full-row targets on dot plots).
- **Crosshair on lines** (hairline + dot on the curve), per-mark tooltips on bars and dots; the value
  leads the tooltip, the label follows.
- **Keyboard:** space or `k` play, `←`/`→` one shot, Home, `c` captions, `m` sound, Esc (no 5 s jump:
  shot steps were enough). A focused control (button, table row, reason row, summary) keeps its own
  space/Enter; buttons don't take focus on mouse click. Everything clickable is also focusable.
- **Review pages share keys:** `j`/`k` next/prev, `n` next unreviewed, then one verdict letter per
  choice (`x` = leave it as is: keep the trailer, don't split).
- **Deep links:** `?id=` and `?t=` open a trailer at a moment (for the report and screenshots); RQ1
  example links add `?why=explosion`, shown as a tag next to the title, so you know what to look for.
- **Same nav on every page:** Findings, TrailerScope, About, in that order, the current page in bold
  (`aria-current="page"`), no arrows. The old links ("← Feature Findings", "Explore TrailerScope →")
  differed per page and pointed back instead of across. A 🎬 favicon on every page.
- **Say what's clickable once.** Hiding the "click a row for example shots" hint made the examples
  undiscoverable in a walkthrough; one muted legend line stays, and each panel opens with its strongest
  row's examples.

## Accessibility

- Every chart has a **table twin** (collapsed `Table` under it); a value is never hover-only. Exception:
  the Trailer View's alignment chart lost its shots table (2026-12-02). It read as mostly blanks and
  raw scores to visitors, and the shot panel already shows each shot's numbers on click.
- A legend for every chart with ≥ 2 colors; color is never the only channel (dash, outline, position).
- Dark mode is its own token set, validated against the dark surface, not an automatic flip.
- **No opacity to mean "off" or "less".** Faded marks and text fail contrast (the old 35% random bar and
  45% toggles were 1.6:1 and 3.1:1). A baseline is a grey (`--muted`) bar; an off toggle is muted and
  struck through; secondary text is `--ink-2`. Neutral marks that must read in dark mode use
  `--muted`, not `--axis`.
- **Live regions stay quiet.** The "now" panel is not `aria-live` (it redraws every shot during
  playback); a hidden line announces the shot only when the video is paused or seeked.

## Layout

- Cards on the page background, one hairline border, padding 12px 16px; main padding 16px 16px 24px.
- Radius scale: 8px cards, 6px media / inputs / tooltips, 4px buttons and thumbnails, pills 999px.
- Legend swatches follow the mark: squares for bars and areas, circles for dots.
- On the Trailer View, the video and the "now" panel sit side by side above the timeline, so the
  playing video and its highlight are on screen together: video height
  `max(260px, min(42vh, 100vh - 560px))` at 16:9, the panel capped to match.
- Reserve space for media (`aspect-ratio: 16/9`) so switching films doesn't jump the layout. Missing
  media gets an empty state in the same box ("No video for this film", a dashed "no frame"), never a
  hidden element or a blank hole.
- Desktop first (the timeline needs ~560px); no phone layout yet. Planned: the timeline scrolls inside
  its card, everything else reflows.

## Before shipping a view

1. Palette validator passes in light and dark (`--pairs all` for scatters).
2. Render it headless in both themes and look (label collisions, clipped axes, empty states).
3. Every chart: legend if ≥ 2 colors, table twin, hit targets ≥ 24px, keyboard path to its values.
4. No DOM rebuild on `pointermove`; render only when the hovered or current item changes.
5. Text from data is escaped; no frames or video in anything committed.

## Lessons

- **Two colors can look different and not be.** Blue (picture) and violet (dialogue) collapsed under
  red-green colorblindness (ΔE 1.9), right where both kinds of link cross. Only the palette validator
  caught it. → Validate every color set, both themes.
- **A click that doesn't move the video breaks the view.** A highlight "lock" separate from the
  playhead (plus a strip click that seeked twice) made the picture and the chart disagree. → One source
  of truth for state (the video clock); every click seeks.
- **"Choppy" was a panel rebuilt on every mouse move.** → Compare, then re-render only on change.
- **Fixed axis ranges clip silently.** The EBM panels had a hard 0.55 to 2.3× range. → Domains from the
  data, shared across small multiples.
- **Faint grey "no data" hides the data.** → Leave it empty.
- **Hard-coded subtitles go stale.** The EBM subtitle said "about the same as the black-box model"
  after the numbers moved to 2.36× vs 2.75×. → Write subtitles from the data, or don't write the claim.
- **A step curve needs its last bin's end.** Drawn from bin starts only, the last bin became a vertical
  spike at the edge. → Export each bin's end (capped at the 99th percentile) and draw flat steps.
- **Hiding a broken element breaks the next one.** A video error hid the player for every later film.
  → Keep the box, show an empty state, reset it on load.
- **One "×" per meaning.** Model bars (hits vs random) sat in the same blue as "picked more often"
  dots. → Model bars show a plain share ("share of picks that made the trailer"); they went neutral ink,
  then back to blue on 2026-12-03 to match main.
- **Readers take raw names literally.** `c_explosion = 0.87` and "CLIP look" stopped a non-technical
  reader. → Plain names everywhere ("overall look", "not found in film"); explanations stay in the docs.
- **Two auditors beat one.** A contract check (finish-gate review against this doc) and a visual design
  pass found different things; run both before a demo.
- **Look at the render.** Every issue above was obvious in a screenshot and invisible in the code.
  Headless Chrome screenshots in both themes are cheap. (Headless can't decode mp4, so the video box is
  black there; that's not a bug.)

## Page decisions

### Trailer View (`viz/trailerView.html`, `js/trailerView.js`, `viewer_export.py`)

**One JSON per trailer.** The page loads only the trailer it shows plus a small index for the picker.
Named-feature detail (value + SHAP per feature) is only exported for in-trailer shots and the top 60 by
model score, the shots someone will actually hover; the rest get grouped SHAP only, which keeps files
small.

**Reasons: the first one leads.** The panel shows the top 3 reason groups, but only the first is
reliable: retrained on different films, the model keeps a shot's top reason 76% of the time and its
top-3 set 55% (`shap_stability.json`). So the top reason is bold in full ink with a rule under it, and
the other two are regular weight in secondary ink. Bars keep one color for every row. A film shot with
no model score (logos and credits at the film's start and end, which the model leaves out) says so in
the panel instead of showing empty bars.

**Movie barcode from average color.** The film is drawn as a strip of its shots, each filled with the
average color of its middle keyframe and as wide as its share of runtime. It gives the film axis a
recognizable look (night scenes, color grading, act changes) without showing any frames, so it works
in the committed page too. Average color is cheap (JPEG decoded at reduced size, ~1 ms per keyframe)
and cached per film in `cache/shot_colors/`. We give up any notion of shot content; the hover frames
cover that.

**Charts in tabs under the player.** One card holds Shot Alignment (shot links and the shots
table), Sound & Dialogue, Trailer vs Film Order, Trailer vs Model Picks (below) and Compared with All
Trailers; one tab shows at a time.
`TODO(why):` reason for tabs over the earlier stacked and two-column layout. The header gives the
title with year and genres. A sentence with the shot counts ("N shots in the trailer, M of them from
the film. They use K of the film's F shots.", `#meta`) sat under it until 2026-12-03; it was dropped as
not needed. One line says how the model did on this film: it picks as many film shots as
the trailer used (the top N by `film.trailerness`) and the line gives the share that really made the
trailer. The scores are out of fold, so every film is scored by a model that never trained on it.

**Links plus an order scatter.** Curves from each trailer shot down to its film position show where
footage comes from, but with 70+ shots they cross into a tangle that's hard to read for order. The
scatter (trailer position vs film position, diagonal = film order) answers "does the trailer follow the
film?" at a glance, so both are shown.

**No score-along-the-film chart.** We first drew the model's score as a bar per film shot, then replaced it
with a "Would the model have picked the same shots?" panel (top-k thumbnails, rank of each used shot,
hits vs random). Neither told a clear story (~700 thin bars per film were hard to read), so both were dropped. The model score shows in the
film-shot tooltip, in the "why this shot" bars of the "now" panel, as the one-line result in the header,
and in the Trailer vs Model Picks tab (below), which shows the picks as frames, not scores. We give up a view of the score profile along the film.

**Trailer vs Model Picks** (`drawCombined()`, fourth tab, 2026-12-04). It puts the film shots the
trailer used next to the model's picks (its top-scored shots by out-of-fold `film.trailerness`, as many
as the trailer used, the same picks as the header line). It compares frames, not counts: a rank or a
hit count never shows which shots either side chose. Both sides are shown by their film frame, so
trailer title cards and logos with no film shot drop out.
- Timeline: two rows of ticks along the film, Trailer in `--used` orange and Model Picks in `--pos`
  blue; a shot both chose is one ink tick through both rows. It says where in the film each side picks.
- Frames: three groups side by side, each shot once and in film order (`pickGroups()`): Trailer only,
  Both, Model Picks. Every group has the same number of rows, so a group's width shows its size. They
  say what the shots look like.
- Hover is linked both ways (`wirePicks()`), dragging across the timeline selects a stretch of the film
  (the rest fades and the headers count what is inside), and a click on a trailer shot plays it.
- Only the same shot counts as a hit. Near misses are a small edge (31% of the model's misses fall
  within 3 film shots of a real trailer shot vs 23% for random non-trailer shots, an in-session count),
  so the tab doesn't count them.

**The video clock is the single source of truth.** Every highlight (current shot, its link, the film
outline, the scatter dot, the "now" panel) follows the video's time, and every click seeks the video:
the trailer strip and sound track scrub, a film barcode shot the trailer uses jumps to the trailer
shot that uses it (again for its next use), and the order dots seek to their moment. Hover
previews a shot only while paused; leaving the mark goes back to the shot under the playhead. A film
shot the trailer doesn't use just fills the panel (Esc clears it). Before, hover previewed and a click
locked a shot without moving the video (and a strip click seeked twice), so the video and the
highlight could disagree; we gave up the click lock for one rule: what you see is where the video is.
The playhead runs on `requestVideoFrameCallback` where the browser has it, so it tracks the frame on
screen.

**Video and "now" panel side by side, above the timeline.** The panel shows the current trailer frame
next to the film frame it matched and the "why this shot" bars, so judging a match needs no extra
click. Keyboard: space or `k` play/pause, left/right step one shot, Home to the start, `c` captions,
`m` sound, Esc. `?t=` opens a trailer at a moment, so a case can be linked. The page opens on that
shot, or else on the first trailer shot found in the film (shot 1 is often a studio logo), as soon as
the charts are drawn, before YouTube loads: the shot panel has something to show right away, and a
timed link from the landing page lands on its shot even when the player is slow or blocked. The video
is cued to the same moment; before, the YouTube setup's own seek moved the panel back to shot 1.

**Thumbnails are local only.** Frame images load from the viewer's own `data/movienet/frames/` and
`data/cache/trailer_frames/`. Frames are copyrighted, so they are never committed, exported into
`viz/data/` or hosted; on a machine without the data the page still works, just without pictures.
The paths are fixed to `data/` and loose JPEGs, so they ignore `TRAILERCUT_DATA` and `--pack` zips
(unlike the label tool, which copies its images).

**Playable trailer with a custom player.** No native control bar: a play/pause button, the time, CC
and sound toggles, click the video to play/pause, and drag the trailer strip or sound chart to scrub. Trailers
play through YouTube's player (same video as our download, so shot times line up), so every browser works.
The native controls look different in every browser and duplicate the timeline; with our own controls the trailer strip itself is the seek bar.

**Player box fits the picture, not the video** (`fitPlayer()`, 2026-12-03). Many YouTube trailers
have bars baked in (a wide film inside a 16:9 or 4:3 frame), and the old fixed box added its own
bars around them, so the picture sat small inside a big black area. With `player` in the page data
(`player_box.json`, public build), the box takes the picture's own shape (at most 220 px tall, width
from the shape, measured inside the card's padding), and the YouTube iframe is sized to the whole video
and shifted so the baked-in bars fall outside the box and get clipped. It re-fits on window resize.
Without `player` (the local API mode) the old box stays. The current-shot frame beside it takes the
same height (`--media-h`), so the two panels line up.

**The alignment map is the main view** (2026-12-04). The player is at most 220 px tall and the Shot
Alignment drawing about 400 px, so the trailer-to-film links get the room.

**Sound button is a speaker.** It was a music note, which read as "music only". Now a speaker icon
(SVG): on, two sound waves; muted, the waves shrink away and a cross draws in, instead of greying the
button out like CC does (no animation with reduced motion). The `aria-label` says "Mute" or "Unmute".
The button keeps its own on/off state (`soundOn`) instead of asking YouTube: `isMuted()` lags after
`mute()`/`unMute()`, and `ytmedia.js` mutes for a moment while it seeks, so reading it back could show the wrong state.

**Captions from the transcript, on by default.** The page draws the current spoken line over the
video itself (YouTube's player can't load our captions), from the transcript lines in the page data.
Until 2026-11-11 a local `.vtt` file fed the `<video>` element.

**One sound track.** Loudness as an area, rescaled to its 10th percentile so quiet ends don't flatten
it, tinted green where a line was found in the film's dialogue (it was violet until a palette check showed blue vs violet collapses under red-green colorblindness: ΔE 1.9 to 4.5; blue, orange and green pass). One sound link at a time runs from the
current or hovered line to its film moment; picture links are drawn only in the main chart. Drawing
every sound link next to every picture link was too crowded to read, so sound shows on demand. A
"Sound vs picture" scatter (each found line's film time against its picture's) was dropped
(2026-11-11): it was empty for every trailer without film dialogue and repeated what the sound track
and its link already show. The "Trailer vs Film Order" scatter has its own tab, with trailer time on
x and the current shot's dot highlighted.

**Shot panel: small frames, full-width reasons.** The video is capped by height so the timeline
fits on screen, which leaves the panel wide on laptops; frames that grew with it pushed the model's
reasons out of view. The two frames stay side by side at most 240px each, and the reasons chart takes
the panel's full width below them.

**Terse labels, no act labels** (also on the RQ1 page): "Keyframe 249", "Shot 7 at 0:39", short
subtitles, no setup/middle/ending marks. The design language is to label things, not explain them; explanations live in these docs.

**Sound and dialogue chart.** One strip on the trailer's own time, in its own tab, for the
proposal's case-study task of relating a change in volume to a shift in dialogue tone: music per 10 s
(shade = probability), a mood word only where a mood stands out (above its 90th percentile over all
windows, runs merged into one word), the loudness curve on this trailer's own range (so its rises
show), and each spoken line as a bar, up and blue when upbeat, down and red when negative (VADER on
the transcribed line; the page's more/less colors). It has its own x scale and playhead, and
click-drag scrubs the video like the trailer strip, so a swell in the music and a turn in the lines
read against the same moment. The tab has its own legend (upbeat, negative and neutral line; music,
darker = surer); each tab shows only its own legend (`.tab-legend`, `data-for`). Hovering the music
strip where a mood word shows adds one sentence: "An AI that recognizes sounds hears scary music here,
more than in most trailers." The word itself can't take a hover, since the strip's hit targets sit on
top of it.

### Landing page (`viz/index.html`, `rq1_export.py`; was `viz/rq1.html`)

**One page across all films**, linked from the Trailer View header. The Trailer View answers "what did
this trailer take"; this page answers "what kind of shot gets picked" over the whole corpus.

**Effects are lifts**: pick rate of a kind of shot over the pick rate of the average shot. One
unit for story position, shot scale, within-film shot length, dialogue and 20 content concepts, so
panels compare directly. Shot length is binned by within-film percentile (`rel_shot_len`), and a
concept counts as present in the film's top 10% for it, since raw CLIP scores and shot lengths shift
from film to film. A "how unusual the shot looks for its film" panel was dropped (2026-12-02): its
lifts (1.1, 0.93, 0.92, 0.92, 1.1) said nothing. Shot scale, shot length and dialogue now sit 3
across (`.grid.grid-3`); a narrow dot plot uses fewer ticks (0.5x, 1x, 2x) so labels don't collide.

**Shared log scale, 0.5x to 2x** (clamped). Log so 0.5x and 2x sit the same distance from 1x; shared
so a long bar in one panel means the same as in another. The "where in the film" line chart has its own
fixed log y axis, 0.4x to 2.5x, with tick labels.

**95% intervals from resampling films, not shots.** Shots within a film aren't independent; resampling
films keeps one film from carrying a result.

**Grey when the interval crosses 1x**, blue above, red below. Color then only marks effects that hold up.

**Subtitles are written from the data.** Each panel's line quotes only the strongest effect above and
below 1x whose interval excludes 1x, or says there is no clear difference. Text can't drift from the
numbers after a rerun.

**Model bars: share of picks that made the trailer, on the locked test** (`model_heldout.json`,
the 217 films no model trained on). For each film a model picks as many shots as the trailer used;
the bar is the share of those picks that were in the trailer (`prec`): random 5%, where in the film
7%, shot length 9%, look 13%, tagged features 14%, everything 15%. Random is the first bar, so the gap
reads directly. Bars are the site blue (`--pos`), random at 35% opacity, as on main
(2026-12-03: an earlier neutral-ink version was reverted because the blue looked better); the axis says "share of picks that made the trailer" and the table keeps "vs random" (the
lift, e.g. 2.83x). The held-out numbers are the honest ones, so they are the ones charted; without
`model_heldout.json` the chart falls back to `model_eval.json`'s out-of-fold lift. Model names are
plain words, same reason as raw names in the Lessons. The subtitle carries the held-out film count;
the line under the chart says adding where in the film on top of everything else helps a little.
A dashed line at 20%, "other models (more data, bigger models): about 20%", is the middle of published
exact-match results (16 to 24%, SSMP, BEAT, MMSC) as a rough reference for our 15%. One line, not the
16 to 24% band we tried first: the band read as too wide a range. It is other films and full-video
models, not a head-to-head; the hover says so.
That was story position's paired test on the same 217 films (+0.10x, CI 0.01 to 0.18), so the two
agreed. That test has since moved to +0.006x (2026-12-02 rerun) and +0.08x (CI 0.00 to 0.16, p 0.048,
after the 2026-12-04 swap of 16 trailers), so it is too fragile to lean on; the line rests on all 1,080
films out-of-fold (+0.08x, CI 0.04 to 0.12), see `design.md` (locked test set).

**Effect of each feature: EBM curves** (from `model_ebm.json`). The lifts above look at one feature at
a time; the EBM curves show each feature's effect with the others held fixed. The EBM is about 1 point
of precision behind LightGBM on the same features (12.9% vs 14.0%, lift 2.38x vs 2.58x; `design.md`). The page shows the 6
curves with the highest importance, as odds multipliers on one shared log scale (same reason as the
lift bars), its range taken from the data so no curve is clipped, cut to the feature's 1st to 99th percentile since the outer bins hold few shots. Each bin draws as
a flat step to its own end. Concept features are raw CLIP similarities, which mean nothing as numbers,
so their x axis reads only "low" and "high". The
section is hidden when `model_ebm.json` doesn't exist.
Each curve is blue where it is above 1x and red below, the page's more/less colors, so a reader
doesn't have to check the axis to see which side a stretch is on.

**Does star power matter?** (2026-12-04, `#stars-sec`, `stars()` in `js/index.js`). A negative result
is still a result, so it gets a card: the subtitle answers "Not really". Three rows, each the pick rate
of shots with someone on screen over the pick rate of shots without: lead actor on screen 1.10x, a
top-3 billed actor 1.02x, anyone on screen 0.71x. The ratio is to shots without, not to the average
shot like the lift tables, because the question is with vs without. The note under the chart says "565
films with actor tags", since the card covers about half the films. Same stem-and-dot marks as Across
genres; the card hides when `rq1.json` has no `stars` key. Where the card sits on the page is open
(`TODO.md`).

**Over the decades.** Small multiples, one per trailer measure, decades on x from the 1960s (earlier
decades have 1 to 13 trailers), each a median (or share) with a 95% band from resampling that
decade's trailers. Picture measures on the first row, sound (`trailer_sound.csv`) on the second.
Lines are neutral ink: time is not a more/less direction, so blue and red would mislead. It links to
TrailerScope, since decade is what the pacing styles follow. Each chart has a one-line plain-language
explainer under its title (`DECADE_EXPLAIN` in `js/index.js`), and the subtitle says what the band means
in plain words instead of "95% intervals, resampling films": visitors don't know what a measure like
"has clear orchestra" means, and the stats jargon told them nothing.

**Across genres** (2026-12-04, after Over the decades). One small chart per measure (8, picture on the
first row, sound on the second, like the decades), genres sorted by value. Each genre is a stem from
the all-trailers line (for the two "picked" measures, the genre's average shot at 1x) to its dot: blue
above, red below, grey within 2% of the line. The x axis spans the genres' own range, not zero: genre
differences are relative, and a zero-based bar hid them (cuts per minute runs from about 38 to 45, which
looked flat). A film counts in each of its genres, since no single tag is its main genre (`design.md`,
Viz pages, also for why these genres and measures). Hovering a genre lights it up in all 8 charts; a
Table view lists every value. No intervals: the point is the ranking and the gap to all trailers.

**YouTube is the video source; the public site adds frame sheets** (`js/ytmedia.js`, `site_build.py`).
The Trailer View plays each trailer through YouTube's player, locally and on the public site: it is the
video we downloaded, so its clock starts where ours does (lengths agreed within 0.6 s for all 1,082
after one bad length in our log was fixed; not rechecked since the 2026-12-02 swaps). Our own downloads, frames and transcripts can't be
re-hosted, so the public build also swaps the loose keyframes for one thumbnail sheet per trailer and
per film (`window.SITE`, set by the build); nothing else differs. `ytmedia.js` makes YouTube's player
act like a `<video>` element and hides its quirks: before the first play a seek is only remembered
(seeking an unstarted YouTube video leaves it stuck), the wanted time is reported until YouTube catches
up so the playhead never jumps back, a seek while paused plays for a moment so the new frame actually
shows, and clicks land on a layer over the player so keyboard focus stays on the page. What we give up: playback depends on YouTube (a removed or unembeddable trailer shows a
link instead), and seeking is a little less snappy than a local file.

**Double-click to pin the shot panel** (2026-12-03). Hovering any shot previews it in the panel. A single
click on a shot (either strip, an order dot, the sound chart) only jumps there; a double-click pins the
panel to the shot (a small "Pinned" tag shows), so hovering then only shows the tooltip. Double-click
again, Esc or play unpins. Before: every click locked the panel and a Lock button toggled it; the button
read as clutter and nobody knew what it did.

**Smooth clock** (2026-12-03). YouTube's getCurrentTime() only moves a few times a second, and the page used
to poll it every 250 ms, so the playhead and the panel moved in steps and a shot change could show up a
quarter second late. YTMedia now fires "timeupdate" every animation frame and, between YouTube's updates,
runs the clock on from its last value (at the playback rate, at most 0.5 s ahead). Per frame the page
only moves the playheads and the clock; the panel and highlights redraw when the shot changes.

**Tried and dropped: a "Where in the film" strip under the player** (2026-12-03). The film as a color
barcode with a marker on the current shot's source and arcs for the trailer's last jumps, to fill the
space under the controls. The user found it ugly; the space under the player stays empty.

**Reason verbs say what moved the score, not what happened to the shot.** "Picked for / Passed over
for" contradicted the data: 16 of Apollo 13's 25 trailer shots read "Passed over". Now "Helped by /
Hurt by". The panel head names the trailer shot with its trailer times ("Trailer shot 12, 0:38 to
0:41") and the film side on the right ("film shot 162, 10% in"); it used to pair a film shot number
with trailer times. Film shots are numbered from 1 everywhere.

**The top reason in one sentence** (Trailer View shot panel). Above the reason bars, one line says
what the bold top bar means, with the shot's own value: "Picked for its length: 13.7 s (longer than
the film's typical 4.6 s)", or "Passed over for its place in the film: late (84% in)". It is built
from the same top bar, so the two can't disagree. A fuller redesign (verdict line, ranking strip,
muted secondary reasons) was tried on 2026-11-11 and dropped: too busy for what it added.

**Compared with all trailers** (Trailer View, its own tab). One trailer's order chart means
little without knowing what's normal, so a scatter places it among all 1,080: x how closely it follows
film order (rank correlation, -1 backwards to +1 in order), y the average film position of its shots,
the same axis as the order chart; click a dot to open that trailer. Beside it the numbers, each
with a quiet histogram of all trailers, a blue tick for this one and its percentile ("88th
percentile"); the first and last quarter share one row. Percentiles, not "more than 87% of trailers",
and "average position in the film", not "draws from", after a read-through found both hard to parse.


### About page (`viz/about.html`, `styles/about.css`)

**Two columns of cards, with the two models named** (2026-12-04). Left: "The project" and "The data,
and who else works on this". Right: "How it works" (five numbered steps) and "Words of caution". Below:
three cards that link to the pages.
- "The project" opens with a plain introduction (what the site is, who made it, the course), then the
  question, then one paragraph on the two-model setup: the first model finds every trailer shot in its
  film, which gives the answer key; the second guesses which shots the trailer will use, and we open it
  up to see what it learned. Visitors, and we ourselves, could not say in one sentence what the project
  does, and the matching model and the predicting model blurred into "the model".
- Steps 2 and 4 are titled "Model 1, matching" and "Model 2, prediction" for the same reason, and step 5
  (trailer styles) opens "No prediction here", so TrailerScope isn't read as a third model. No nicknames
  for the models; the other pages and the code keep "alignment" and "model".
- Step 4 gives the held-out test (217 films, 14.5% vs 5.1% random) and says the Findings curves come
  from a simpler twin we can read directly (the EBM), about one point of accuracy behind.
- "The data, and who else works on this" gives MovieNet (2020, 1,100 films, three still frames per
  shot) and the field: Smeaton 2006, IBM Watson's Morgan trailer in 2016, and newer systems whose best
  exact-match scores are 16% to 24% on their own films, so our 15% has a reference. Checked against the
  MovieNet paper and `related_work.md`.
- "For copyright reasons the download holds three small still frames per shot" is our inference. The
  MovieNet paper does not give copyright as the reason it ships keyframes instead of video; the
  sentence is kept on purpose as the likely explanation.
- Step 1 says MovieNet's own trailer link is used "when it still works and is a proper trailer (about
  4 in 10)": 468 of the 1,082 rows in `trailer_status.csv` have `source` = `movienet`, the rest are
  search picks.
- "Words of caution" has four items: not causal, matching isn't perfect, the model misses most picks
  (85 of 100 are wrong even though it beats random by a wide margin), no films after 2018.

**Trial, undecided: `viz/about2.html`** (`styles/about2.css`, `js/about2.js`). A more visual version
with the same facts: a six-stage flow and a stepper with a diagram per step. It is not in
`site_code.PAGES`, so it is not deployed; one of the two pages will stay (`TODO.md`).

Numbers on the page are typed in, so check them after a rerun.

### TrailerScope (`viz/trailerScope.html`, `js/trailerScope.js`, `clusters.csv`)

**Plain words in the controls.** "Map" (Fixed / Remap by feature), "Features" (All, Pacing, Sound,
Story, Visuals, Dialogue density), "Color: Style / Decade / Genre", "Styles"
in the detail panel (was "Archetype Split"), sentence-case labels. The old copy ("Modality Space", "Residualized (Bias Purged)",
"Archetype Cluster") stopped readers who don't know the method. The lede states the finding instead
of the page's purpose. A later lede ("1,082 trailers fall into a few styles that genre and decade barely
predict") was a finding nobody could check from the map. Then a how-to-read line ("Every dot is a
trailer. Close together means they're cut, scored and paced alike."); since 2026-12-03 a short, catchy
one: "Map out all the trailers by features!" The legend hint is just "Click a group to see its profile.
Cmd/Ctrl+click to pin trailers." in every color mode (the "they stay marked when you switch features"
part read as jargon).

**Fixed map or remap by feature.** Fixed keeps the All layout and only recolors the dots by the
chosen feature group's styles; Remap moves the dots to that group's own map and draws dashed trails
for selected trailers so they can be followed. `TODO(why):` reason for making Fixed the default.
Reset goes back to Fixed, how the page opens (it used to switch to Remap while the dots stayed in the
fixed layout). On load the page sets all four menus from its own state, and the menus have
`autocomplete="off"`: browsers restored old menu choices on reload or Back, so the menu and the dots
disagreed (2026-12-03).

**One map: the trailers' own features** (2026-12-03). The "Genre and Decade" control (Kept / Removed)
is gone; the page always reads `cluster_<group>` and `umap_base_*` (`currentSpace` fixed to `"base"`).
`cluster.py` still writes the `_res` columns. Why: Removed confused people, its decade and genre charts
were flat by construction, and the residualizing only took out `primary_genre` (one alphabetical genre
per film) and decade, so it didn't answer "are the styles just genre?" anyway. The genre and decade
bars in a style's profile answer that question directly.

**Genre means every IMDb genre a film has** (`genres`, 2026-12-03), not `primary_genre`. IMDb lists
genres A to Z and `primary_genre` is the first one for every film, so Thriller (363 films) was
primary for 1, Romance (222) and Sci-Fi (182) for none, and Drama for 220 of its 679. The Genre menu
lists the 11 genres with the most films (`N_GENRES`; Drama 679 down to Horror 110) with the count
("Thriller (363)"); picking one highlights every film tagged with it. The same 11 are in the Color:
Genre legend and the profile's genre bars; the 10 smaller genres (Biography 104 and below) are left
out. `TODO(why):` reason for cutting from all 21 to 11. Tooltip and detail panel show the year and all of a film's genres.

**Style names say what differs.** All: "Intense" (cluster 1, 611 trailers) / "Light-hearted" (0, 469);
Pacing: "Fast-cut" / "Slow-cut" (median 46 vs 29 cuts per minute); Dialogue density: "Talky" (1, 668)
/ "Quiet" (0, 412): someone talking 58% vs 31% of the time, 105 vs 45 words per minute. All was "Action-heavy" / "Calmer"
until 2026-12-03. The 20 picture-tag scores move together (mean pairwise correlation 0.38), so raw,
Intense is just higher on all of them. With each trailer's overall tag level taken out, Intense leans
night, scream, explosion, creature, space and gun; Light-hearted leans laugh, interior, daytime
outdoor and crowd (fight and kiss lean Light-hearted too). Intense also has fewer words per minute,
less upbeat dialogue and fewer first-act shots (in-session). The code still maps names for the `res`
clusters, which the page no longer shows.

**Selecting.** Click a legend group for its profile; Cmd/Ctrl+click pins trailers, and they stay
marked when you switch features; with one trailer selected the panel lists its 5 most similar
trailers on the chosen features. The hint under the legend says both (in Color: Genre it says to
click a genre instead).

**A style's profile in plain numbers** (2026-12-02). Clicking a style shows the medians of that
feature group's own features next to all trailers (Fast-cut: 46 cuts per minute vs 40, typical shot
1.0 s vs 1.2 s, 104 shots vs 85). Scores with no unit ("action on screen", "shot width") read "more
than X% of trailers" instead. Then two tiny bar charts: the share of each decade's trailers in this
style (decades with 10+ trailers) and of each genre's (the 11 biggest, most films first, a film
counted for each of its genres; labels slanted, values on hover), each with a dashed line at the
style's overall share. Fast-cut goes from 5% of 1960s trailers to 78% of 2010s, while the 11 genres
only range from 53% (Romance) to 74% (Action). Intense goes from 23% of 1950s trailers (13 of them)
and 73% of 1970s down to 51% of 2010s, and from 27% of comedies to 82% of horror films.
Dialogue density's stats are time with talking and words per minute, the two features the map uses; Talky runs from
37% of horror trailers to 81% of comedies. These replaced the old top-3 genre and top-2 decade counts
(raw counts mislead: Drama and Action are big in every group, so "top genre: Drama" said nothing
about the style; a share per genre against the overall line does).

**One profile for every legend click** (2026-12-03). A style, a decade (Color: Decade) or a genre
(Color: Genre) opens the same layout: name and count, the map's stats vs all trailers, and the Compare
tabs (below). The tab that is the group itself is skipped (no By decade for a decade, no By genre for a
genre), and the bar titles say what the share is
of: "in this style", "from the 2000s", "tagged Horror". The y axis goes to 100% when shares are big
and closer when they are small (1.2 times the biggest value, at least 25%), so a genre's share of
each decade still shows.

**Group profile: header line plus Compare tabs** (2026-12-03, `profileTabs` in trailerScope.js). Clicking a
legend entry drops a panel down above the map: one line with the name, count and the map's stats vs all
trailers, and on the right "Compare: Other maps | By decade and genre" (for a decade or genre group the
first tab is "All maps" and the second shows only the other breakdown: "By genre" or "By decade"). One view at a time, in a body of fixed
height (108 px) that spans the full width, so switching tabs never moves the map. The open tab is kept
between clicks; arrow keys move between tabs. Picked by the user from 5 layouts built side by side the
same day (a one-row band, a table "ledger", tabs, a cards row with a "decades and genres" expander, a
floating card over the map).

- **Other maps**: one equal column per map in fixed order (All, Pacing, Sound, Story, Visuals, Dialogue
  density; a style's own map is left out): map name and share on top, the style most of these trailers
  have, a thin bar split into the map's two styles in its dot colors (style 0 `--c1`, style 1 `--c2`).
  Hover shows both shares. No all-trailers marker on these (read as clutter).
- **By decade and genre**: `shareColumns`, one tab with both, titled "Share of trailers in this style" (or
  "... tagged Horror", "... from the 2000s"). Narrow bars (26 px), one per decade (7, with 10+ trailers)
  and one per genre (the 11 biggest), each set on its own baseline with a 64 px gap between them; plain
  bars in the group's own color, the percent right on top of each bar, names below. Picked by the user
  (`?bars=2`) over the same bars on grey 0 to 100% tracks, with or without a line at the all-trailers
  share. Earlier the same day: separate tabs, a full-width column chart, and cards with fill bars.
- **Stats** (`?stats=1`, the user's pick over cards and a small table): the panel title on the left
  (color swatch, name, "469 of 1,080 trailers"), then one block per stat: the label with "avg 39%" at the
  right end of the same line, the group's number, and a grey track filled to it in the group's color with
  a thin grey tick at the average trailer. Medium weight, not bold (bold read as too much). For "All":
  dark, violent scenes (share of trailers with more guns, screams, night and explosions than the median
  trailer: Light-hearted 5%, Intense 85%), upbeat dialogue (49% vs 30%) and words per minute (95 vs 74),
  checked to actually separate the two styles; "shots from the film's last quarter" (15% vs 19%) and
  "action on screen: more than X% of trailers" didn't. The `?stats=` and `?bars=` URL switches for the
  other layouts are still in the code.

**Page height** (2026-12-03). The map panel fills the window from its top down (`--scope-top`, measured
in JS after the web font loads) and the map never goes under 480 px: when the legend plus an open
profile would push it lower, the panel grows and the page scrolls (1280x800: about 70 px) instead of
squeezing the map. 1440x900: map 657 px closed, 510 open, no scroll. The trailer drawer is capped at the
window height and scrolls inside.

**Styles use the site's blue and red** (`--c1`, `--c2`), same as the Findings page, so the pages look
like one site. Tradeoff: on Findings blue means "picked more often"; on TrailerScope it's just the first
style (Light-hearted, Slow-cut, Quiet), with the legend always on screen. Earlier version: green and violet to
keep styles apart from more/less; dropped 2026-12-03 because the page looked like a different site.

**No axis labels or scales on the maps.** UMAP's axes mean nothing by themselves. Each map is still
rotated on load (2 degree steps) so x follows the group feature it lines up with best, which keeps
related maps from looking randomly flipped against each other; `?rotate=0` keeps the raw layout. An
earlier version also put an arrow label ("faster cutting →") on any axis with rank correlation of at
least 0.6. It was dropped: the labels read as real scales and invited more meaning than the layout
carries. Styles, genre and hover do the explaining.

**Relative links between pages.** TrailerScope and the Trailer View linked each other by
`/viz/...` paths, which only exist when serving the repo root; on the public site the pages sit at the
root. Links are now relative (`trailerView.html`, `trailerScope.html`), and the home page's old-link
redirect (`/?id=...`) goes to `/trailerView.html` by absolute path so it can't loop.
