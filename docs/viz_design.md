# Viz design system

The rules the D3 pages (home `viz/index.html`, `viz/findings.html`, `viz/trailerScope.html`,
`viz/trailerView.html`, `viz/about.html`;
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
- **TrailerScope genre: a filter, not a color** (2026-12-05). Color is Style or Decade only. The Color
  "Genre" option (dots neutral grey, click one of 11 genres to light its films in that genre's color) was
  removed: next to the Genre menu it was two genre controls doing nearly the same job, and the multi-color
  legend was confusing. The Genre menu keeps the style colors and dims every film not tagged with the
  genre; a style's profile still has its genre bars. Lost: a per-genre profile opened from the legend,
  which we didn't need. (Before 2026-12-03: one Color entry per genre, then the 3 biggest primary genres
  plus a grey "Other", until primary genre turned out to be alphabetical.)
**Plain words in the controls.** "Map" (Same map (recolor) / New map (remap)), "Features" (All, Pacing, Sound,
Story, Visuals, Dialogue density), "Color: Style / Decade", "Styles"
in the detail panel (was "Archetype Split"), sentence-case labels. The old copy ("Modality Space", "Residualized (Bias Purged)",
"Archetype Cluster") stopped readers who don't know the method. The lede states the finding instead
of the page's purpose. A later lede ("1,082 trailers fall into a few styles that genre and decade barely
predict") was a finding nobody could check from the map. Then a how-to-read line ("Every dot is a
trailer. Close together means they're cut, scored and paced alike."); since 2026-12-03 a short, catchy
one: "Map out all the trailers by features!" The legend hint is just "Click a group to see its profile.
Cmd/Ctrl+click to pin trailers." in every color mode (the "they stay marked when you switch features"
part read as jargon).

**Same map or new map** (labels since 2026-12-05; were "Fixed (Recolor Only)" / "Remap by Feature"). Same
map keeps the All layout and only recolors the dots by the chosen feature group's styles; New map moves the
dots to that group's own map and draws dashed trails for selected trailers so they can be followed. Both
stay: the audience is technical, and the pair shows two different things (where, say, fast-cut trailers sit
in the overall picture vs who the pacing neighbors are). `TODO(why):` reason for making Same map the default.
Reset goes back to Same map, how the page opens (it used to switch to New map while the dots stayed in the
fixed layout).

**"How to read the map" popover** (2026-12-05), a button next to the menus. Three short parts: place (UMAP
keeps neighbors, the axes have no units, only who sits next to whom counts), colors (k-means with k = 2 on
the features, not on the picture; silhouette 0.10 for All, 0.22 to 0.29 for single groups, 0.48 for
Dialogue, and HDBSCAN finds no real clumps outside Dialogue, so the two styles are ends of a spectrum), and
same vs new map. The view notes under the map now give each group's number of features (All 56, Dialogue
2) and say the Dialogue map is close to plotting its two features directly. On load the page sets all four menus from its own state, and the menus have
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

## Findings page (`viz/findings.html`, `js/findings.js`)

**Model chart: cross-validation is the headline** (2026-12-05). Bars are `rq1.json` `models[].prec`, the
share of picks that made the trailer, 5-fold cross-validation over all 1,080 films with folds grouped by
film (`models_cv`). It uses every film and is the number in the comparison with published work
(`related_work.md` section 4: 15.0%). The locked test (217 films never used while building the model,
14.5%) is a note under the chart, not the bars. The y axis is titled "model inputs" and rows are plain
words (random picks, where in the film, shot length, look of the shot, tagged features, everything); the
hover on a row says what that model sees and its score vs random.

**Reference line at about 18%.** The median of the midpoints of the four published exact-match ranges: TGT
14 (as reimplemented with exact matching), MMSC 17, SSMP 20, BEAT 21. It replaced the line at about 20%
(the middle of 16 to 24%, from SSMP, BEAT and MMSC); the new one also counts TGT under exact matching. The
axis ends at 20% and every bar starts at zero, so 15% vs 18% isn't stretched. The hover says these are other
films, full video and audio, and bigger models, so a reference, not a head-to-head. The About page's mini
chart matches: model 15.0% vs random 5.4%, dashed line at 18%.

**Decades are line charts only** (2026-12-05). 8 small line charts with intervals, "trailer shots found in
the film" back in its slot. The 2026-12-04 version swapped that chart for a ridgeline of the shape of a
trailer per decade (`decades_arc`); the shape moved to Across genres as one chart.

**Across genres: a heatmap, then the shape of a trailer** (2026-12-05; data decisions in `design.md`).
- Genre by trait heatmap, every genre with 50+ trailers (15) as rows and the 8 trait shares as columns.
  Each cell is the genre's difference from all trailers in points, written in the cell; blue = more,
  red = fewer, deeper with size; gray when the 95% interval crosses zero ("could be chance"). Replaced
  three genres (Horror, Action, Comedy) each against all trailers, so every genre with enough trailers
  gets a row.
- "What each part of a trailer is doing": 100% stacked bars, one per tenth of the trailer, conflict on the
  baseline and title cards hanging from the top, from the video model's piece roles.
- "Conflict in the middle, by genre": one bar per genre with its interval and a line at all trailers. The
  one way genres differ in that shape, so one number per genre instead of 15 small stacks.
- One data table per card (`details.tbl`), with the shape's numbers as a note under it. A `genres.shape`
  in the old list format is skipped, so a stale `rq1.json` just drops the two shape charts.

## Trailer View (`viz/trailerView.html`, `js/trailerView.js`)

**Fits one screen on desktop** (2026-12-05). `layout()` sizes the player from the window (36% of its
height, at least 160 px) and sets `--pane-h` so the tab panes end at the bottom of the window (at least 300
px). Player controls sit in the card's head. It reruns on resize and
when the header changes size.

**Picks nudge.** While the page fits one screen and the Model Picks card is below it, a small pill points
down to it (bounces once, click scrolls there).

**Model Picks brush on phones.** d3's brush cancels every touchmove, so a vertical swipe on the chart
couldn't scroll the page. The brush now ignores touch (`touch-action: pan-y`): vertical swipes scroll,
sideways drags select.

## Home (`viz/index.html`, `js/index.js`)

**One wheel, touch and key controller** (2026-12-05) for the home page and the pages embedded in it. A wheel
has no "fingers down", so a gesture is read off the events: a new one starts after 140 ms without an event,
when the push swells again inside the last one's momentum (a second flick), or on a real change of
direction. A page scrolls as usual; at its edge a gesture moves one section and only that gesture's
momentum is swallowed, so it can't skip a section. A gesture that scrolled more than 20% of the page stops
at the edge instead, so a flick through a page doesn't fly on into the next; the next gesture moves on. The
same 20% rule covers touch and page keys. The section lock ends when the page arrives, 900 ms at most.

**About card art** is a film strip running into a funnel that puts out a short trailer of orange shots, on
a loop with no visible seam (off for reduced motion). **Hero intro** plays at 1.25x (`SPEED` in `hero-fx.js`): same
paths, just quicker.

## About (`viz/about.html`, `js/about.js`)

**More technical text** (2026-12-05): what MovieNet gives (shots with 3 keyframes, no video or sound), how
trailers are cut (TransNetV2) and matched (CLIP ViT-B/32), and the model's score next to random and the
published range. The decade chart is gone (it's on Findings), and the dataset link moved into The data card.

**Frames are cut from the sheet once.** Each thumbnail is copied out of its loaded sheet into its own canvas
(`createImageBitmap` where the browser has it). Painting the film's sheet (about 16,000 by 4,600, 73 MP)
as a background for every frame froze the page.

## Hidden prototype (`viz/proto-judge.html`)

Drafts for the Trailer View's "Judged by a video model" lane: the panel as it is now, then 4 slimmer takes
(A job strip, B mood lines, C one lane, D job and stand-out feeling), each with what it shows and what it
drops. `noindex`, not in the nav, but in `site_code.PAGES` so it deploys for review. Pending a pick
(`TODO.md`); the winner goes into `trailerView.js` and the page, its JS and CSS go.
