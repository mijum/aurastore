# Hanging rails and product stage: motion spec

Measured from a 32 s screen recording of the reference store (1364 x 618 px viewport, 30 fps, 970 frames).
Positions were tracked per frame: hook x-positions under the rod, item extents in the garment band, and the
product's width and height inside the product view. Numbers below are in recording pixels unless marked vw/vh.

## Why

Aura Store's rails should feel like the reference: clothes that turn to face you when you point at them,
neighbours that slide aside along the rod, and a click that lifts the piece off the rail into a full-screen
view where it can be turned all the way round.

## What the recording shows

### Rail layout at rest
- Rod spans the full width with end caps at both edges; items hang from hooks in a centred row.
- Apparel rail: 10 items, hook pitch 102 px (7.5 vw). Bag rail: 9 items, pitch 123 px (9 vw).
- At rest every item shows a real side-profile photo, 44-106 px wide. A paper price tag hangs at each hook.
- Garment band height about 255 px (about 19 vw); the rod sits about 35 px above the hanger necks.

### Hover: turn to face front
- Starts the frame the pointer enters an item (no dwell delay).
- Side view narrows like a card turning edge-on: 82 -> 74 -> 61 -> 40 px over about 130 ms (ease-in).
- Front view then fades in at full width (opacity only, about 80-100 ms) while the edge-on sliver vanishes.
  Whole turn: about 230 ms.
- Leaving: the front view holds for about 200 ms while it fades, then the side view unfolds from about 50 deg
  to flat over about 330 ms (ease-out). Whole return: about 550 ms.
- The caption under the rail cross-fades from the collection tagline to the hovered product's name.

### Hover: neighbours part
- In a settled state the push is symmetric: every item left of the active one moves left by S, every item to
  the right moves right by S, the active item does not move. Items translate rigidly (no tilt, no swing).
- S depends on the product: 88 px (black hoodie), about 82 (grey hoodie), 56 (bucket bag), 43 (hobo bag).
  It tracks the width of that product's front view: the active slot grows to front width plus about 27-38 px
  of air on each side.
- Hand-offs between neighbours dip the far items by about 11 px, and fast sweeps leave a smooth gradient of
  offsets. Both come from one model: a centred row of slots whose widths ease independently, with every
  position derived from the summed widths.
- Timing of the push: 20 % at 0.1 s, 57 % at 0.3 s, 82 % at 0.5 s, 98 % at 0.8 s (fits a critically damped
  spring with omega about 6.5-7, or ease-out-quad over 0.9 s).

### Click: lift into the product view
- The clicked piece leaves its slot and flies, growing, to the product view (shared-element transition).
  It hangs from a thin wire that runs up to the top edge.
- Backdrop: white (or the section's grey) at high opacity with a heavy blur, so the rail shows as ghosts.
  Fades in over about 150-200 ms.
- Flight about 0.5 s with a long ease-out tail (width 250 -> 275 px over the last 0.4 s).
- The info panel fades in after the flight starts (about 170 ms): index "04 / 10", name, price, Front/Back
  tabs, size chips, Add to cart, divider, name + "View in the shop", and Close at top right.
- Product centre at 33 % of the viewport width; product about 46 % of the viewport height. Panel starts at
  about 56 % of the width and is about 28 % wide.
- Close (button or backdrop): backdrop clears in about 100 ms, then the piece shrinks back into its slot over
  about 300-400 ms (ease-out). It lands front-facing because the slot is still the active one.

### Drag: turn it all the way round
- Grab cursor over the product, grabbing cursor while dragging.
- Rotation is about the product's vertical centre line; width follows |cos(angle)| exactly and there is no
  keystone distortion, so it is a flat rotateY.
- Front and back are separate images; they swap at edge-on (the back image even has a different outline).
- While dragging, the angle follows the pointer at roughly 0.6 deg per px and holds still when the pointer
  holds still. No live update of the Front/Back tabs.
- On release the piece settles to the nearest face (nearest multiple of 180 deg): exponential approach with
  time constant about 0.13-0.15 s, no overshoot, about 0.45 s in total. Released past 90 deg it settles on
  the back and the Back tab lights up.

## Approaches considered

**Rail layout**
1. *Centred row of springy slots* (chosen). Each item owns an expansion value that springs between 0 and 1;
   slot width = pitch + expansion x (front width + air - pitch). Reproduces every state measured above,
   including per-product push distances, hand-off dips and sweep gradients.
2. *Fixed push of +/-S around the active item.* Simpler, but cannot give per-product distances and snaps
   when the active item changes.
3. *The current scrolling rail with pendulum swing.* The reference neither scrolls nor swings; dropped.

**Product view rotation**
1. *Two faces on a rotateY card with hidden backfaces* (chosen). Matches the flat rotation measured above.
2. *Turntable image sequence (e.g. 36 photos per product).* Truest 3D, but needs dozens of renders per
   product that we do not have.

## Decisions on images (builder's call)

The reference uses three photos per product (side, front, back). Aura Store's cutouts are front views only.
- Side view at rest: the front cutout turned to 66 deg in perspective (|cos| about 0.41, which lands inside
  the reference's measured side widths), slightly darkened.
- Back view: the front cutout mirrored and slightly darkened, so the outline stays continuous through the turn
  the way a real back view would.
- Real side and back photos drop in without code changes: `public/showcase/side/<slug>.webp` and
  `public/showcase/back/<slug>.webp`, picked up by `scripts/generate-showcase-images.py --manifest-only`.

## Goals, non-goals, anti-goals

- Goals: the motion above on both straight rails; the same product view from the hero rail; keyboard and
  touch parity (tap to turn, tap again to open); reduced-motion users get instant state changes and fades.
- Non-goals: a new product page; changing the orbit or Try the Look sections (not in the recording).
- Anti-goals: anything that blocks the page while animating; jank from re-rendering React every frame
  (springs write transforms directly).
