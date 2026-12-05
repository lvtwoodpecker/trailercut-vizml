# TrailerScope: what goes in (slide)

**What we have**
- MovieNet: three still frames per film shot, plus the film's subtitles
- Each trailer: the video and its audio

**What we feed the map: 56 numbers per trailer, in five groups**
- Pacing (10): cuts per minute, shot lengths and how much they vary, cut rate per quarter, whether shots get shorter toward the end
- Sound (9): loudness overall and per quarter, loud vs quiet gap, time spent quiet, hits and beats per minute, how bright it sounds
- Story (8): how much of the trailer we found in the film, which part of the film it comes from, first and last quarter shares, whether it keeps the film's order
- Visuals (21): how wide the shots are, and how much they look like 20 scenes an image model checks for (explosions, guns, kisses, night, crowds...)
- Dialogue (8): time with someone talking, words per minute, lines found in the subtitles and whether they play over their own scene, mood of those lines

**How the map works**
- One dot per trailer; UMAP squeezes the numbers onto a flat map, so trailers cut alike land close together
- Each view (All, Pacing, Sound, Story, Visuals, Dialogue) splits the trailers into 2 styles, e.g. Intense vs Light-hearted, Fast-cut vs Slow-cut
- Genre and year are never inputs; they only color the dots
