# Shape the Sound — selected development prompts

This is a curated English digest of prompts tracked in the frozen game revision `97b17c0`, not a full transcript. Each section is a **summary of what the prompt asked for**, not a claim that every request shipped or every test passed. Prompt numbers identify the source entries. The one verbatim excerpt is labeled. Private identifiers, local paths, internal handoff details, and raw diagnostic logs are omitted.

## 01 · Build the acoustic model

**Summary.** Implement a TypeScript solver for direct sound, first- and second-order specular reflections, and approximate diffraction around finite edges. Check that each segment is visible; treat absorption and distance by frequency band, and keep path lengths, delays, and powers available for display. Use analytically derived reflection lengths, a separate closed-room decay reference, and a fixed tram-versus-music fixture. Treat this as a game simulation, not a safety tool. Freeze the tests before implementing and report failures without changing the thresholds.

## 07, 09 · Make the model playable

**Summary.** Build a 3D street around a tram, a musician, a fountain, and a fixed café listening point. Let players move and rotate glass, a wooden wall, and a canopy. Give the player distinct pedestrian and overhead views, and drive the visible sound cues from the computed paths. Keep the objective anchored to the café even when the player walks elsewhere. Provide keyboard controls, readable numeric feedback, reduced motion, and opt-in sound. These early briefs describe earlier audio choices; the later playback brief below supersedes them.

## 11 · Keep the calculation responsive while things move

**Summary.** Check adjacent positions for the moving glass, tram, and listener using the raw direct, reflected, and diffracted band powers, not smoothed playback or display values. Address jumps near finite reflection edges or occluders with geometry-based weighting. Move solving to a worker and keep visual and audio results on the same accepted revision. Measure solver time and worker round-trip time separately.

## 26 · Show a computed tram-noise map

**Summary.** In overhead view, compute a grid with the same solver as the café reading, at a fixed tram position. Anchor the grid on the café, use a stable legend and contours, and compare glass-on and glass-off at the same camera, time, and scale. Compute a coarse map first and refine it on a separate worker; do not reuse a stale map for a new placement.

## 56 · Replace per-path playback with stable source buses

**Summary.** Keep calculating and displaying paths, but use one persistent playback bus per sound source. Sum linear power in three frequency bands, use the arriving energy to set stereo position, and feed later reflected energy into a fixed diffuse return. Smooth the mix controls without allocating a voice or delay node for each path. Test energy accounting and compare recordings under matched scene and source conditions.

**Verbatim excerpt (56):** “all paths are computed; playback aggregates band energy and late reverberation; individual arrival times are not played”.

## 61 · Open with a listening demonstration

**Summary.** Offer **Start with sound** and **Skip intro**. Show and play the same café scene as a legal glass move blocks the tram and makes the guitarist easier to hear. Use the game solver and mix rather than an added sound effect. Keep captions and keyboard focus usable, honor reduced motion, and never start sound on a silent skip. The original brief asked for ten seconds; prompt 86 superseded that timing with an eight-second live intro.

## 72, 75 · Turn the lesson into three puzzles

**Summary.** Ask the player to quiet the café, solve again at a different tram position, then protect both the café and a bench. Score the tram and guitar against a matched no-glass reference at each required seat. Verify that winning placements can be reached through legal player inputs, not just by jumping to a pose. Keep the map tied to the challenge’s tram position and announce the latest committed reading after a brief pause instead of announcing every update.

## 83, 86–89 · Make the result audible and visible

**Summary.** On success, compare two seconds without glass and three seconds with the winning glass at the same café, tram position, and scene time. Match each phase’s visible paths and noise map to its audio without changing the winning game state. Add readable objectives, captions, and a solved cue; respect mute and pause, and keep skip and replay available. Test the timing, map ownership, and cancellation; shorten the live intro to eight seconds. In final review, stop or defer the comparison when its controls are hidden and allow the full three-second glass phase even if a timer callback arrives late.

## Selection boundary

Prompts 54, 70, and 80 are excluded because they are not tracked in the frozen game revision. They cover, respectively, a superseded tram playback experiment, a queued audio-clock recovery proposal, and a local review-capture harness. They are not needed to explain the core design and implementation sequence.
