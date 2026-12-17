# Try the Look and the shoe orbit: rebuilt from the second reference recording

Date: 2026-12-16
Source: screen recording of the reference store (1364 x 660, 30 fps, 69 s), measured frame by frame.

## Intent

Make the homepage's "Try the Look" section and the shoe orbit behave and look like the reference store:
same layout, motion, timings, cursor, click behaviour, pop-up and per-item selection. The homepage
order follows the recording: hero rail, Try the Look, apparel rail, bags rail, orbit.

## Try the Look (`src/components/showcase/TryTheLook.tsx`)

**Assets.** Six full-length models photographed in catalogue pieces (generated in Gemini with the
owner's approval), cut out of their backdrop by `scripts/cut-look-models.py` into
`public/showcase/looks/<id>.webp` (1400 px tall, transparent). Pins are percentages of the cut-out
(`LOOKS` in `showcaseUtils.ts`), numbered top to bottom to match the sidebar.

**Layout** (desktop; H = window height minus the sticky header, clamped 560-760):
- Section is one screen tall, background #f0f0f0. Feet 118 px above the bottom, head about 148 px below
  the top (figure height H - 266), timeline 63 px above the bottom.
- Stage spans from the window edge to 15 px past the column (centre at 487 px of 1364).
- Ring by distance d from the centre: x = 0, 0.292, 0.452, 0.35 (ghost) of the stage width;
  scale 1, 0.89, 0.79, 0.64; blur 0, 2.4, 4.6, 7 px; opacity 1, 1, 0.92, 0.22. The look opposite the
  centre is drawn on both sides behind the first neighbours. Each model has a faint floor reflection.
- Timeline: 2 px segments, 44 px wide (190 px for the playing look, with its title), 6 px apart; past
  segments darker. Long thin arrows; pause/play beside the right arrow.
- Sidebar 316 px: "In this look", scrollable cards (92 x 115 picture, number badge, NEW label, brand,
  name, price, +), "Complete the look" bundle (10% with code LOOK10) and a 55 px black button. The list
  keeps the platform scrollbar in the page margin, as in the reference.

**Motion and input.**
- Autoplay: 5 s per look, shown as the black fill of the playing segment. It keeps running on hover;
  the pause button stops it, and opening a look pauses it (it stays paused after closing).
- Slide: exponential settle, tau 0.12 s (at rest about 0.45 s).
- Drag anywhere on the stage; release carries on with momentum (up to 1.5 looks) and settles. A press
  that stopped moving before release does not fling. The bundle button is disabled while dragging.
- Cursor (fine pointers only): 84 px ring with "DRAG"; frosted ring with "VIEW" over the centre model.
  Press: shrinks to an 18 px black dot. Release: grows back as a black disc with white lettering, then
  drains to the ring (about 0.6 s). Hidden over the controls.
- Click a side model: it comes to the centre. Click the centre model: neighbours fade, the model grows
  1.38x (it lands with its feet 59 px above the bottom), the title becomes the look's name, a 48 px
  close button appears, the timeline hides. Dots pop in 560 ms after the click, 100 ms apart, with a
  pulsing ring; caption "Tap a dot to shop the piece".
- Dot hover: dot turns black, a white pill shows the name, the sidebar scrolls that card to the top and
  turns its badge black. A dot opens the product page.
- Leaving: Escape, the close button or a click on the stage (zoom-out cursor). Dots fade first, then
  the zoom reverses.
- Keyboard: arrows browse, Enter opens/closes, Escape closes. Reduced motion: no autoplay, no easing.

## Orbit (`src/components/showcase/OrbitShowcase.tsx`)

**Layout** (desktop, section 560 px, white): circle centred at 79.2% of the width and 535 px below
the top, radius 441 px; objects 21.5 degrees apart, the active one 31 degrees left of the top; scale
1, 0.63, 0.30, 0.27 by distance; rotation -2 + 9 degrees per step; earlier objects in front. Two faint
dashed circles (r 441 and 310). Readout at the left ("02 / 07", condensed bold name, price,
View details). Wheel 318 x 28 at 49.6% of the width, 388 px down, with a red dot and
"01 / Drag the wheel / 07". Sizes: 4 columns of 84 x 46 at 68.3% of the width, 290 px down.

**Motion and input.**
- The loop never ends. Drag the wheel (46 px per object, ring cursor), scroll over it, or use the arrow
  keys; dragging the objects works too. Release flings and settles (tau 0.11 s).
- The wheel's ribs sit round a cylinder (9 degrees apart, 17 degrees of turn per object), so they bunch
  up towards the ends as it turns.
- The readout dims to 32% while turning and comes back 120 ms after it settles; the name and sizes fade
  in for each new object.
- Click the active object (or View details, or Enter on the wheel) to open the pop-up; clicking another
  object turns to it first, then opens.

**Pop-up.** Full-screen white. Close at the top right. Big picture with a soft floor shadow, up to five
thumbnails (cut-out first, then the product photos; pictures that fail to load drop out), round
prev / next with the "02 / 07" count, name, price, "Shoe size" grid (114 x 46, #f5f5f5), a pill that
reads "Select a size" (grey, disabled) until a size is chosen, then "Add to bag", and
"View full details". Watches show "One size" and can be added at once. The size choice is shared with
the orbit.
- Opening: the object flies from its place on the orbit into the picture slot (440 ms) while the page
  fades in (400 ms) and the copy follows 120 ms later.
- Browsing: picture and copy blur out (260 ms), the next one blurs in (420 ms). The orbit underneath
  follows, so closing returns to the last one shown.
- Closing: Close or Escape; the object flies back to the orbit (360 ms) as the page fades out.
- Page scroll is locked while open, focus starts on Close, Tab stays inside, and focus returns afterwards.

## Decisions made without the owner (easy to change)

- The orbit has 4 shoes and 3 watches, because the catalogue has 4 shoes; watches stand slightly
  smaller and show "One size".
- In the orbit, View details opens the pop-up; View full details in the pop-up goes to the product page.
- Phone layout: stacked readout, orbit, wheel and sizes; the looks keep the ring with wider spacing.
- `useElementWidth` was fixed to keep observing after React's StrictMode remount (it stopped resizing
  in development).
