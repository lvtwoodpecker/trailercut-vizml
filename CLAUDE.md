# Notes for Claude Code in this repo

## Site CSS (`viz/styles/`)

Keep the stylesheets modular. Don't fix something by adding a new block at the end of a file.

- **One home per rule.** Shared things live in `base.css`, once: theme variables, `body`, cards, nav,
  buttons, legends, the tooltip, tables, axis and label text. A page file (`index.css`,
  `findings.css`, `trailer-detail.css`, `scatter.css`, `about.css`, `about2.css`) holds only what is
  specific to that page. A self-contained feature gets its own file with every selector under one
  class (like `hero-fx.css`).
- **Search before you add.** If the selector already exists, edit that rule. Never add a second rule
  further down that overrides the first.
- **Sections.** Each file is split into commented sections. A new rule goes in the section it belongs
  to, not at the bottom.
- **Media queries.** One block per breakpoint per file, at the end of the file, widest first. Add to
  the existing block instead of opening a new one.
- **Delete what you orphan.** When markup or a class is removed from the HTML or JS, remove its CSS
  in the same change. Before deleting a selector, grep `viz/*.html` and `viz/js/*.js` for it; the
  scripts build some class names from templates (`csw-${g}`, `pf-head-v${n}`), so search for the
  prefix too.
- **Units.** Font sizes in `rem` or `em`. `px` only for hairlines (borders, strokes), breakpoints and
  SVG geometry.
- **Colors** come from the theme variables in `base.css`, never hard-coded, so light and dark both
  work.
- **No `!important`** unless it overrides a third-party style, and then say why in a comment.
- **A cleanup must not change how a page looks.** Take screenshots of every page before and after
  (phone, tablet and desktop widths, light and dark) and compare them.
