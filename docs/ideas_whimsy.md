# Whimsy ideas (to review)

Small moments of delight suggested for the site on 2026-12-04, after a look at all four pages.
None are built yet. Ranked by delight for a live demo over effort (S = under an hour, M = a few hours).
Rule for all of them: nothing on the Findings charts (the "random" baseline bar is the credibility
anchor), and anything that moves is skipped under reduced motion.

| # | Idea | Where | What it is | Effort | Take |
|---|---|---|---|---|---|
| 1 | "This film didn't make the cut." | Trailer View, bad id or failed load | Stop the spinner, show that line plus "Search a film" and "Roll a random one". Also a bug fix: today a bad id shows "404" while the dots keep spinning and the note still says "Please wait" | S | do |
| 2 | Roll a trailer | Trailer View header, small link on Findings | Picks a film and plays a 1 s film-leader countdown (3, 2, 1) before loading. Draw only from a hand-picked list of films whose trailers play, since some links are dead | S | do |
| 3 | Search no-match line | Both search boxes | "Nothing by that name made the cut." Today the Trailer View dropdown closes silently and TrailerScope fades every dot with no message | S | do |
| 4 | Trailer-voice loading line | Trailer View loading overlay | "In a world... of 88 candidate shots", real counts only, the real status text stays underneath | S | maybe |
| 5 | Slate flip on shot change | Trailer View, "Trailer shot N" label | The number flips like a clapper slate, the frame does a 100 ms cut flash | S | skip: 100+ flips per trailer next to the video pulls eyes off the demo |
| 6 | Projector warm-up | TrailerScope map, first load | Dots fade in from the center with a faint grain that fades out | M | skip: delays reading the map |
| 7 | Logo reels spin | Header camera icon | Reels turn once on hover; theme toggle "dims the house lights" | S | skip: nobody hovers the logo on stage |
| 8 | Copy ticket | Trailer View | Copies the link at the current moment, toast "Ticket printed, link copied" | S | skip for the demo, nice later |
| 9 | Hidden "in a world" search | Trailer View search | Typing it rolls a random film (needs #2) | S | only if typed on stage |
