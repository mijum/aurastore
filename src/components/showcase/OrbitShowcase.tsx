import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { Product } from '../../types';
import { useCartAnimation } from '../../context/CartAnimationContext';
import { formatBDT } from '../../utils/formatters';
import { CUTOUT_ASPECT } from './cutouts';
import { BagCount } from './BagCount';
import type { SectionSettings, StoreChrome } from '../../../shared/storefront';
import { clamp, cutoutOf, fitBox, itemTransform, pad2, prefersReducedMotion, priceOf, sized, useElementWidth, type ShelfPiece } from './showcaseUtils';

/*
 * Geometry and timings measured from the reference recording (1364 px wide):
 * the objects ride a circle centred at 79.2 % of the width and 535 px below the section top, radius
 * 441 px, 21.5 degrees apart; the active one sits 31 degrees left of the top and in front of the rest.
 * Later ones climb away to the right; only the one just passed stays on the left, a little lower and
 * smaller, so nothing lands on the object in front or on the wheel.
 */
const ACTIVE_DEG = -31;
/** Size by distance from the active slot. */
const SCALES = [1, 0.63, 0.3, 0.27, 0.22];
/** Wheel: pixels of drag per object, and how far its ribs turn per object. */
const WHEEL_PX_PER_ITEM = 46;
const WHEEL_DEG_PER_ITEM = 17;
const RIB_STEP_DEG = 9;
/** Settling after a drag or a click: exponential, at rest ~0.45 s. */
const SETTLE_TAU = 0.11;
/** Pop-up: the object flies in over ~0.44 s, flies back over ~0.36 s; browsing blurs out then in. */
const OPEN_MS = 440;
const CLOSE_MS = 360;
const BLUR_OUT_MS = 260;

/** A small hollow ring, the reference's cursor over the wheel. */
const RING_CURSOR =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 22 22'%3E%3Ccircle cx='11' cy='11' r='6.5' fill='rgba(255,255,255,0.55)' stroke='%23111' stroke-width='1.4'/%3E%3C/svg%3E\") 11 11, ew-resize";

const wrapIndex = (n: number, count: number) => (count ? ((n % count) + count) % count : 0);
/** Signed distance from `pos` to item i on a loop of `count`, in [-count/2, count/2). */
const loopDistance = (i: number, pos: number, count: number) => {
  let d = wrapIndex(i - pos, count);
  if (d >= count / 2) d -= count;
  return d;
};

function scaleAt(ad: number) {
  const i = Math.min(Math.floor(ad), SCALES.length - 2);
  const t = clamp(ad - i, 0, 1);
  return SCALES[i] + (SCALES[i + 1] - SCALES[i]) * t;
}

const aspectOf = (product: Product): number =>
  cutoutOf(product) ? (product.views?.FRONT?.aspect ?? CUTOUT_ASPECT[product.slug] ?? 1.6) : 1.25;

/** Long names step down a size so they stay within three lines. */
const nameSize = (name: string, big: number) => (name.length > 24 ? big * 0.72 : name.length > 15 ? big * 0.86 : big);

interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
}

/** Moves a copy of an image between two boxes on screen (used to carry an object into and out of the pop-up). */
function flyImage(src: string, from: Box, to: Box, duration: number, easing: string): Promise<void> {
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  Object.assign(img.style, {
    position: 'fixed',
    left: `${to.cx - to.w / 2}px`,
    top: `${to.cy - to.h / 2}px`,
    width: `${to.w}px`,
    height: `${to.h}px`,
    zIndex: '90',
    pointerEvents: 'none',
    objectFit: 'contain',
    filter: 'drop-shadow(0 18px 14px rgba(0,0,0,0.16))',
    willChange: 'transform',
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(img);
  const start = `translate(${(from.cx - to.cx).toFixed(1)}px, ${(from.cy - to.cy).toFixed(1)}px) scale(${(from.w / to.w).toFixed(4)}) rotate(${from.rot.toFixed(2)}deg)`;
  const end = `rotate(${to.rot.toFixed(2)}deg)`;
  const anim = img.animate([{ transform: start }, { transform: end }], { duration, easing, fill: 'forwards' });
  return anim.finished.then(
    () => img.remove(),
    () => img.remove(),
  );
}

function useDesktop() {
  const query = '(min-width: 1024px)';
  const [desktop, setDesktop] = useState(() => (typeof window === 'undefined' ? true : window.matchMedia(query).matches));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return desktop;
}

type ModalStage = 'opening' | 'open' | 'closing';

/**
 * Shoes (and the watches beside them) ride a circle; the active one sits front and centre with its name,
 * price and sizes. A ribbed wheel turns them (drag it, scroll over it, or use the arrow keys); the loop
 * never ends. Click an object to open it full screen: it flies into the pop-up, where you can browse,
 * pick a size and add it to the bag.
 */
export const OrbitShowcase: React.FC<{
  id?: string;
  pieces: ShelfPiece[];
  /** Studio settings (SECTION_FIELDS.ORBIT): click behaviour, radius, spacing in degrees (21.5 measured from the reference). */
  settings: SectionSettings;
  cursor: StoreChrome['cursor'];
}> = ({ id, pieces, settings, cursor }) => {
  const navigate = useNavigate();
  const shown = pieces.slice(0, 9);
  const items = shown.map((p) => p.product);
  const stepDeg = Number(settings.stepDeg);
  const count = items.length;
  const reduced = useMemo(prefersReducedMotion, []);
  const desktop = useDesktop();
  const [wrapRef, W] = useElementWidth<HTMLDivElement>();

  // `target` counts steps without wrapping, so moves always take the short way round the loop.
  const [target, setTarget] = useState(1);
  const [frame, setFrame] = useState({ pos: 1 });
  const [dragging, setDragging] = useState(false);
  const [inView, setInView] = useState(false);
  const [selectedSize, setSelectedSize] = useState<Record<string, string>>({});
  const [modal, setModal] = useState<{ index: number; stage: ModalStage } | null>(null);
  const [flying, setFlying] = useState<number | null>(null);

  const sectionRef = useRef<HTMLElement | null>(null);
  const stageEl = useRef<HTMLDivElement | null>(null);
  const wheelEl = useRef<HTMLDivElement | null>(null);
  const itemEls = useRef(new Map<number, HTMLImageElement>());
  const sim = useRef({ pos: 1, last: 0 });
  const targetRef = useRef(1);
  const pendingOpen = useRef<number | null>(null);
  const drag = useRef<{ id: number; startX: number; startPos: number; lastX: number; lastT: number; v: number; active: boolean; px: number; wheel: boolean } | null>(null);
  const swallowClick = useRef(false);
  targetRef.current = target;

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const openModal = useCallback((index: number) => {
    pendingOpen.current = null;
    setFlying(index);
    setModal({ index, stage: 'opening' });
  }, []);

  // Opening a piece: the pop-up, its product page, or nothing (Studio setting). Refs keep this stable for the loop below.
  const clickRef = useRef(settings.clickBehavior);
  clickRef.current = settings.clickBehavior;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const openPiece = useCallback(
    (index: number) => {
      pendingOpen.current = null;
      if (clickRef.current === 'stage') openModal(index);
      else if (clickRef.current === 'product_page') navigate(`/product/${itemsRef.current[index].slug}`);
    },
    [openModal, navigate],
  );

  // One loop settles the orbit; a clicked object opens once it has arrived.
  useEffect(() => {
    if (!inView) return;
    let raf = 0;
    const loop = (t: number) => {
      const s = sim.current;
      const dt = s.last ? Math.min(0.05, (t - s.last) / 1000) : 1 / 60;
      s.last = t;
      if (!drag.current?.active) {
        const goal = targetRef.current;
        if (s.pos !== goal) {
          s.pos = reduced ? goal : s.pos + (goal - s.pos) * (1 - Math.exp(-dt / SETTLE_TAU));
          if (Math.abs(goal - s.pos) < 0.0008) s.pos = goal;
          setFrame({ pos: s.pos });
        } else if (pendingOpen.current !== null) {
          openPiece(pendingOpen.current);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sim.current.last = 0;
    };
  }, [inView, reduced, openPiece]);

  // Scrolling over the wheel turns it a step at a time instead of moving the page.
  useEffect(() => {
    const el = wheelEl.current;
    if (!el) return;
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      acc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(acc) >= 36) {
        setTarget((t) => Math.round(t) + Math.sign(acc));
        acc = 0;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [count]);

  const active = wrapIndex(Math.round(frame.pos), count);

  /** Turn to item i the short way round. */
  const goTo = useCallback(
    (i: number) => {
      let delta = wrapIndex(i, count) - wrapIndex(targetRef.current, count);
      if (delta > count / 2) delta -= count;
      if (delta < -count / 2) delta += count;
      const to = targetRef.current + delta;
      targetRef.current = to;
      setTarget(to);
      return to;
    },
    [count],
  );

  /** Jump straight to item i (used under the pop-up, where nobody sees the turn). */
  const snapTo = useCallback(
    (i: number) => {
      const to = goTo(i);
      sim.current.pos = to;
      setFrame({ pos: to });
    },
    [goTo],
  );

  if (count === 0) return null;

  const product = items[active];
  const sizes = product.sizes ?? [];
  const size = selectedSize[product.id] ?? '';
  const moving = dragging || Math.abs(frame.pos - target) > 0.02;

  // Layout. Desktop follows the reference measurements; narrow screens stack the readout above the orbit.
  const g = desktop
    ? {
        H: 560,
        R: Number(settings.orbitRadius),
        cx: W * 0.792,
        cy: 535,
        maxW: 365,
        maxH: 232,
        wheelX: W * 0.496,
        wheelY: 400,
      }
    : (() => {
        const R = W * Number(settings.mobileOrbitRadius);
        return { H: 720, R, cx: W / 2 + 0.515 * R, cy: 318 + 0.857 * R, maxW: W * 0.58, maxH: W * 0.42, wheelX: W / 2, wheelY: 520 };
      })();

  const geometry = (i: number) => {
    const item = items[i];
    const d = loopDistance(i, frame.pos, count);
    const ad = Math.abs(d);
    const s = scaleAt(ad);
    // Objects that have passed the front move a little further round, so they clear the one in front.
    const step = d < 0 ? d * (1 + 0.12 * Math.min(1, -d)) : d;
    const phi = ((ACTIVE_DEG + step * stepDeg) * Math.PI) / 180;
    const aspect = aspectOf(item);
    const box = fitBox(aspect, g.maxW, aspect < 1 ? g.maxH * 0.8 : g.maxH);
    // ...and sit a touch smaller, so a wide shoe there stays clear of the wheel.
    const behind = d < 0 ? 1 - 0.2 * Math.min(1, -d) : 1;
    return {
      d,
      ad,
      x: g.cx + g.R * Math.sin(phi),
      y: g.cy - g.R * Math.cos(phi),
      w: box.w * s * behind,
      h: box.h * s * behind,
      rot: -2 + d * 9,
      // Fade out far round the loop (and before an object would jump sides on a short list).
      // Behind the front only the nearest one stays, so nothing drifts over the wheel or off the bottom.
      opacity:
        clamp((3.5 - ad) / 0.6, 0, 1) *
        clamp((count / 2 - ad) / 0.45, 0, 1) *
        (d < 0 ? clamp((1.8 - ad) / 0.55, 0, 1) : 1),
    };
  };

  /** Where item i is on screen right now, for the flight into or out of the pop-up. */
  const boxOf = (i: number): Box | null => {
    const el = itemEls.current.get(i);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: el.offsetWidth, h: el.offsetHeight, rot: geometry(i).rot };
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>, px: number, wheel: boolean) => {
    if (e.button !== 0) return;
    pendingOpen.current = null;
    if (wheel) e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, startX: e.clientX, startPos: sim.current.pos, lastX: e.clientX, lastT: performance.now(), v: 0, active: false, px, wheel };
  };
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    if (!d.active) {
      if (Math.abs(dx) < (d.wheel ? 2 : 6)) return;
      d.active = true;
      setDragging(true);
      // Capture only once it is a drag, so a plain click still reaches the object under the pointer.
      if (!d.wheel) (e.target as Element).setPointerCapture?.(e.pointerId);
    }
    const now = performance.now();
    const instant = -(e.clientX - d.lastX) / d.px / Math.max(0.001, (now - d.lastT) / 1000);
    d.v = d.v * 0.7 + instant * 0.3;
    d.lastX = e.clientX;
    d.lastT = now;
    sim.current.pos = d.startPos - dx / d.px;
    setFrame({ pos: sim.current.pos });
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !d.active) return;
    setDragging(false);
    swallowClick.current = true;
    window.setTimeout(() => (swallowClick.current = false), 0);
    const v = performance.now() - d.lastT > 90 ? 0 : d.v;
    const to = Math.round(sim.current.pos + clamp(v * 0.22, -3, 3));
    targetRef.current = to;
    setTarget(to);
  };

  const onItemClick = (i: number) => {
    if (swallowClick.current) return;
    if (i === active && Math.abs(frame.pos - target) < 0.02) {
      openPiece(i);
      return;
    }
    goTo(i);
    pendingOpen.current = i;
  };

  const onWheelKey = (e: React.KeyboardEvent) => {
    const map: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (e.key in map) {
      e.preventDefault();
      setTarget((t) => Math.round(t) + map[e.key]);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      goTo(e.key === 'Home' ? 0 : count - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      openPiece(active);
    }
  };

  // The wheel's ribs sit round a cylinder: evenly spaced in angle, so they bunch up towards the ends.
  const wheelInnerW = desktop ? 310 : Math.min(310, W - 64);
  const ribPhase = ((frame.pos * WHEEL_DEG_PER_ITEM) % RIB_STEP_DEG + RIB_STEP_DEG) % RIB_STEP_DEG;
  const ribs: { x: number; edge: number }[] = [];
  for (let a = -90 + ribPhase; a < 90; a += RIB_STEP_DEG) {
    const rad = (a * Math.PI) / 180;
    ribs.push({ x: (wheelInnerW / 2) * (1 + Math.sin(rad)), edge: Math.abs(Math.sin(rad)) });
  }

  const orbitItems = W > 0 ? items.map((item, i) => ({ item, i, ...geometry(i) })).filter((o) => o.opacity > 0.01) : [];

  return (
    <section id={id} ref={sectionRef} className="relative isolate scroll-mt-[72px] overflow-hidden bg-white" aria-roledescription="carousel" aria-label="Shoes and watches">
      <div ref={wrapRef} className="relative mx-auto max-w-[1440px]" style={{ height: g.H }}>
        {/* Dashed guide circles */}
        {W > 0 && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            <circle cx={g.cx} cy={g.cy} r={g.R} fill="none" stroke="#dadada" strokeWidth="1" strokeDasharray="3 5" />
            <circle cx={g.cx} cy={g.cy} r={g.R * 0.703} fill="none" stroke="#e4e4e4" strokeWidth="1" strokeDasharray="3 5" />
          </svg>
        )}

        {/* Readout: fades back while the orbit turns, settles when it stops. */}
        <div
          className="absolute left-5 top-8 z-[60] w-[min(360px,80vw)] transition-opacity duration-300 sm:left-10 lg:left-[clamp(24px,4.7%,80px)] lg:top-[64px]"
          style={{ opacity: moving ? 0.32 : 1, transitionDelay: moving ? '0ms' : '120ms' }}
          aria-live="polite"
        >
          <p className="text-[11px] tracking-[0.22em] text-neutral-600">
            <span className="tabular-nums">{pad2(active + 1)}</span> / <span className="tabular-nums">{pad2(count)}</span>
          </p>
          <div key={product.id} className="orbit-readout-in">
            <h2
              className="mt-[14px] font-display font-bold uppercase leading-[0.94] tracking-[-0.005em] text-neutral-950 [font-stretch:75%]"
              style={{ fontSize: nameSize(product.name, desktop ? 64 : 46) }}
            >
              {product.name}
            </h2>
            <p className="mt-[18px] text-[20px] font-bold text-neutral-950">{formatBDT(priceOf(product))}</p>
            {settings.clickBehavior !== 'none' && (
              <button
                type="button"
                onClick={() => openPiece(active)}
                className="group mt-[22px] inline-flex items-center gap-3 border-b-[1.5px] border-neutral-950 pb-[5px] text-[13px] font-semibold text-neutral-950"
              >
                View details
                <ArrowRight className="h-4 w-5 stroke-[1.5] transition-transform group-hover:translate-x-1" />
              </button>
            )}
          </div>
        </div>

        {/* Orbit */}
        <div
          ref={stageEl}
          className="pointer-events-none absolute inset-0 z-[30] touch-pan-y select-none"
          onPointerDown={(e) => startDrag(e, desktop ? 150 : 110, false)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {orbitItems.map(({ item, i, ad, x, y, w, h, rot, opacity }) => {
            const cut = cutoutOf(item);
            return (
              <button
                key={item.id}
                data-studio-product={item.id}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onClick={() => onItemClick(i)}
                className="pointer-events-auto absolute block cursor-pointer touch-pan-y outline-none"
                style={{
                  left: x - w / 2,
                  top: y - h / 2,
                  width: w,
                  height: h,
                  transform: [`rotate(${rot.toFixed(2)}deg)`, itemTransform(shown[i].item)].filter(Boolean).join(' '),
                  // The object in front is on top; the further round, the further back.
                  zIndex: 100 - Math.round(ad * 10),
                  opacity: flying === i ? 0 : opacity,
                }}
              >
                <img
                  ref={(el) => {
                    if (el) itemEls.current.set(i, el);
                    else itemEls.current.delete(i);
                  }}
                  src={cut ?? sized(item.images[0], 700)}
                  alt=""
                  draggable={false}
                  className={`pointer-events-none h-full w-full select-none ${cut ? 'object-contain' : 'rounded-2xl object-cover'}`}
                  style={{ filter: `drop-shadow(0 ${(h * 0.13).toFixed(1)}px ${(h * 0.09).toFixed(1)}px rgba(0,0,0,0.17))` }}
                />
              </button>
            );
          })}
        </div>

        {/* Wheel */}
        {W > 0 && (
          <div className="absolute z-[40] flex flex-col items-center" style={{ left: g.wheelX, top: g.wheelY, transform: 'translate(-50%, -50%)' }}>
            <span className="mb-[7px] h-[5px] w-[5px] rounded-full bg-[#e5372c]" aria-hidden="true" />
            <div
              ref={wheelEl}
              role="slider"
              tabIndex={0}
              aria-label="Drag the wheel to browse"
              aria-valuemin={1}
              aria-valuemax={count}
              aria-valuenow={active + 1}
              aria-valuetext={`${active + 1} of ${count}: ${product.name}`}
              onKeyDown={onWheelKey}
              onPointerDown={(e) => startDrag(e, WHEEL_PX_PER_ITEM, true)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="relative touch-none rounded-full border-2 border-[#e3e3e3] bg-white p-[2px] outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/30"
              style={{ cursor: cursor === 'ring' ? RING_CURSOR : 'ew-resize' }}
            >
              <div
                className="relative h-[18px] overflow-hidden rounded-full"
                style={{
                  width: wheelInnerW,
                  backgroundImage:
                    'linear-gradient(90deg, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0.25) 12%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 70%, rgba(0,0,0,0.25) 88%, rgba(0,0,0,0.7) 100%), linear-gradient(180deg, #474747 0%, #8f8f8f 16%, #e9e9e9 38%, #fafafa 46%, #d9d9d9 62%, #8a8a8a 84%, #434343 100%)',
                }}
              >
                {ribs.map((r, k) => (
                  <span
                    key={k}
                    className="absolute inset-y-0 w-px"
                    style={{
                      left: r.x,
                      background: `rgba(0,0,0,${(0.24 + r.edge * 0.3).toFixed(2)})`,
                      boxShadow: `1px 0 0 rgba(255,255,255,${(0.28 * (1 - r.edge)).toFixed(2)})`,
                    }}
                  />
                ))}
                <span className="absolute inset-x-0 top-[44%] h-px bg-white/80" aria-hidden="true" />
              </div>
            </div>
            <div className="mt-[9px] flex items-center justify-between text-[10px] tracking-[0.3em] text-neutral-500" style={{ width: wheelInnerW + 8 }}>
              <span className="tabular-nums">01</span>
              <span className="uppercase">Drag the wheel</span>
              <span className="tabular-nums">{pad2(count)}</span>
            </div>
          </div>
        )}

        {/* Sizes for the object in front */}
        <div
          key={product.id}
          className="orbit-readout-in absolute z-[25] w-[360px] max-lg:inset-x-5 max-lg:w-auto"
          style={desktop ? { left: Math.min(W * 0.683, W - 380), top: 290 } : { top: 590 }}
        >
          {sizes.length > 0 ? (
            <div className="grid grid-cols-4 gap-x-2 gap-y-[9px]" role="radiogroup" aria-label={`${product.name} size`}>
              {sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={size === s}
                  onClick={() => setSelectedSize((prev) => ({ ...prev, [product.id]: prev[product.id] === s ? '' : s }))}
                  className={`h-[46px] rounded-[4px] border text-[15px] font-bold transition-colors ${
                    size === s ? 'border-neutral-950 bg-neutral-950 text-white' : 'border-[#dcdcdc] bg-white text-neutral-950 hover:border-neutral-950'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          ) : (
            <p className="flex h-[46px] w-[176px] items-center justify-center rounded-[4px] border border-[#dcdcdc] text-[13px] font-semibold text-neutral-700">One size</p>
          )}
        </div>
      </div>

      {modal &&
        createPortal(
          <OrbitModal
            items={items}
            index={modal.index}
            stage={modal.stage}
            reduced={reduced}
            selectedSize={selectedSize}
            onSize={(pid, s) => setSelectedSize((prev) => ({ ...prev, [pid]: s }))}
            onBrowse={snapTo}
            sourceBox={boxOf}
            onOpened={() => {
              setFlying(null);
              setModal((m) => (m ? { ...m, stage: 'open' } : m));
            }}
            onClosing={(index) => {
              setFlying(index);
              setModal((m) => (m ? { ...m, stage: 'closing' } : m));
            }}
            onClosed={() => {
              setFlying(null);
              setModal(null);
            }}
          />,
          document.body,
        )}
    </section>
  );
};

/**
 * Full-screen pop-up for one object: big image with its gallery, prev / next through the orbit, sizes and
 * add to bag. The object flies in from the orbit and back out to it.
 */
const OrbitModal: React.FC<{
  items: Product[];
  index: number;
  stage: ModalStage;
  reduced: boolean;
  selectedSize: Record<string, string>;
  onSize: (productId: string, size: string) => void;
  onBrowse: (index: number) => void;
  sourceBox: (index: number) => Box | null;
  onOpened: () => void;
  onClosing: (index: number) => void;
  onClosed: () => void;
}> = ({ items, index, stage, reduced, selectedSize, onSize, onBrowse, sourceBox, onOpened, onClosing, onClosed }) => {
  const count = items.length;
  const [shown, setShown] = useState(index);
  const [view, setView] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [visible, setVisible] = useState(reduced);
  const [imageReady, setImageReady] = useState(reduced);
  // Content blurs in and out only after the first browse; the opening has its own entrance.
  const [animated, setAnimated] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const busy = useRef(false);

  const product = items[shown];
  const cut = cutoutOf(product);
  // Pictures that fail to load drop out of the gallery.
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const markBroken = (src: string) => setBroken((prev) => (prev.has(src) ? prev : new Set(prev).add(src)));
  const gallery = useMemo(
    () => [...(cut ? [cut] : []), ...product.images.map((src) => sized(src, 900))].filter((src) => !broken.has(src)).slice(0, 5),
    [product, cut, broken],
  );
  const current = gallery[Math.min(view, gallery.length - 1)];
  const currentIsCut = Boolean(cut) && view === 0;
  const box = currentIsCut ? fitBox(aspectOf(product), 340, 232) : { w: 360, h: 270 };
  const sizes = product.sizes ?? [];
  const size = selectedSize[product.id] ?? '';
  const needsSize = sizes.length > 0 && !size;
  const { animateAddToCart } = useCartAnimation();
  const [addedId, setAddedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const added = addedId === product.id;

  // Like the product cards: the picture flies into the bag, then the button turns green with a check.
  const add = async () => {
    if (adding) return;
    setAdding(true);
    const ok = await animateAddToCart({ product, sourceElement: imgRef.current, selectedSize: size || undefined, imageUrl: current });
    setAdding(false);
    if (ok) {
      setAddedId(product.id);
      window.setTimeout(() => setAddedId((id) => (id === product.id ? null : id)), 1500);
    }
  };

  // Lock the page behind, remember focus, and fly the object in.
  useLayoutEffect(() => {
    restoreFocus.current = document.activeElement as HTMLElement | null;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });

    const from = sourceBox(index);
    const img = imgRef.current;
    requestAnimationFrame(() => setVisible(true));
    if (reduced || !from || !img || !cut) {
      setImageReady(true);
      onOpened();
    } else {
      const r = img.getBoundingClientRect();
      flyImage(cut, from, { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height, rot: 0 }, OPEN_MS, 'cubic-bezier(0.2, 0.8, 0.2, 1)').then(() => {
        setImageReady(true);
        onOpened();
      });
    }
    return () => {
      html.style.overflow = prevOverflow;
      restoreFocus.current?.focus?.({ preventScroll: true });
    };
    // Runs once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(() => {
    if (stage !== 'open' || busy.current) return;
    busy.current = true;
    const img = imgRef.current;
    const to = sourceBox(shown);
    onClosing(shown);
    setVisible(false);
    if (reduced || !img || !to || !cut || view !== 0) {
      window.setTimeout(onClosed, reduced ? 0 : CLOSE_MS);
      return;
    }
    const r = img.getBoundingClientRect();
    setImageReady(false);
    flyImage(cut, { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height, rot: 0 }, { ...to, rot: to.rot }, CLOSE_MS, 'cubic-bezier(0.4, 0, 0.2, 1)').then(onClosed);
  }, [stage, sourceBox, shown, onClosing, reduced, cut, view, onClosed]);

  const browse = useCallback(
    (dir: 1 | -1) => {
      if (busy.current || stage !== 'open') return;
      const next = wrapIndex(shown + dir, count);
      onBrowse(next);
      if (reduced) {
        setShown(next);
        setView(0);
        return;
      }
      setAnimated(true);
      busy.current = true;
      setAnimated(true);
      setPhase('out');
      window.setTimeout(() => {
        setShown(next);
        setView(0);
        setPhase('in');
        busy.current = false;
      }, BLUR_OUT_MS);
    },
    [shown, count, onBrowse, reduced, stage],
  );

  // Keys: Escape closes, arrows browse, Tab stays inside.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowRight') browse(1);
      else if (e.key === 'ArrowLeft') browse(-1);
      else if (e.key === 'Tab') {
        const root = rootRef.current;
        if (!root) return;
        const focusables = [...root.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, browse]);

  const fade = phase === 'out' ? 'orbit-blur-out' : 'orbit-blur-in';
  const opening = stage === 'opening';

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${product.name}: details`}
      className="fixed inset-0 z-[80] overflow-y-auto bg-white"
      style={{ opacity: visible ? 1 : 0, transition: `opacity ${stage === 'closing' ? CLOSE_MS : 400}ms ease` }}
    >
      <div className="fixed right-5 top-5 z-10 flex items-center gap-4 sm:right-[27px] sm:top-[18px]">
        <BagCount />
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          className="group flex items-center gap-3 text-[13px] text-neutral-950"
          aria-label="Close"
        >
          Close
          <X className="h-[22px] w-[22px] stroke-[1.5] transition-transform duration-300 group-hover:rotate-90" />
        </button>
      </div>

      <div className="mx-auto flex min-h-full max-w-[1400px] items-center px-5 pb-12 pt-20 sm:pl-[55px] sm:pr-[84px] lg:py-12">
        <div className="grid w-full gap-10 lg:grid-cols-[minmax(0,1fr)_480px] lg:gap-[55px] lg:pt-6">
          {/* Picture, gallery, prev / next */}
          <div className="flex min-w-0 flex-col">
            <div className="relative grid h-[280px] place-items-center sm:h-[300px]">
              <div key={`${shown}:${view}`} className={`relative grid place-items-center ${animated && stage === 'open' ? fade : ''}`}>
                <img
                  ref={imgRef}
                  src={current}
                  alt={product.name}
                  draggable={false}
                  onError={() => {
                    if (!currentIsCut) {
                      markBroken(current);
                      setView(0);
                    }
                  }}
                  className={`relative z-[1] select-none ${currentIsCut ? 'object-contain' : 'rounded-xl object-cover'}`}
                  style={{ width: box.w, height: box.h, visibility: imageReady ? 'visible' : 'hidden' }}
                />
                {currentIsCut && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[50%]"
                    style={{
                      top: box.h - 10,
                      width: box.w * 1.2,
                      height: 30,
                      background: 'radial-gradient(closest-side, rgba(0,0,0,0.26), rgba(0,0,0,0.08) 55%, rgba(0,0,0,0))',
                      opacity: imageReady ? 1 : 0,
                      transition: 'opacity 240ms ease',
                    }}
                  />
                )}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-6 lg:mt-[29px]">
              <div className="flex gap-2" role="tablist" aria-label="Pictures">
                {gallery.map((src, k) => (
                  <button
                    key={src}
                    type="button"
                    role="tab"
                    aria-selected={k === view}
                    aria-label={`Picture ${k + 1}`}
                    onClick={() => {
                      if (k === view) return;
                      setAnimated(true);
                      setPhase('in');
                      setView(k);
                    }}
                    className={`h-[52px] w-16 overflow-hidden rounded-lg border bg-[#f6f6f6] transition-colors ${k === view ? 'border-neutral-950' : 'border-[#dedede] hover:border-neutral-400'}`}
                  >
                    <img src={src} alt="" onError={() => markBroken(src)} className={`h-full w-full ${k === 0 && cut ? 'object-contain p-1.5' : 'object-cover'}`} />
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-[22px]">
                <button
                  type="button"
                  onClick={() => browse(-1)}
                  className="grid h-[46px] w-[46px] place-items-center rounded-full border border-[#d4d4d4] text-neutral-950 transition-colors duration-200 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white"
                  aria-label="Previous"
                >
                  <ArrowLeft className="h-4 w-5 stroke-[1.5]" />
                </button>
                <span className="text-[12px] tabular-nums tracking-[0.2em] text-neutral-600">
                  {pad2(shown + 1)} / {pad2(count)}
                </span>
                <button
                  type="button"
                  onClick={() => browse(1)}
                  className="grid h-[46px] w-[46px] place-items-center rounded-full border border-[#d4d4d4] text-neutral-950 transition-colors duration-200 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white"
                  aria-label="Next"
                >
                  <ArrowRight className="h-4 w-5 stroke-[1.5]" />
                </button>
              </div>
            </div>
          </div>

          {/* Name, price, sizes, add */}
          <div key={shown} className={animated ? (stage === 'open' ? fade : '') : opening || stage === 'open' ? 'orbit-modal-copy-in' : ''}>
            <h2
              className="font-display font-bold uppercase leading-[0.94] text-neutral-950 [font-stretch:75%]"
              style={{ fontSize: nameSize(product.name, 56) }}
            >
              {product.name}
            </h2>
            <p className="mt-[18px] text-[20px] font-bold text-neutral-950">{formatBDT(priceOf(product))}</p>
            <p className="mt-[22px] text-[11px] uppercase tracking-[0.18em] text-neutral-600">{product.category === 'Shoes' ? 'Shoe size' : 'Size'}</p>
            {sizes.length > 0 ? (
              <div className="mt-[10px] grid grid-cols-4 gap-2" role="radiogroup" aria-label="Size">
                {sizes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={size === s}
                    onClick={() => onSize(product.id, size === s ? '' : s)}
                    className={`h-[46px] rounded-[3px] border text-[14px] font-bold transition-colors ${
                      size === s ? 'border-neutral-950 bg-neutral-950 text-white' : 'border-[#d9d9d9] bg-[#f5f5f5] text-neutral-950 hover:border-neutral-950'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-[10px] flex h-[46px] w-[114px] items-center justify-center rounded-[3px] border border-neutral-950 bg-neutral-950 text-[13px] font-bold text-white">One size</p>
            )}
            <button
              type="button"
              disabled={needsSize || product.stock <= 0 || adding}
              onClick={add}
              className={`mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-white transition-colors duration-300 disabled:cursor-not-allowed ${
                added ? 'bg-emerald-600' : 'bg-neutral-950 hover:bg-neutral-800 disabled:bg-[#9b9b9b]'
              }`}
            >
              {product.stock <= 0 ? (
                'Sold out'
              ) : needsSize ? (
                'Select a size'
              ) : added ? (
                <>
                  <Check className="h-[18px] w-[18px]" aria-hidden="true" /> Added to bag
                </>
              ) : (
                'Add to bag'
              )}
            </button>
            <Link
              to={`/product/${product.slug}`}
              className="group mt-[46px] inline-flex items-center gap-2.5 border-b-[1.5px] border-neutral-950 pb-[5px] text-[13px] font-semibold text-neutral-950"
            >
              View full details
              <ArrowRight className="h-4 w-5 stroke-[1.5] transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
