import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatBDT } from '../../utils/formatters';
import { FaceImage, HangTag, METAL_ROD, RailHook, WoodenHanger } from './RailParts';
import { ProductStage } from './ProductStage';
import { atRest, type Spring, stepSpring } from './springs';
import { clamp, fillTo, fitBox, itemTransform, prefersReducedMotion, priceOf, useElementWidth, viewsOf, type ShelfPiece } from './showcaseUtils';
import type { SectionSettings } from '../../../shared/storefront';

interface HangingRailProps {
  id?: string;
  pieces: ShelfPiece[];
  /**
   * Studio settings (SECTION_FIELDS.STRAIGHT_RAIL): label, tagline (the line under the rail while nothing is
   * pointed at), button, rail style and background, hover and click behaviour, how many pieces hang on a wide
   * screen (fewer when they would not fit), and how fast the slots part (pushSpeed: 6.8 springs open like the
   * reference, ~57 % of the way at 0.3 s, ~98 % at 0.8 s).
   */
  settings: SectionSettings;
}

/** A front view turned this far reads as a side view (|cos| ~0.41, within the reference's side widths). */
const SIDE_TURN = 66;
const ROD_Y = 14;

// Timings fitted to the reference recording, frame by frame.
// Turning to face front: the side view swings edge-on (width ~ t^1.5 over 150 ms), then the front fades in,
// fully there at ~230 ms. Turning away: the front fades out over 200 ms, then the side view unfolds from
// edge-on with a fast start (65 % of its width ~70 ms after it appears), settled by ~600 ms.
const MOTION = {
  sideIn: 'transform 150ms cubic-bezier(0.33, 0, 0.67, 0.5), opacity 10ms linear 140ms',
  sideOut: 'transform 420ms cubic-bezier(0.16, 1, 0.3, 1) 190ms, opacity 1ms linear 190ms',
  frontIn: 'opacity 100ms ease-out 130ms',
  frontOut: 'opacity 200ms ease-in',
};
const CALM = { sideIn: 'opacity 120ms linear', sideOut: 'opacity 120ms linear', frontIn: 'opacity 120ms linear', frontOut: 'opacity 120ms linear' };

type Geometry = { pitch: number; maxW: number; maxH: number; hook: number; air: number; n: number };

const geometryFor = (bags: boolean, width: number, count: number): Geometry => {
  const pitch = bags ? clamp(width * 0.09, 66, 140) : clamp(width * 0.075, 58, 124);
  const maxH = bags ? clamp(width * 0.135, 112, 210) : clamp(width * 0.187, 150, 290);
  const margin = Math.max(16, width * 0.06);
  return {
    pitch,
    maxH,
    maxW: bags ? maxH * 1.25 : maxH * 0.92,
    hook: bags ? 34 : 26,
    // Air either side of a piece that has turned to face you (reference: 27-38 px at a ~110 px pitch).
    air: pitch * 0.28,
    n: clamp(Math.floor((width - 2 * margin) / pitch), 3, count),
  };
};

/**
 * Straight rail in the reference's manner. Pieces hang side-on; pointing at one turns it to face you while the
 * rest slide apart along the rod, and clicking it lifts it into the product stage where it can be turned round.
 */
export const HangingRail: React.FC<HangingRailProps> = ({ id, pieces: shelf, settings }) => {
  const bags = settings.variant === 'bags';
  const tone = settings.tone === 'mist' ? 'mist' : 'white';
  const count = Number(settings.itemCount);
  const turns = settings.hoverPreset !== 'none';
  const navigate = useNavigate();
  const [measureRef, width] = useElementWidth<HTMLDivElement>();
  const geo = useMemo(() => (width ? geometryFor(bags, width, count) : null), [bags, width, count]);
  const items = useMemo(() => (geo ? fillTo(shelf, geo.n) : []), [shelf, geo]);
  const pieces = useMemo(
    () =>
      items.map(({ product, item }) => {
        const views = viewsOf(product, bags ? 0.9 : 0.78);
        const box = geo ? fitBox(views.aspect, geo.maxW, geo.maxH) : { w: 0, h: 0 };
        const garment = product.category === 'Clothing';
        const neck = garment ? Math.max(8, box.w * 0.075) : 0;
        // At rest: the view set in the Studio. A side view without a real side photo is the front turned away.
        const restSideReal = item.restViewRole === 'SIDE' && Boolean(views.side);
        const rest = {
          src: item.restViewRole === 'SIDE' ? views.side ?? views.front : item.restViewRole === 'BACK' ? views.back ?? views.front : views.front,
          turn: item.restViewRole === 'SIDE' && !views.side ? SIDE_TURN : 0,
          dim: item.restViewRole === 'SIDE' && !views.side,
        };
        const hoverSrc = item.hoverViewRole === 'SIDE' ? views.side ?? views.front : item.hoverViewRole === 'BACK' ? views.back ?? views.front : views.front;
        // A real side photo hangs at the front's height, but no wider than about its slot: a round beanie or a
        // three-quarter belt would otherwise cover its neighbours while the rail is at rest.
        const side = restSideReal && geo ? fitBox(views.sideAspect, Math.min(geo.maxW, geo.pitch * 1.1), box.h) : box;
        const delta = geo && turns ? Math.max(0, box.w + 2 * geo.air - geo.pitch) : 0;
        return { product, item, views, rest, hoverSrc, box, side, garment, neck, delta };
      }),
    [items, geo, bags, turns],
  );

  const [active, setActive] = useState<number | null>(null);
  const [stageIndex, setStageIndex] = useState<number | null>(null);
  const calm = useMemo(() => prefersReducedMotion(), []);

  const slotEls = useRef<(HTMLButtonElement | null)[]>([]);
  const frontEls = useRef<(HTMLSpanElement | null)[]>([]);
  const springs = useRef<Spring[]>([]);
  const target = useRef<number | null>(null);
  const stageRef = useRef<number | null>(null);
  const raf = useRef(0);
  const lastT = useRef(0);
  const leaveTimer = useRef(0);
  const pointerInside = useRef(false);
  const pointerType = useRef('mouse');
  const openedByKeyboard = useRef(false);
  const layoutData = useRef({ width, geo, pieces });
  layoutData.current = { width, geo, pieces };
  const pushOmega = useRef(0);
  pushOmega.current = Number(settings.pushSpeed);

  /** Place every slot from the springs: a centred row whose slot widths grow and shrink independently. */
  const layoutSlots = useCallback(() => {
    const { width: w, geo: g, pieces: ps } = layoutData.current;
    if (!g) return;
    const widths = ps.map((p, i) => g.pitch + (springs.current[i]?.x ?? 0) * p.delta);
    let x = (w - widths.reduce((a, b) => a + b, 0)) / 2;
    widths.forEach((sw, i) => {
      const el = slotEls.current[i];
      if (el) {
        el.style.width = `${sw.toFixed(2)}px`;
        el.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
      }
      x += sw;
    });
  }, []);

  const tick = useCallback(
    (now: number) => {
      const dt = Math.min(0.05, (now - lastT.current) / 1000);
      lastT.current = now;
      let moving = false;
      springs.current.forEach((s, i) => {
        const goal = target.current === i ? 1 : 0;
        stepSpring(s, goal, pushOmega.current, dt);
        if (atRest(s, goal)) {
          s.x = goal;
          s.v = 0;
        } else moving = true;
      });
      layoutSlots();
      raf.current = moving ? requestAnimationFrame(tick) : 0;
    },
    [layoutSlots],
  );

  const kick = useCallback(() => {
    if (calm) {
      springs.current.forEach((s, i) => {
        s.x = target.current === i ? 1 : 0;
        s.v = 0;
      });
      layoutSlots();
      return;
    }
    if (!raf.current) {
      lastT.current = performance.now();
      raf.current = requestAnimationFrame(tick);
    }
  }, [calm, layoutSlots, tick]);

  const activate = useCallback(
    (i: number) => {
      window.clearTimeout(leaveTimer.current);
      if (target.current === i) return;
      target.current = i;
      setActive(i);
      kick();
    },
    [kick],
  );

  const deactivate = useCallback(() => {
    if (stageRef.current !== null || target.current === null) return;
    target.current = null;
    setActive(null);
    kick();
  }, [kick]);

  // Keep one spring per slot, and lay the row out before the browser paints.
  useLayoutEffect(() => {
    springs.current = pieces.map((_, i) => springs.current[i] ?? { x: 0, v: 0 });
    if (target.current !== null && target.current >= pieces.length) {
      target.current = null;
      setActive(null);
    }
    layoutSlots();
  }, [pieces, layoutSlots]);

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      window.clearTimeout(leaveTimer.current);
    },
    [],
  );

  /** Open a piece: lift it into the stage, go to its page, or nothing (Studio setting). */
  const open = (i: number, byKeyboard: boolean) => {
    activate(i);
    if (settings.clickBehavior === 'product_page') navigate(`/product/${pieces[i].product.slug}`);
    if (settings.clickBehavior !== 'stage') return;
    openedByKeyboard.current = byKeyboard;
    stageRef.current = i;
    setStageIndex(i);
  };

  const onSlotClick = (i: number, e: React.MouseEvent) => {
    const byKeyboard = e.detail === 0;
    // On touch the first tap turns the piece round; the second opens it.
    if (!byKeyboard && pointerType.current === 'touch' && target.current !== i) {
      activate(i);
      return;
    }
    open(i, byKeyboard);
  };

  const onStageClosed = useCallback(() => {
    const i = stageRef.current;
    stageRef.current = null;
    setStageIndex(null);
    if (i !== null && openedByKeyboard.current) slotEls.current[i]?.focus({ preventScroll: true });
    else if (!pointerInside.current) deactivate();
  }, [deactivate]);

  const getOrigin = useCallback(() => (stageRef.current !== null ? frontEls.current[stageRef.current]?.getBoundingClientRect() : null), []);

  if (shelf.length === 0) return null;

  const motion = calm ? CALM : MOTION;
  const railH = geo ? ROD_Y + geo.hook + Math.max(...pieces.map((p) => p.neck + p.box.h), 0) + 28 : 0;
  const activeProduct = active !== null ? pieces[active]?.product : undefined;

  return (
    <section id={id} className={`isolate relative scroll-mt-20 overflow-hidden py-14 sm:py-20 ${tone === 'mist' ? 'bg-[#e8e9ed]' : 'bg-white'}`}>
      <p className="mb-8 flex items-center justify-center gap-3 px-5 text-[11px] font-semibold uppercase tracking-[0.22em] sm:mb-12 sm:text-xs">
        <span className="text-neutral-900">{String(settings.eyebrow)}</span>
        <span className="h-3.5 w-px bg-neutral-300" aria-hidden="true" />
        <span className="text-neutral-400">{String(settings.eyebrowMuted)}</span>
      </p>

      <div
        ref={measureRef}
        className="relative w-full"
        style={{ height: railH }}
        onPointerEnter={() => {
          pointerInside.current = true;
          window.clearTimeout(leaveTimer.current);
        }}
        onPointerLeave={() => {
          pointerInside.current = false;
          window.clearTimeout(leaveTimer.current);
          leaveTimer.current = window.setTimeout(deactivate, 80);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !pointerInside.current) deactivate();
        }}
      >
        {/* rod with end caps */}
        <div className="pointer-events-none absolute inset-x-0 h-[6px]" style={{ top: ROD_Y - 3, background: METAL_ROD }} />
        <div className="pointer-events-none absolute inset-x-0 h-3 bg-gradient-to-b from-black/10 to-transparent blur-[2px]" style={{ top: ROD_Y + 3 }} />
        {(['left-2 sm:left-3', 'right-2 sm:right-3'] as const).map((side) => (
          <div
            key={side}
            className={`pointer-events-none absolute ${side} z-20 h-[15px] w-5 rounded-[3px] shadow-[0_2px_5px_rgba(0,0,0,0.18)]`}
            style={{ top: ROD_Y - 7.5, background: 'linear-gradient(180deg,#f3f4f6,#c3c6cb 45%,#9ea2a8 62%,#e3e5e8)' }}
          />
        ))}

        {geo &&
          pieces.map(({ product, item, views, rest, hoverSrc, box, side, garment, neck }, i) => {
            // With hover set to "none" pieces keep their rest view; the name below still changes.
            const isActive = turns && active === i;
            const top = ROD_Y + geo.hook + neck;
            const hanger = item.hookType === 'HANGER' || item.hookType === 'CLIP';
            return (
              <button
                key={`${product.id}-${i}`}
                ref={(el) => (slotEls.current[i] = el)}
                data-studio-product={product.id}
                type="button"
                className="group absolute left-0 top-0 h-full cursor-pointer outline-none"
                style={{ width: geo.pitch, zIndex: isActive ? 3 : 1 }}
                onPointerDown={(e) => (pointerType.current = e.pointerType)}
                onPointerEnter={(e) => e.pointerType !== 'touch' && activate(i)}
                onFocus={() => activate(i)}
                onClick={(e) => onSlotClick(i, e)}
                aria-label={`${product.name}, ${formatBDT(priceOf(product))}. Open to see it from every side.`}
              >
                <span
                  className="pointer-events-none absolute left-1/2 top-0 block h-full w-0"
                  style={{ visibility: stageIndex === i ? 'hidden' : undefined }}
                >
                  {item.hookType !== 'NONE' && (
                    <span className="absolute left-0" style={{ top: ROD_Y }}>
                      <RailHook length={geo.hook + (garment ? 2 : 8)} />
                    </span>
                  )}

                  <span className="absolute block" style={{ left: -box.w / 2, top, width: box.w, height: box.h, transform: itemTransform(item) }}>
                    {/* view at rest (by default the side): a real photo, or the front turned away */}
                    <span
                      className="absolute top-0 block"
                      style={{
                        left: (box.w - side.w) / 2,
                        width: side.w,
                        height: side.h,
                        transform: `perspective(800px) rotateY(${isActive && !calm ? 90 : rest.turn}deg)`,
                        opacity: isActive ? 0 : 1,
                        transition: isActive ? motion.sideIn : motion.sideOut,
                        filter: rest.dim ? 'brightness(0.88)' : undefined,
                      }}
                    >
                      {hanger && <WoodenHanger width={side.w} bar={item.hookType === 'CLIP'} />}
                      <FaceImage src={rest.src} alt="" cutout={views.cutout} shape={garment ? 'garment' : 'bag'} />
                    </span>

                    {/* view on hover (by default the front), faded in once the rest view is edge-on */}
                    <span
                      ref={(el) => (frontEls.current[i] = el)}
                      className="absolute inset-0 block"
                      style={{ opacity: isActive ? 1 : 0, transition: isActive ? motion.frontIn : motion.frontOut }}
                    >
                      {hanger && <WoodenHanger width={box.w} bar={item.hookType === 'CLIP'} />}
                      <FaceImage src={hoverSrc} alt="" cutout={views.cutout} shape={garment ? 'garment' : 'bag'} />
                    </span>
                  </span>

                  {item.showPriceTag && (
                    <HangTag
                      label={formatBDT(priceOf(product))}
                      tilt={item.tagAngleDeg ?? -9 + ((i * 7) % 11)}
                      style={{ left: 3, top: ROD_Y + geo.hook - (garment ? 4 : 10) }}
                    />
                  )}
                  <span className="absolute -bottom-1 left-0 h-0.5 w-6 -translate-x-1/2 rounded-full bg-neutral-900 opacity-0 group-focus-visible:opacity-100" />
                </span>
              </button>
            );
          })}
      </div>

      {/* tagline and product name share one grid cell, so the line can wrap on phones without overlapping */}
      <div className="mx-auto mt-8 grid max-w-2xl px-5 text-center sm:mt-10" aria-live="polite">
        <p
          className={`text-sm font-semibold text-neutral-900 transition-opacity duration-200 [grid-area:1/1] ${
            activeProduct ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {String(settings.body)}
        </p>
        {activeProduct && (
          <p key={`${activeProduct.id}-${active}`} className="animate-fade-in text-sm font-semibold text-neutral-900 [grid-area:1/1]">
            {activeProduct.name}
          </p>
        )}
      </div>

      <div className="mt-5 flex justify-center">
        <Link
          to={String(settings.ctaHref)}
          className="rounded-full border border-neutral-300 bg-white/50 px-6 py-2.5 text-[13px] font-medium text-neutral-900 transition-colors hover:border-neutral-900 hover:bg-neutral-900 hover:text-white"
        >
          {String(settings.ctaLabel)}
        </Link>
      </div>

      {stageIndex !== null && pieces[stageIndex] && (
        <ProductStage
          product={pieces[stageIndex].product}
          index={stageIndex}
          total={pieces.length}
          getOrigin={getOrigin}
          onClosed={onStageClosed}
          tone={tone}
        />
      )}
    </section>
  );
};
