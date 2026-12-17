import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { formatBDT } from '../../utils/formatters';
import { FaceImage, HangTag, RailHook, WoodenHanger } from './RailParts';
import { ProductStage } from './ProductStage';
import { clamp, fillTo, itemTransform, prefersReducedMotion, priceOf, useElementWidth, viewsOf, type ShelfPiece } from './showcaseUtils';
import type { SectionSettings } from '../../../shared/storefront';

interface CurvedRailProps {
  id?: string;
  pieces: ShelfPiece[];
  /** Copy, motion and click settings from the Storefront Studio (see SECTION_FIELDS.CURVED_HERO_RAIL). */
  settings: SectionSettings;
}

/*
 * Each garment is a damped pendulum hanging from its hook (angle in degrees, positive = bottom swings left).
 * Three things move it: a slow breeze that drifts along the rail, the air the pointer pushes as it moves,
 * and the jolt of its own hook sliding when neighbours part.
 */
const SPRING = 48; // stiffness: about 1.1 swings a second
const DAMPING = 2.1; // cloth in air settles within a few swings
const MAX_SWING = 18;
const BREEZE_DEG = 1.4;
const AIR_GAIN = 0.3; // pointer push: grows with the square of its speed, like drag…
const AIR_CAP = 1200; // …up to a gust: a flick of the mouse swings a garment about 10 degrees, not over the rod
const AIR_REACH = 0.9; // the push fades over this many garment spacings, so mostly the garment under the cursor sways
const PART_REACH = 3; // garments this many places from the one in front don't move aside
const HOOK_GAIN = 0.1; // swing from the hook's own acceleration
const FOCUS_IN = 9; // how fast the rail responds to a pointer arriving (per second)
const FOCUS_OUT = 3.2; // and how gently it relaxes once the pointer leaves
const MAX_STEP = 1 / 60; // physics step: late frames are made up in steps no longer than this
const HANGER_NECK = 8; // the wooden hanger's neck shows this far above the collar

/**
 * Hero rail: garments hang side-on from a gently curved rod and sway in a light breeze. The garment under
 * the pointer (or chosen by drag, tap or arrow keys) turns to face forward while its neighbours part; moving
 * the pointer pushes air that sets the nearby garments swinging. With nothing chosen the rail relaxes again.
 */
export const CurvedRail: React.FC<CurvedRailProps> = ({ id, pieces, settings }) => {
  const [stageRef, width] = useElementWidth<HTMLDivElement>();
  const stageEl = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  const mobile = width > 0 && width < 640;
  const count = width ? clamp(Math.floor(width / (mobile ? 40 : 72)), 7, 15) : 0;
  const items = useMemo(() => fillTo(pieces, count), [pieces, count]);
  const turns = settings.hoverPreset !== 'none';

  /** The garment facing forward right now, or null while the rail is at rest (drives the caption and a11y). */
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [stageIndex, setStageIndex] = useState<number | null>(null);

  const visuals = useRef<(HTMLDivElement | null)[]>([]);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const swings = useRef<(HTMLDivElement | null)[]>([]);
  const restEls = useRef<(HTMLSpanElement | null)[]>([]);
  const frontEls = useRef<(HTMLSpanElement | null)[]>([]);
  const pointer = useRef({ x: 0, active: false, vx: 0, lastX: 0, lastT: 0 });
  /** A garment chosen by keyboard or tap; it stays in front until the rail loses focus or the pointer moves. */
  const chosen = useRef<number | null>(null);

  const getOrigin = useCallback(
    () => (stageIndex !== null ? visuals.current[stageIndex]?.getBoundingClientRect() : null),
    [stageIndex],
  );

  const cardW = mobile ? 62 : 100;
  const cardH = mobile ? 82 : 128;
  const hookLen = mobile ? 18 : 24;
  const stageH = mobile ? 230 : 290;
  const rodTop = mobile ? 34 : 44;
  const sag = Number(mobile ? settings.mobileCurveIntensity : settings.curveIntensity);
  const span = Math.min(width - (mobile ? 40 : 140), (count - 1) * (mobile ? 40 : 68));
  const x0 = (width - span) / 2;
  const step = count > 1 ? span / (count - 1) : 0;
  const push = cardW * (mobile ? 0.5 : 0.62);
  const mid = (count - 1) / 2;
  const turnDeg = Number(settings.turnDeg);
  const hoverScale = Number(settings.hoverScale) * (mobile ? 5 / 6 : 1); // phones grow 5/6 as much
  const rodY = useCallback(
    (x: number) => {
      const u = (x - width / 2) / (width / 2 + 20);
      return rodTop + sag * (1 - u * u);
    },
    [width, rodTop, sag],
  );
  /** Which way a garment turns: away from the middle of the rail. */
  const restSide = (i: number) => (i < mid ? -1 : 1);

  /*
   * Like the Hand Rail: each garment shows its rest view (by default a real side photo) and turns to its hover
   * view (by default the front). Without a side photo the rest view is the front turned away, a little darker.
   */
  const faces = items.map(({ product, item }) => {
    const views = viewsOf(product);
    const pick = (role: string) => (role === 'SIDE' ? views.side : role === 'BACK' ? views.back : undefined) ?? views.front;
    const fakeSide = item.restViewRole === 'SIDE' && !views.side;
    const restSrc = pick(item.restViewRole);
    const hoverSrc = pick(item.hoverViewRole);
    const restAspect = item.restViewRole === 'SIDE' && views.side ? views.sideAspect : views.aspect;
    return { views, restSrc, hoverSrc, fakeSide, flips: fakeSide || restSrc !== hoverSrc, restW: Math.min(cardW, cardH * restAspect) };
  });
  const facesRef = useRef(faces);
  facesRef.current = faces;

  // Everything the animation loop needs, refreshed on every render.
  const geometry = useRef({ count, x0, step, push, mid, cardW, hookLen, turnDeg, hoverScale, rodY, turns, followSpeed: Number(settings.followSpeed) });
  geometry.current = { count, x0, step, push, mid, cardW, hookLen, turnDeg, hoverScale, rodY, turns, followSpeed: Number(settings.followSpeed) };

  useEffect(() => {
    const el = stageEl.current;
    if (!el || count === 0) return;
    const reduced = prefersReducedMotion();
    const theta = new Float64Array(count);
    const omega = new Float64Array(count);
    const lastX = new Float64Array(count).fill(NaN);
    const lastV = new Float64Array(count);
    let presence = 0; // 0 = at rest, 1 = a garment is fully in front
    let focusX = 0;
    let shownFocus: number | null = null;
    let frame = 0;
    let last = performance.now();
    let visible = true;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (!visible) {
        last = now;
        return;
      }
      // Late frames (a busy or slow device) are made up in small steps, so the motion keeps real time and stays stable.
      const elapsed = Math.min(0.25, (now - last) / 1000);
      last = now;
      const steps = Math.max(1, Math.ceil(elapsed / MAX_STEP));
      const dt = elapsed / steps;
      const g = geometry.current;
      const ptr = pointer.current;
      const engaged = g.turns && (ptr.active || chosen.current !== null);
      const targetX = chosen.current !== null ? g.x0 + chosen.current * g.step : ptr.x;
      if (engaged && presence < 0.02) focusX = targetX; // arrive where the pointer is, don't sweep across
      // Neighbours slide aside to make room; the slide fades out PART_REACH places away, so the far ends of the rail stay put.
      const placeOf = (i: number, a: number) => {
        const d = i - a;
        return g.x0 + i * g.step + g.push * clamp(d, -1, 1) * clamp((PART_REACH - Math.abs(d)) / (PART_REACH - 1), 0, 1) * presence;
      };

      for (let s = 1; s <= steps; s++) {
        const t = now / 1000 - elapsed + s * dt;
        ptr.vx *= Math.exp(-dt * 10); // a still pointer stops pushing air
        if (engaged) focusX += (targetX - focusX) * (1 - Math.pow(1 - clamp(g.followSpeed, 0.01, 1), dt * 60));
        presence += ((engaged ? 1 : 0) - presence) * (1 - Math.exp(-dt * (engaged ? FOCUS_IN : FOCUS_OUT)));
        if (reduced) continue;
        const a = g.step ? (focusX - g.x0) / g.step : g.mid;
        for (let i = 0; i < g.count; i++) {
          const x = placeOf(i, a);
          // The hook's own acceleration (neighbours parting) swings the garment the other way.
          let accel = 0;
          if (!Number.isNaN(lastX[i])) {
            const v = (x - lastX[i]) / Math.max(dt, 1e-3);
            accel = clamp((v - lastV[i]) / Math.max(dt, 1e-3), -3000, 3000);
            lastV[i] = v;
          }
          lastX[i] = x;
          const breeze = BREEZE_DEG * (0.6 * Math.sin(t * 0.7 + x * 0.005) + 0.4 * Math.sin(t * 1.6 + x * 0.013 + i));
          const dx = ptr.active && g.turns ? (x - ptr.x) / (AIR_REACH * g.step || 1) : 9;
          const air = -AIR_GAIN * clamp((ptr.vx * Math.abs(ptr.vx)) / 1000, -AIR_CAP, AIR_CAP) * Math.exp(-dx * dx);
          omega[i] += (-SPRING * (theta[i] - breeze) - DAMPING * omega[i] + air + HOOK_GAIN * accel) * dt;
          theta[i] = clamp(theta[i] + omega[i] * dt, -MAX_SWING, MAX_SWING);
        }
      }

      const a = g.step ? (focusX - g.x0) / g.step : g.mid;
      for (let i = 0; i < g.count; i++) {
        const slot = slots.current[i];
        const swing = swings.current[i];
        if (!slot || !swing) continue;
        const d = i - a;
        const toward = clamp(d, -1, 1);
        const f = presence * toward + (1 - presence) * (i < g.mid ? -1 : 1);
        const near = presence * Math.max(0, 1 - Math.abs(d));
        const x = placeOf(i, a);

        slot.style.left = `${x - g.cardW / 2}px`;
        slot.style.top = `${g.rodY(x)}px`;
        slot.style.zIndex = String(100 - Math.round(Math.abs(d) * 4 * presence));
        swing.style.transform = `rotate(${theta[i].toFixed(2)}deg) scale(${(1 + g.hoverScale * near).toFixed(4)})`;

        // Turning to face forward: the rest view swings edge-on, then the hover view swings in from the other edge.
        const face = facesRef.current[i];
        const restEl = restEls.current[i];
        const frontEl = frontEls.current[i];
        if (face && restEl && frontEl) {
          const facing = 1 - Math.abs(f); // 0 = rest view, 1 = hover view square on
          const dir = f < 0 ? -1 : 1;
          if (face.flips) {
            const base = face.fakeSide ? g.turnDeg : 0;
            const out = clamp(facing / 0.5, 0, 1);
            const into = clamp((facing - 0.5) / 0.5, 0, 1);
            restEl.style.transform = `perspective(700px) rotateY(${(-dir * (base + (90 - base) * out)).toFixed(2)}deg)`;
            restEl.style.opacity = facing < 0.5 ? '1' : '0';
            frontEl.style.transform = `perspective(700px) rotateY(${(dir * 90 * (1 - into)).toFixed(2)}deg)`;
            frontEl.style.opacity = facing < 0.5 ? '0' : '1';
          }
        }
      }

      const front = presence > 0.5 ? clamp(Math.round(a), 0, g.count - 1) : null;
      if (front !== shownFocus) {
        shownFocus = front;
        setFocusIndex(front);
      }
    };

    const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    io.observe(el);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
    };
  }, [count]);

  if (pieces.length === 0) return null;

  /** Click on the piece in front: lift it into the stage, open its page, or nothing (Studio setting). */
  const open = (i: number) => {
    if (settings.clickBehavior === 'stage') setStageIndex(i);
    else if (settings.clickBehavior === 'product_page') navigate(`/product/${items[i].product.slug}`);
  };

  const indexAt = (clientX: number) => {
    const rect = stageEl.current?.getBoundingClientRect();
    if (!rect || step === 0) return Math.round(mid);
    return clamp(Math.round((clientX - rect.left - x0) / step), 0, count - 1);
  };

  const trackPointer = (e: React.PointerEvent) => {
    const rect = stageEl.current?.getBoundingClientRect();
    if (!rect) return;
    const ptr = pointer.current;
    const x = e.clientX - rect.left;
    const now = performance.now();
    const dt = (now - ptr.lastT) / 1000;
    if (ptr.active && dt > 0 && dt < 0.1) ptr.vx = 0.6 * ptr.vx + 0.4 * ((x - ptr.lastX) / dt);
    ptr.x = x;
    ptr.lastX = x;
    ptr.lastT = now;
  };

  /** Only the band where the garments hang counts as hovering, not the empty rod or the space below it. */
  const overGarments = (e: React.PointerEvent) => {
    const rect = stageEl.current?.getBoundingClientRect();
    if (!rect) return false;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const top = rodY(x);
    return x >= x0 - cardW / 2 && x <= x0 + span + cardW / 2 && y >= top - 8 && y <= top + hookLen + HANGER_NECK + cardH + 8;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.buttons === 0) return;
    trackPointer(e);
    pointer.current.active = overGarments(e);
    chosen.current = null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    trackPointer(e);
    pointer.current.active = overGarments(e);
    pointer.current.vx = 0;
    if (e.pointerType !== 'mouse') chosen.current = null;
  };

  /** Touch: the garment under the finger stays in front after lifting it, so a second tap can open it. */
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    chosen.current = overGarments(e) ? indexAt(e.clientX) : null;
    pointer.current.active = false;
  };

  const onPointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    pointer.current.active = false;
    chosen.current = null;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const from = chosen.current ?? focusIndex ?? Math.round(mid);
    if (e.key === 'ArrowRight') chosen.current = clamp(focusIndex === null ? from : from + 1, 0, count - 1);
    else if (e.key === 'ArrowLeft') chosen.current = clamp(focusIndex === null ? from : from - 1, 0, count - 1);
    else if ((e.key === 'Enter' || e.key === ' ') && focusIndex !== null) open(focusIndex);
    else return;
    e.preventDefault();
  };

  const current = focusIndex !== null ? items[focusIndex]?.product : undefined;

  return (
    <section id={id} className="isolate relative scroll-mt-20 overflow-hidden bg-white pt-12 sm:pt-16">
      <p className="mb-6 flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] sm:mb-10 sm:text-xs">
        <span className="text-neutral-900">{String(settings.eyebrow)}</span>
        <span className="h-3.5 w-px bg-neutral-300" />
        <span className="text-neutral-400">{String(settings.eyebrowMuted)}</span>
      </p>

      <div
        ref={(node) => {
          stageRef(node);
          stageEl.current = node;
        }}
        className="relative w-full touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20"
        style={{ height: stageH }}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerLeave}
        onKeyDown={onKeyDown}
        onBlur={() => (chosen.current = null)}
        tabIndex={0}
        role="listbox"
        aria-label="Collection rail. Use the arrow keys to browse and Enter to open a piece."
        aria-activedescendant={current ? `rail-item-${focusIndex}` : undefined}
      >
        {width > 0 && (
          <>
            <svg className="pointer-events-none absolute inset-0" width={width} height={stageH} aria-hidden="true">
              <defs>
                <linearGradient id="curved-rod" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#fbfbfc" />
                  <stop offset="0.45" stopColor="#c3c6cc" />
                  <stop offset="0.75" stopColor="#8e939b" />
                  <stop offset="1" stopColor="#d7d9dd" />
                </linearGradient>
              </defs>
              <path
                d={`M -20 ${rodTop} Q ${width / 2} ${rodTop + sag * 2} ${width + 20} ${rodTop}`}
                stroke="rgba(0,0,0,0.08)"
                strokeWidth={mobile ? 7 : 10}
                fill="none"
                transform="translate(0 5)"
                style={{ filter: 'blur(3px)' }}
              />
              <path
                d={`M -20 ${rodTop} Q ${width / 2} ${rodTop + sag * 2} ${width + 20} ${rodTop}`}
                stroke="url(#curved-rod)"
                strokeWidth={mobile ? 6 : 9}
                strokeLinecap="round"
                fill="none"
              />
            </svg>

            {items.map(({ product, item }, i) => {
              // Positions and turns are animated by the loop above; these are the resting values for the first paint.
              const restX = x0 + i * step;
              const face = faces[i];
              const hanger = item.hookType === 'HANGER' || item.hookType === 'CLIP';
              return (
                <div
                  key={`${product.id}-${i}`}
                  ref={(node) => (slots.current[i] = node)}
                  id={`rail-item-${i}`}
                  data-studio-product={product.id}
                  role="option"
                  aria-selected={i === focusIndex}
                  aria-label={`${product.name}, ${formatBDT(priceOf(product))}`}
                  className="absolute cursor-pointer"
                  style={{
                    left: restX - cardW / 2,
                    top: rodY(restX),
                    width: cardW,
                    visibility: stageIndex === i ? 'hidden' : undefined,
                  }}
                  onClick={() => {
                    if (i === focusIndex) open(i);
                    else chosen.current = i;
                  }}
                >
                  {item.hookType !== 'NONE' && <RailHook length={hookLen} />}
                  {item.showPriceTag && (
                    <HangTag
                      label={formatBDT(priceOf(product))}
                      tilt={item.tagAngleDeg ?? -10 + ((i * 7) % 9)}
                      style={{ left: cardW / 2 + 3, top: 5, transform: `scale(${mobile ? 0.85 : 1})`, transformOrigin: 'top left' }}
                    />
                  )}
                  <div
                    ref={(node) => (swings.current[i] = node)}
                    className="absolute left-0"
                    style={{ top: hookLen, width: cardW, height: cardH + HANGER_NECK, transformOrigin: '50% 0' }}
                  >
                    <div
                      ref={(node) => (visuals.current[i] = node)}
                      className="absolute left-0"
                      style={{ top: HANGER_NECK, width: cardW, height: cardH, transform: itemTransform(item) }}
                    >
                      {/* rest view (by default the side photo), as on the Hand Rail */}
                      <span
                        ref={(node) => (restEls.current[i] = node)}
                        className="absolute top-0 block"
                        style={{
                          left: (cardW - face.restW) / 2,
                          width: face.restW,
                          height: cardH,
                          transform: face.fakeSide ? `perspective(700px) rotateY(${-restSide(i) * turnDeg}deg)` : undefined,
                          filter: face.fakeSide ? 'brightness(0.82)' : undefined,
                        }}
                      >
                        {hanger && <WoodenHanger width={face.restW} bar={item.hookType === 'CLIP'} />}
                        <FaceImage src={face.restSrc} alt="" cutout={face.views.cutout} />
                      </span>
                      {/* hover view (by default the front), turned in as the rest view goes edge-on */}
                      <span
                        ref={(node) => (frontEls.current[i] = node)}
                        className="absolute inset-0 block"
                        style={{ opacity: face.flips ? 0 : 1, visibility: face.flips ? undefined : 'hidden' }}
                      >
                        {hanger && <WoodenHanger width={cardW} bar={item.hookType === 'CLIP'} />}
                        <FaceImage src={face.hoverSrc} alt="" cutout={face.views.cutout} />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-5 pb-12 sm:flex-row sm:items-end sm:justify-between sm:px-10 sm:pb-16">
        <div key={current?.id ?? 'rest'} className="min-h-[46px] animate-fade-in" aria-live="polite">
          {current && (
            <>
              <p className="text-[15px] font-semibold text-neutral-900">{current.name}</p>
              <p className="mt-0.5 text-[15px] text-neutral-700">{formatBDT(priceOf(current))}</p>
            </>
          )}
        </div>
        <div className="sm:text-right">
          <p className="max-w-xs text-lg font-bold leading-snug text-neutral-900 sm:ml-auto">{String(settings.body)}</p>
          <Link
            to={String(settings.ctaHref)}
            className="group mt-5 inline-flex items-center gap-2 border-b border-neutral-900 pb-1 text-sm font-medium text-neutral-900"
          >
            {String(settings.ctaLabel)}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
      </div>

      {stageIndex !== null && items[stageIndex] && (
        <ProductStage
          product={items[stageIndex].product}
          index={stageIndex}
          total={items.length}
          getOrigin={getOrigin}
          onClosed={() => setStageIndex(null)}
        />
      )}
    </section>
  );
};
