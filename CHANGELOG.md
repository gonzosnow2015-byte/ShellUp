# ShellUp changelog

## board-stability: My Shells / Community board no longer flickers

Scott's prompt (t303), verbatim:

> The problem- When people lock up funds, make offers on escrow and anything really, theres a card that appears on a board called "My Shells". The cards have all the data from the lockup and remain there. Buttons appear on them when the lock timer is up and the claim is ready. My issue, is that the card list refresh keeps making cards disappear and reappear randomly as the refresh goes through. (There's a community shells board too where if the user wants it public and visble they can do so).
>
> Goal- To make all cards hit the boards as soon as they are created. To have them load up as soon as we land on the site, no 30sec load time as the board reads the chain. If theres refreshes it needs to happen on the back-end and anything that comes up on the board should be locked in until theres any changes to the state.
>
> Acceptable- Telling people it takes 30secs to load. We have text that says "Reading shells" that pops up for 30secs on a timer, to allow the board to load. The cards MUST remain on there when they are read. No disappearing. We may need to test this on a live URL that isnt shellup.io. So I can connect wallet outside the sandbox to see if theres any issues live. My netlify credits are low though so not sure how to test live.
>
> ... The current Shellup code is solid, cards hit the board as soon as theyre created, but I still think the drip lock ups cards are taking 20-30secs to load. Can we have two boards? One in the background constantly refreshing and lookingbfor new data.. and one up front with the funtions it usually has, claim buttons and all that stuff, that gets filled with the info from the backend refresh?

### Root causes found
- `src/routes/index.tsx` `Home()` wallet watcher: an empty `accountsChanged` (wallets emit one briefly) set `account` to "", and `account` gates the whole "My Shells" panel, so every card vanished and came back. Now an empty list is re-checked after 1.5 s before it clears anything.
- `src/routes/index.tsx` `byShellAge()`: the sort mixed "by date" and "by id", which is not a consistent order. When a card's date arrived late, the list reshuffled. Now a proper total order.
- `src/routes/index.tsx` `lockById / lockDrips / lockPots / keepDeals`: merged by only filling gaps, so a card never got newer state (claimed amount, settled, cancelled) from a background read, and every refresh path had its own merge. One shared `upsertRows()` now (src/lib/board-store.ts): add or move forward, never remove, never go backward.
- `src/lib/shells.ts` `readQuietBoxes / readDripContract / readPotContract`: `allowFailure: false` meant one failed entry threw away the whole page, and later pages were never read. Failed entries are now skipped.
- Overlapping 20 s refreshes (no in-flight guard) raced each other. Now single-flight.
- 429s: viem split every multicall into a new `eth_call` per 1 KB, so one board read fired ~120 requests in 8 s and the public RPC rate-limited. Now one call per chunk (about 18 requests).

### Drip-lock slowness
- Creating a drip, steady or inherit lock awaited a FULL board read (`readDripBoxes()` etc.), which also waited on two `eth_getLogs` scans (5M and 400k block ranges) with 20 s timeouts and 3 retries each, and read the two drip contracts one after the other. The log scans only decorate cards (dates, cancelled flag) and the public RPC caps `eth_getLogs` ranges, so they were slow or failing for nothing.
- Now: log reads never block the cards (1.2 s grace, then applied when they land), one try with a 6 s timeout, 5 min back-off after a failure, last good answer reused. Both drip contracts and both steady contracts read in parallel. After a create, only the newest 12 cards are read, so the new card lands in about a second.

### Changes
- New `src/lib/board-store.ts`: `upsertRows`, `mergeRow`, `saveBoard/loadBoard` (bigint-safe), `singleFlight`.
- Boards are cached in localStorage and painted on landing, then merged with the chain reads. "Reading shells..." now ends as soon as every list has answered once (30 s stays as the cap).
- `vite.config.ts`: `NITRO_PRESET` env var can override the preset (default unchanged: vercel). No effect on the production build.
- No contract changes. No transactions.

## intro-colour: no frame, page hex hidden during the intro, flat background matched to the video

Scott's prompt (t336), verbatim:

> Yes do the no frame idea. Remove the hex and match the background.

### Changes
- Removed the neon frame from t331: the `.monchel-intro-frame` wrapper, the two rolling comets, the `@property` angle and the bottom extension (`src/monchel-entry.tsx`, `src/styles.css`).
- `.monchel-entry` (the fixed intro overlay, `inset: 0`, plus `100dvh` so it covers the full screen when the mobile address bar resizes): no `/hex.svg`, flat `background-color: #0f0b1d` = rgb(15, 11, 29). That is the intro video's background as Chrome renders it, measured at native size on the edges of the poster v2 and of the video at 0 s, 1.5 s and 2.9 s (median and most common colour (15, 11, 29) in all of them). The still, the video and the logo now sit on one flat background.
- The Monad logo sits below the video/poster box (`top: calc(100% + 14px)`), on the flat background, so the video's bottom edge does not cut through it.
- End of the intro is unchanged: the flat colour fades to black over 1 s, then the overlay fades out over 1.1 s while the page (hex + `#0e091c`) fades in, so the hex comes back through the existing fade with no flash.

## intro-colour: original video restored, poster graded to match it, neon frame around the intro

Scott's prompt (t331), verbatim:

> The new monchel intro frame looks lower def. Just match the initial frame with the rest of the original video. Keep everything sharp. Also what can you do with this square around the video. ifthis cant be removed then we may need to add a frame around the square and extend the box down to accommodate for the logo appearance. Try to remove the square first if its possible, if not all good, we add a purple neon frame with rolling light accents lol.

### Video back to the original
- `src/monchel-entry.tsx`: the intro `<video>` uses `/monchel-intro.mp4` again (the original, untouched file).
- Deleted `public/monchel-intro-v2.mp4` (the BT.601-tagged copy from the last change).

### Poster (the still of Monchel standing) graded to match the original video
- New `public/monchel-intro-poster-v2.png`: the original `monchel-intro-poster.jpg` with only a smooth per-channel colour curve applied, so it matches the original video's first frame as Chrome shows it (untagged, so Chrome reads it as BT.709 and shows it paler). Same 1104×832 size, saved as lossless PNG. The old poster file is kept.
- The curve is pinned at black and at the dark background level, so the background is not lifted.
- Measured in local Chrome at native size: foreground ΔE between the still and the video's first frame 6.64 → 1.68; background ΔE 1.22 → 0.40; foreground saturation 0.588 → 0.526 (video 0.529).
- Sharpness (foreground Laplacian variance): old poster 44.8, poster v2 45.9, original video frame 23.2. The poster stays as sharp as before and is sharper than the video.

### The square around the video
- Cause: the video (and the poster) are opaque and carry their own faint baked-in hex pattern, which is a different scale and phase from the page's `/hex.svg`. The fill colours are almost the same, but the hex lines stop at the media's edge, so the 1104×832 rectangle shows. It is there in every phase (hold, play, shell + logo) and is easiest to see in the shell + "Powered by MONAD" phase.
- Tried to remove it:
  - Edge feather with `mask-image`: Monchel reaches within about 3% of the bottom edge (feet, dust clouds) and about 10% of the sides, so a feather wide enough to hide the edge would fade Monchel.
  - `mix-blend-mode: lighten`: removes the rectangle, but the page hex lines show through Monchel's dark areas (under-shell, outlines).
  - Crossfade to the transparent `public/entry/shell.png` sprite: different framing and size from the video's end frame, and it would only help the last phase.
- So the fallback Scott offered is used: a purple neon frame with rolling light accents.
  - New `.monchel-intro-frame` wraps the stage. Its left, right and top borders sit on the video's edges and cover them. The bottom is extended (58 px desktop, 54 px at ≤480 px) for the logo.
  - Two bright comets travel around the border (animated `@property` angle + masked conic-gradient). They stop for `prefers-reduced-motion` and fade out with the black-out.
  - The Monad logo moved from `top: 88%` to `top: 103%` of the stage, so it sits wholly in the bottom extension and the video's bottom edge no longer cuts through it.
- Known limit: the video's bottom edge is still a faint line inside the frame, between the shell and the logo strip, because the extension below it shows the page hex. It is visible when the dark tones are boosted and faint at normal contrast.

## intro-colour: Monchel intro video colour matches the still

Scott's prompt (t329), verbatim:

> Actually can we look at the intro and tweak it? The initial frame we use of Monchel standing, before he tucks into his shell, is the correct purple for Monchel, the video of him popping into his shell his colour is slight paler due to the video creation. So he looks vibrant then the video begins and he goes paler. Its not a mega huge difference but you can see it. Even if we pale out the first frame do it matches, if thats easier. Can you attempt to sort this?

### Cause
- The video `public/monchel-intro.mp4` (H.264, yuv420p) carries no colour metadata. Its pixels were encoded with the BT.601 matrix (ffmpeg decodes it that way and matches the poster, ΔE ≈ 1.7). Browsers assume BT.709 for an untagged video of this size, which shows Monchel paler and slightly lighter (Chrome: ΔE ≈ 7.0, saturation 0.588 → 0.532, chroma 56.3 → 50.6).

### Fix
- New `public/monchel-intro-v2.mp4`: same video stream, copied without re-encoding (`-c copy`), with BT.601 colour tags added (primaries/matrix BT.470BG, transfer SMPTE 170M, limited range). No pixel changes, no quality loss.
- `src/monchel-entry.tsx`: the intro `<video>` now uses `/monchel-intro-v2.mp4`. The still `monchel-intro-poster.jpg` is unchanged.
