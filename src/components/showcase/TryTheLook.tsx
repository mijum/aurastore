import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Pause, Play, Plus, X } from 'lucide-react';
import { Product } from '../../types';
import { useStore } from '../../context/StoreContext';
import { useCartAnimation } from '../../context/CartAnimationContext';
import { formatBDT } from '../../utils/formatters';
import type { SectionSettings, StorefrontLook } from '../../../shared/storefront';
import {
  clamp,
  cutoutOf,
  pad2,
  prefersReducedMotion,
  priceOf,
  sized,
  useElementWidth,
} from './showcaseUtils';

type Piece = Product & { pin: { x: number; y: number } };
type ResolvedLook = Omit<StorefrontLook, 'pins'> & { products: Piece[] };

/*
 * Timings and layout measured frame by frame from the reference recording (1364 px wide, 30 fps).
 */
/** Slide between looks: exponential settle, at rest ~0.45 s after a click. */
const SLIDE_TAU = 0.12;
/** Opening a look: the neighbours fade and the model grows (1.38x by default, zoomScale) in ~0.3 s. */
const ZOOM_TAU = 0.085;
/**
 * The numbered dots come in once the zoom has landed (pinDelayMs, 560 ms by default), one after another;
 * on the way out they go first. A timeline segment fills in autoplayMs (5 s), then the next look slides in.
 */
const PIN_STAGGER_MS = 100;
const PIN_EXIT_MS = 160;
/** Pixels a press must travel before it is a drag rather than a click. */
const DRAG_THRESHOLD = 5;

/**
 * Where a look stands at distance d from the centre: x offset in stage widths, scale, blur (px) and
 * opacity. Past two places the row turns away: the look opposite the centre is a faint ghost behind the
 * first neighbours, on both sides.
 */
const RING = [
  { x: 0, s: 1, blur: 0, o: 1 },
  { x: 0.292, s: 0.89, blur: 2.4, o: 1 },
  { x: 0.452, s: 0.79, blur: 4.6, o: 0.92 },
  { x: 0.35, s: 0.64, blur: 7, o: 0.22 },
  { x: 0.3, s: 0.58, blur: 8, o: 0 },
];

function ringAt(ad: number) {
  const i = Math.min(Math.floor(ad), RING.length - 2);
  const t = clamp(ad - i, 0, 1);
  const a = RING[i];
  const b = RING[i + 1];
  return { x: a.x + (b.x - a.x) * t, s: a.s + (b.s - a.s) * t, blur: a.blur + (b.blur - a.blur) * t, o: a.o + (b.o - a.o) * t };
}

const wrapIndex = (n: number, count: number) => (count ? ((n % count) + count) % count : 0);
const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

type CursorMode = 'hidden' | 'drag' | 'view';

/** Window height, whether the desktop layout applies, and the sticky header's height. */
function useViewport() {
  const read = () => ({
    h: typeof window === 'undefined' ? 800 : window.innerHeight,
    desktop: typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
    header: typeof document === 'undefined' ? 0 : (document.querySelector('header')?.getBoundingClientRect().height ?? 0),
  });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const onResize = () => setVp(read());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return vp;
}

/**
 * "Try the Look": models standing in a row on a pale floor, the centre one sharp and the others smaller,
 * softer and fainter. Drag, use the arrows or the timeline, or let it play. Click the centre model to step
 * into the look: the others fade, the model grows and numbered dots mark each piece; a dot opens that
 * product. The sidebar lists the pieces and adds them alone or as a bundle.
 */
export const TryTheLook: React.FC<{ id?: string; looks: StorefrontLook[]; settings: SectionSettings }> = ({ id, looks: saved, settings }) => {
  const { products, addToast, setIsCartDrawerOpen, setLookBundle } = useStore();
  const { animateAddToCart } = useCartAnimation();
  /** Pieces just added (they show a green check for a moment), and whether the whole look is on its way to the bag. */
  const [addedPieces, setAddedPieces] = useState<Set<string>>(() => new Set());
  const [lookAdding, setLookAdding] = useState(false);
  const [lookAdded, setLookAdded] = useState(false);
  const AUTOPLAY_MS = Number(settings.autoplayMs);
  const ZOOM_SCALE = Number(settings.zoomScale);
  const PIN_DELAY_MS = Number(settings.pinDelayMs);

  // Pins point at products by id; pieces no longer on sale drop out, as before. Sold-out pieces stay, marked.
  const looks: ResolvedLook[] = useMemo(
    () =>
      saved.map(({ pins, ...look }) => ({
        ...look,
        products: pins.flatMap((pin) => {
          const product = products.find((p) => p.id === pin.productId);
          return product ? [{ ...product, pin: { x: pin.xPct, y: pin.yPct } }] : [];
        }),
      })).filter((item) => item.products.length > 0),
    [saved, products],
  );
  const count = looks.length;

  const reduced = useMemo(prefersReducedMotion, []);
  const finePointer = useMemo(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: fine)').matches), []);
  const vp = useViewport();

  // `target` counts steps without wrapping, so a move always takes the short way round the ring.
  const [target, setTarget] = useState(0);
  const [detail, setDetail] = useState(false);
  const [pinsOut, setPinsOut] = useState(false);
  const [highlight, setHighlight] = useState<{ n: number; from: 'pin' | 'card' } | null>(null);
  const [playing, setPlaying] = useState(!reduced);
  const [inView, setInView] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [cursorMode, setCursorMode] = useState<CursorMode>('hidden');
  const [frame, setFrame] = useState({ pos: 0, zoom: 0 });

  const sectionRef = useRef<HTMLElement | null>(null);
  const stageEl = useRef<HTMLDivElement | null>(null);
  const [stageRef, stageW] = useElementWidth<HTMLDivElement>();
  const [columnRef, columnW] = useElementWidth<HTMLDivElement>();
  const centreEl = useRef<HTMLDivElement | null>(null);
  const cursorEl = useRef<HTMLDivElement | null>(null);
  const listEl = useRef<HTMLUListElement | null>(null);
  const cardEls = useRef<(HTMLLIElement | null)[]>([]);
  const closeTimer = useRef<number | undefined>(undefined);

  const sim = useRef({ pos: 0, zoom: 0, last: 0, cx: 0, cy: 0, tx: 0, ty: 0 });
  const targetRef = useRef(0);
  const detailRef = useRef(false);
  const drag = useRef<{ id: number; startX: number; startPos: number; lastX: number; lastT: number; v: number; active: boolean } | null>(null);
  // The click that ends a drag must not also open or pick a look.
  const swallowClick = useRef(false);
  targetRef.current = target;
  detailRef.current = detail;

  const setStage = useCallback(
    (node: HTMLDivElement | null) => {
      stageEl.current = node;
      stageRef(node);
    },
    [stageRef],
  );

  // Only animate and autoplay while the section is on screen.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // One loop drives the slide, the zoom and the cursor; it only re-renders when something moved.
  useEffect(() => {
    if (!inView) return;
    let raf = 0;
    const loop = (t: number) => {
      const s = sim.current;
      const dt = s.last ? Math.min(0.05, (t - s.last) / 1000) : 1 / 60;
      s.last = t;
      let moved = false;
      if (!drag.current?.active) {
        const goal = targetRef.current;
        if (s.pos !== goal) {
          s.pos = reduced ? goal : s.pos + (goal - s.pos) * (1 - Math.exp(-dt / SLIDE_TAU));
          if (Math.abs(goal - s.pos) < 0.0005) s.pos = goal;
          moved = true;
        }
      }
      const zoomGoal = detailRef.current ? 1 : 0;
      if (s.zoom !== zoomGoal) {
        s.zoom = reduced ? zoomGoal : s.zoom + (zoomGoal - s.zoom) * (1 - Math.exp(-dt / ZOOM_TAU));
        if (Math.abs(zoomGoal - s.zoom) < 0.002) s.zoom = zoomGoal;
        moved = true;
      }
      if (cursorEl.current) {
        const k = 1 - Math.exp(-dt / 0.045);
        s.cx += (s.tx - s.cx) * k;
        s.cy += (s.ty - s.cy) * k;
        cursorEl.current.style.transform = `translate3d(${s.cx.toFixed(1)}px, ${s.cy.toFixed(1)}px, 0)`;
      }
      if (moved) setFrame({ pos: s.pos, zoom: s.zoom });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sim.current.last = 0;
    };
  }, [inView, reduced]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const active = wrapIndex(Math.round(frame.pos), count);

  const closeDetail = useCallback(() => {
    if (!detailRef.current) return;
    setHighlight(null);
    setPinsOut(true);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(
      () => {
        setDetail(false);
        setPinsOut(false);
      },
      reduced ? 0 : PIN_EXIT_MS,
    );
  }, [reduced]);

  // Escape leaves the open look.
  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail, closeDetail]);

  // A dot brings its piece to the top of the list.
  useEffect(() => {
    if (!highlight || highlight.from !== 'pin') return;
    const list = listEl.current;
    const card = cardEls.current[highlight.n];
    if (list && card) list.scrollTo({ top: card.offsetTop - 12, behavior: reduced ? 'auto' : 'smooth' });
  }, [highlight, reduced]);

  if (count === 0) return null;

  const look = looks[active];
  const total = look.products.reduce((sum, p) => sum + priceOf(p), 0);
  const bundle = look.discountType === 'PERCENT' ? Math.round(total * (1 - look.discountValue / 100)) : Math.max(0, total - look.discountValue);
  const soldOut = look.products.some((p) => p.stock <= 0);

  // Geometry. On a desktop the section is one screen tall (below the sticky header) and is laid out from
  // its height as in the reference: feet 118 px above the bottom, head ~148 px below the top, timeline
  // 63 px above the bottom. An open look grows 1.38x and lands with its feet 59 px above the bottom.
  const desktop = vp.desktop;
  const H = Math.round(desktop ? clamp(vp.h - vp.header, 560, 760) : clamp(vp.h * 0.78, 520, 620));
  const figH = Math.round(clamp(H - 266, 240, Math.max(240, stageW * (desktop ? 0.46 : 0.9))));
  const feetY = H - 118;
  const reflectionH = Math.round(figH * 0.115);
  const spread = desktop ? 1 : 1.5;
  const slotPx = RING[1].x * spread * stageW;
  // The open look scales about a point chosen so its feet land 59 px above the bottom: below the feet by
  // (1 - origin) of the figure's height, times the growth.
  const zoomAnchor = (ZOOM_SCALE * feetY - (H - 59)) / (ZOOM_SCALE - 1);
  const belowAnchor = clamp(feetY - zoomAnchor, figH * 0.25, figH * 0.7);
  // Timeline segments: 44 px and 190 px for the playing one in the reference; narrower on small screens.
  const segW = columnW > 0 && columnW < 520 ? 17 : columnW > 0 && columnW < 700 ? 24 : 44;
  const segActiveW = columnW > 0 && columnW < 520 ? 100 : columnW > 0 && columnW < 700 ? 124 : 190;

  const go = (to: number) => {
    let delta = wrapIndex(to, count) - wrapIndex(targetRef.current, count);
    if (delta > count / 2) delta -= count;
    if (delta < -count / 2) delta += count;
    setTarget(targetRef.current + delta);
    setHighlight(null);
  };
  const step = (dir: 1 | -1) => {
    setTarget((t) => t + dir);
    setHighlight(null);
  };
  const openDetail = () => {
    if (detailRef.current) return;
    const settled = Math.round(sim.current.pos);
    targetRef.current = settled;
    setTarget(settled);
    setDetail(true);
    setPinsOut(false);
    setPlaying(false);
    setHighlight(null);
    setCursorMode('hidden');
  };

  // Every look at its signed distance from the centre; the one opposite is drawn on both sides.
  const entries: { i: number; d: number; key: string }[] = [];
  looks.forEach((item, i) => {
    let d = wrapIndex(i - frame.pos, count);
    if (d >= count / 2) d -= count;
    entries.push({ i, d, key: `${item.id}:a` });
    if (d + count < RING.length - 1) entries.push({ i, d: d + count, key: `${item.id}:b` });
    if (d - count > -(RING.length - 1)) entries.push({ i, d: d - count, key: `${item.id}:c` });
  });

  const overCentre = (x: number, y: number) => {
    const r = centreEl.current?.getBoundingClientRect();
    return Boolean(r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  };
  const lookAt = (x: number, y: number): number | null => {
    const stage = stageEl.current?.getBoundingClientRect();
    if (!stage) return null;
    let best: { i: number; dist: number } | null = null;
    for (const { i, d } of entries) {
      const ad = Math.abs(d);
      if (ad < 0.5 || ad > 2.5) continue;
      const g = ringAt(ad);
      const cx = stage.left + stage.width / 2 + Math.sign(d) * g.x * spread * stageW;
      const w = figH * g.s * looks[i].imageAspect;
      const top = stage.top + feetY - figH * g.s;
      if (x >= cx - w / 2 && x <= cx + w / 2 && y >= top && y <= stage.top + feetY) {
        const dist = Math.abs(x - cx);
        if (!best || dist < best.dist) best = { i, dist };
      }
    }
    return best ? best.i : null;
  };

  const placeCursor = (e: React.PointerEvent) => {
    const stage = stageEl.current?.getBoundingClientRect();
    if (!stage || !finePointer) return;
    const s = sim.current;
    s.tx = e.clientX - stage.left;
    s.ty = e.clientY - stage.top;
    if (cursorMode === 'hidden') {
      s.cx = s.tx;
      s.cy = s.ty;
    }
    const mode: CursorMode = detail ? 'hidden' : overCentre(e.clientX, e.clientY) && !drag.current?.active ? 'view' : 'drag';
    if (mode !== cursorMode) setCursorMode(mode);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (detail || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, startX: e.clientX, startPos: sim.current.pos, lastX: e.clientX, lastT: performance.now(), v: 0, active: false };
    setPressed(true);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    placeCursor(e);
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    if (!d.active && Math.abs(dx) > DRAG_THRESHOLD) {
      d.active = true;
      setDragging(true);
      setHighlight(null);
    }
    if (!d.active || slotPx <= 0) return;
    const now = performance.now();
    const instant = -(e.clientX - d.lastX) / slotPx / Math.max(0.001, (now - d.lastT) / 1000);
    d.v = d.v * 0.7 + instant * 0.3;
    d.lastX = e.clientX;
    d.lastT = now;
    sim.current.pos = d.startPos - dx / slotPx;
    setFrame({ pos: sim.current.pos, zoom: sim.current.zoom });
  };
  const endPress = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    setPressed(false);
    if (!d || d.id !== e.pointerId || !d.active) return;
    setDragging(false);
    swallowClick.current = true;
    // A flick carries on for up to a look and a half, then settles on the nearest one; a pointer that
    // stopped before letting go just settles.
    const v = performance.now() - d.lastT > 90 ? 0 : d.v;
    const to = Math.round(sim.current.pos + clamp(v * 0.16, -1.5, 1.5));
    targetRef.current = to;
    setTarget(to);
  };
  const onStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (detail) {
      closeDetail();
      return;
    }
    if (overCentre(e.clientX, e.clientY)) openDetail();
    else {
      const picked = lookAt(e.clientX, e.clientY);
      if (picked !== null) go(picked);
    }
  };

  const onStageKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowRight' && !detail) {
      e.preventDefault();
      step(1);
    } else if (e.key === 'ArrowLeft' && !detail) {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (detail) closeDetail();
      else openDetail();
    }
  };

  /** Like the product cards: the piece flies from its picture in the list into the bag, then shows a green check. */
  const flyPiece = (product: Product, n: number) =>
    animateAddToCart({
      product,
      sourceElement: cardEls.current[n]?.querySelector('img') ?? null,
      imageUrl: cutoutOf(product) ?? product.images[0],
    });

  const flashAdded = (key: string) => {
    setAddedPieces((s) => new Set(s).add(key));
    window.setTimeout(() => setAddedPieces((s) => {
      const next = new Set(s);
      next.delete(key);
      return next;
    }), 1500);
  };

  const addPiece = async (product: Product, n: number) => {
    if (await flyPiece(product, n)) flashAdded(`${look.id}-${n}`);
  };

  const addLook = async () => {
    if (lookAdding) return;
    setLookAdding(true);
    // The pieces leave one after another, a beat apart, and the bag opens once they have all landed.
    const results = await Promise.all(
      look.products.map((product, n) => new Promise<boolean>((resolve) => {
        window.setTimeout(() => flyPiece(product, n).then(resolve), n * 140);
      })),
    );
    setLookAdding(false);
    const added = results.filter(Boolean).length;
    if (added === 0) return;
    setLookAdded(true);
    window.setTimeout(() => setLookAdded(false), 1500);
    // The bag shows the bundle price; checkout sends the look and the server prices it from the live rules.
    setLookBundle({
      lookId: look.id,
      title: look.title,
      productIds: look.products.map((p) => p.id),
      discountType: look.discountType,
      discountValue: look.discountValue,
    });
    if (added < look.products.length) addToast('Some pieces could not be added, so the bundle price does not apply.', 'info', 5000);
    setIsCartDrawerOpen(true);
  };

  const zoom = frame.zoom;
  const showPins = detail && zoom > 0.6;
  const progressRunning = playing && !detail && !dragging && inView && !reduced;
  const hl = highlight?.n ?? null;
  const countWord = COUNT_WORDS[count] ?? String(count);

  return (
    <section id={id} ref={sectionRef} className="isolate scroll-mt-[72px] overflow-hidden bg-[#f0f0f0]" aria-roledescription="carousel" aria-label="Try the look">
      <div className="mx-auto grid max-w-[1400px] px-5 sm:px-10 lg:grid-cols-[minmax(0,1fr)_316px] lg:gap-12" style={{ height: desktop ? H : undefined }}>
        {/* Stage column */}
        <div ref={columnRef} className="relative min-w-0" style={{ height: H }}>
          <div
            ref={setStage}
            role="group"
            tabIndex={0}
            aria-label={
              detail
                ? `${look.title}: ${look.products.length} pieces. Press Escape to go back.`
                : `Look ${active + 1} of ${count}: ${look.title}. Use the arrow keys to browse, Enter to open the look.`
            }
            className="absolute inset-y-0 -left-5 -right-5 isolate touch-pan-y select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-900/25 sm:-left-10 sm:-right-10 lg:-right-[15px]"
            style={{ cursor: detail ? 'zoom-out' : finePointer ? 'none' : 'grab' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPress}
            onPointerCancel={endPress}
            onPointerLeave={() => setCursorMode('hidden')}
            onClick={onStageClick}
            onKeyDown={onStageKey}
          >
            {stageW > 0 &&
              entries.map(({ i, d, key }) => {
                const item = looks[i];
                const ad = Math.abs(d);
                const g = ringAt(ad);
                const centre = key.endsWith(':a') && i === active && ad < 0.5;
                // Opening a look: the centre grows, everything else fades out.
                const scale = centre ? g.s + (ZOOM_SCALE - g.s) * zoom * clamp(1 - ad * 2, 0, 1) : g.s;
                const opacity = centre ? g.o : g.o * (1 - zoom);
                if (opacity < 0.01) return null;
                const w = figH * item.imageAspect;
                const x = stageW / 2 + Math.sign(d) * g.x * spread * stageW - w / 2;
                const blur = centre ? g.blur * (1 - zoom) : g.blur;
                // Scaled from the feet so it stays on the floor; growth past 1x is lowered as if it were
                // scaled about the zoom anchor instead.
                const drop = scale > 1 ? belowAnchor * (scale - 1) : 0;
                return (
                  <div
                    key={key}
                    ref={centre ? centreEl : undefined}
                    className="absolute left-0 top-0"
                    style={{
                      width: w,
                      height: figH,
                      transform: `translate3d(${x.toFixed(2)}px, ${(feetY - figH + drop).toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
                      transformOrigin: '50% 100%',
                      opacity,
                      filter: blur > 0.15 ? `blur(${blur.toFixed(2)}px)` : undefined,
                      zIndex: 100 - Math.round(ad * 10),
                    }}
                  >
                    <img
                      src={item.imageUrl}
                      alt={centre ? `${item.title}: ${item.products.map((p) => p.name).join(', ')}` : ''}
                      draggable={false}
                      className="pointer-events-none absolute inset-0 h-full w-full select-none"
                    />
                    {/* Floor reflection */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-0 top-full w-full overflow-hidden"
                      style={{
                        height: reflectionH,
                        WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.32), rgba(0,0,0,0) 92%)',
                        maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.32), rgba(0,0,0,0) 92%)',
                      }}
                    >
                      <img src={item.imageUrl} alt="" draggable={false} className="block w-full select-none" style={{ height: figH, transform: 'scaleY(-1)' }} />
                    </div>

                    {centre &&
                      showPins &&
                      item.products.map((p, n) => {
                        const on = hl === n;
                        return (
                          <Link
                            key={`${p.id}-${n}`}
                            data-studio-product={p.id}
                            to={`/product/${p.slug}`}
                            className={`absolute z-10 rounded-full outline-none transition-opacity duration-150 focus-visible:ring-2 focus-visible:ring-neutral-950 ${
                              pinsOut ? 'pointer-events-none opacity-0' : 'opacity-100'
                            }`}
                            style={{ left: `${p.pin.x}%`, top: `${p.pin.y}%`, transform: `translate(-50%, -50%) scale(${(1 / scale).toFixed(4)})` }}
                            onClick={(e) => {
                              e.stopPropagation();
                              // Studio setting: a dot can just point at the piece instead of opening it.
                              if (settings.clickBehavior === 'none') e.preventDefault();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseEnter={() => setHighlight({ n, from: 'pin' })}
                            onMouseLeave={() => setHighlight(null)}
                            onFocus={() => setHighlight({ n, from: 'pin' })}
                            onBlur={() => setHighlight(null)}
                            aria-label={`${n + 1}: ${p.name}, ${formatBDT(priceOf(p))}. Open the product.`}
                          >
                            <span className="look-pin-pop relative block" style={{ animationDelay: reduced ? '0ms' : `${PIN_DELAY_MS + n * PIN_STAGGER_MS}ms` }}>
                              <span className="look-pin-ring" aria-hidden="true" />
                              <span
                                className={`relative grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold shadow-[0_2px_8px_rgba(0,0,0,0.18)] transition-colors duration-200 ${
                                  on ? 'bg-neutral-950 text-white' : 'bg-white text-neutral-950'
                                }`}
                              >
                                {n + 1}
                              </span>
                              <span
                                className={`pointer-events-none absolute left-full top-1/2 ml-3 -translate-y-1/2 whitespace-nowrap rounded-full bg-white px-3 py-[5px] text-[12px] font-medium text-neutral-950 shadow-[0_6px_18px_-8px_rgba(0,0,0,0.35)] transition-[opacity,transform] duration-200 ${
                                  on ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0'
                                }`}
                              >
                                {p.name}
                              </span>
                            </span>
                          </Link>
                        );
                      })}
                  </div>
                );
              })}

            <p
              className={`pointer-events-none absolute inset-x-0 text-center text-[11px] uppercase tracking-[0.2em] text-neutral-600 transition-opacity duration-300 ${
                showPins && !pinsOut ? 'opacity-100 delay-500' : 'opacity-0'
              }`}
              style={{ top: H - 30 }}
              aria-hidden="true"
            >
              Tap a dot to shop the piece
            </p>

            {finePointer && (
              <div
                ref={cursorEl}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 z-[200]"
                style={{ opacity: cursorMode === 'hidden' || detail ? 0 : 1, transition: 'opacity 160ms ease-out' }}
              >
                <div className={`look-cursor ${pressed ? 'is-pressed' : ''} ${cursorMode === 'view' && !pressed ? 'is-view' : ''}`}>
                  <span className="look-cursor-label">{cursorMode === 'view' ? 'View' : 'Drag'}</span>
                </div>
              </div>
            )}
          </div>

          {/* Title, or the open look's name and a close button. Clicks fall through to the stage. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 lg:left-4">
            <div className={`absolute left-0 top-[44px] transition-[opacity,transform] duration-300 ease-out ${detail ? '-translate-y-1 opacity-0' : 'opacity-100'}`} aria-hidden={detail}>
              <h2 className="font-display text-[40px] font-normal leading-none tracking-[-0.02em] text-neutral-950 sm:text-[44px]">Try the Look.</h2>
              <p className="mt-[14px] text-[13px] text-neutral-600">{countWord} looks, styled head to toe. Open one to shop each piece.</p>
            </div>
            <p
              className={`absolute left-0 top-[48px] text-[17px] text-neutral-950 transition-[opacity,transform] duration-300 ease-out ${detail ? 'opacity-100 delay-150' : 'translate-y-1 opacity-0'}`}
              aria-live="polite"
            >
              {detail ? look.title : ''}
            </p>
            <button
              type="button"
              onClick={closeDetail}
              tabIndex={detail ? 0 : -1}
              aria-hidden={!detail}
              className={`absolute right-0 top-[32px] grid h-12 w-12 place-items-center rounded-full border border-neutral-300 text-neutral-900 transition-[opacity,background-color,color,border-color] duration-300 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white lg:right-4 ${
                detail ? 'pointer-events-auto opacity-100 delay-150' : 'opacity-0'
              }`}
              aria-label="Close this look"
            >
              <X className="h-[18px] w-[18px] stroke-[1.25]" />
            </button>
          </div>

          {/* Arrows, timeline, play / pause. Only the buttons take the pointer. */}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-[37px] z-10 flex h-[30px] items-start transition-opacity duration-300 sm:left-3 lg:right-[38px] ${detail ? 'opacity-0' : 'opacity-100'}`}
            aria-hidden={detail}
          >
            <button
              type="button"
              onClick={() => step(-1)}
              tabIndex={detail ? -1 : 0}
              className={`-mt-[3px] grid h-7 w-7 shrink-0 place-items-center text-neutral-950 transition-transform hover:-translate-x-0.5 ${detail ? '' : 'pointer-events-auto'}`}
              aria-label="Previous look"
            >
              <ArrowLeft className="h-5 w-7 stroke-[1.25]" />
            </button>
            <div className="ml-4 flex min-w-0 gap-1.5 overflow-hidden sm:ml-[28px]">
              {looks.map((item, i) => {
                const current = i === active;
                return (
                  <button
                    key={item.id}
                    type="button"
                    tabIndex={detail ? -1 : 0}
                    onClick={() => go(i)}
                    className={`group shrink-0 pb-1 text-left transition-[width] duration-500 ease-out ${detail ? '' : 'pointer-events-auto'}`}
                    style={{ width: current ? segActiveW : segW }}
                    aria-label={`Look ${i + 1}: ${item.title}`}
                    aria-current={current}
                  >
                    <span className={`relative block h-[2px] w-full overflow-hidden transition-colors ${i < active ? 'bg-neutral-400' : 'bg-neutral-300'} group-hover:bg-neutral-500`}>
                      {current && (
                        <span
                          key={`${active}:${target}`}
                          className="absolute inset-y-0 left-0 bg-neutral-950"
                          style={{
                            animation: `look-progress ${AUTOPLAY_MS}ms linear forwards`,
                            animationPlayState: progressRunning ? 'running' : 'paused',
                          }}
                          onAnimationEnd={() => {
                            if (progressRunning) step(1);
                          }}
                        />
                      )}
                    </span>
                    <span className={`mt-3 flex gap-[9px] whitespace-nowrap text-[10px] leading-none tracking-[0.12em] ${current ? 'text-neutral-950' : 'text-neutral-500'}`}>
                      <span>{pad2(i + 1)}</span>
                      {current && (
                        <span key={item.id} className="look-label-in truncate">
                          {item.title}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-3 sm:gap-[30px]">
              <button
                type="button"
                tabIndex={detail ? -1 : 0}
                onClick={() => setPlaying((v) => !v)}
                className={`-mt-[3px] grid h-7 w-7 place-items-center text-neutral-950 ${detail ? '' : 'pointer-events-auto'}`}
                aria-label={playing ? 'Pause the looks' : 'Play the looks'}
                aria-pressed={!playing}
              >
                {playing ? <Pause className="h-[11px] w-[11px] fill-current stroke-0" /> : <Play className="h-[11px] w-[11px] fill-current stroke-0" />}
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                tabIndex={detail ? -1 : 0}
                className={`-mt-[3px] grid h-7 w-7 place-items-center text-neutral-950 transition-transform hover:translate-x-0.5 ${detail ? '' : 'pointer-events-auto'}`}
                aria-label="Next look"
              >
                <ArrowRight className="h-5 w-7 stroke-[1.25]" />
              </button>
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <aside className="flex min-h-0 flex-col pb-10 lg:h-full lg:pb-[30px] lg:pt-[42px]" aria-label="Pieces in this look">
          <div className="flex items-baseline justify-between">
            <h3 className="text-[17px] text-neutral-950">In this look</h3>
            <span className="text-[10px] uppercase tracking-[0.22em] text-neutral-500">
              {look.products.length} {look.products.length === 1 ? 'piece' : 'pieces'}
            </span>
          </div>

          <ul
            ref={listEl}
            key={look.id}
            className="look-list look-label-in relative mt-[14px] min-h-0 space-y-[13px] pt-3 lg:-mr-8 lg:flex-1 lg:overflow-y-auto lg:pr-[25px]"
          >
            {look.products.map((p, n) => {
              const on = hl === n;
              const cut = cutoutOf(p);
              return (
                <li
                  key={`${look.id}-${p.id}-${n}`}
                  data-studio-product={p.id}
                  ref={(el) => {
                    cardEls.current[n] = el;
                  }}
                  onMouseEnter={() => setHighlight({ n, from: 'card' })}
                  onMouseLeave={() => setHighlight(null)}
                  className={`relative flex items-stretch rounded-lg bg-white p-3 transition-[box-shadow,transform] duration-300 ${
                    on ? '-translate-y-0.5 shadow-[0_16px_30px_-18px_rgba(0,0,0,0.45)]' : 'shadow-none'
                  }`}
                >
                  <Link
                    to={`/product/${p.slug}`}
                    className={`relative h-[115px] w-[92px] shrink-0 overflow-hidden ${cut ? 'bg-white' : 'bg-[#f2f2f2]'}`}
                    aria-label={`${p.name}: open the product`}
                  >
                    <img src={cut ?? sized(p.images[0], 240)} alt="" loading="lazy" className={`h-full w-full ${cut ? 'object-contain p-1.5' : 'object-cover'}`} />
                    {p.stock <= 0 ? (
                      <span className="absolute left-2 top-1.5 bg-neutral-500 px-[7px] py-[4px] text-[8px] font-bold uppercase leading-none tracking-[0.16em] text-white">Sold out</span>
                    ) : (
                      p.newArrival && (
                        <span className="absolute left-2 top-1.5 bg-neutral-950 px-[7px] py-[4px] text-[8px] font-bold uppercase leading-none tracking-[0.16em] text-white">New</span>
                      )
                    )}
                    <span
                      className={`absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold transition-colors duration-200 ${
                        on ? 'bg-neutral-950 text-white' : 'bg-white text-neutral-950 shadow-[0_1px_3px_rgba(0,0,0,0.18)]'
                      }`}
                    >
                      {n + 1}
                    </span>
                  </Link>
                  <div className="flex min-w-0 flex-1 flex-col justify-center pl-[18px] pr-8">
                    <p className="truncate text-[11px] uppercase tracking-[0.14em] text-neutral-500">{p.brand || p.category}</p>
                    <Link to={`/product/${p.slug}`} className="mt-[5px] text-[14px] leading-[1.25] text-neutral-950 hover:underline">
                      {p.name}
                    </Link>
                    <p className="mt-[6px] text-[12px] font-medium text-neutral-950">{formatBDT(priceOf(p))}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addPiece(p, n)}
                    disabled={p.stock <= 0}
                    className={`absolute bottom-[15px] right-[14px] grid h-8 w-8 place-items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:text-neutral-300 disabled:hover:bg-transparent ${
                      addedPieces.has(`${look.id}-${n}`) ? 'bg-emerald-600 text-white' : 'text-neutral-950 hover:bg-neutral-950 hover:text-white'
                    }`}
                    aria-label={p.stock <= 0 ? `${p.name} is sold out` : `Add ${p.name} to bag`}
                  >
                    {addedPieces.has(`${look.id}-${n}`) ? (
                      <Check className="h-[16px] w-[16px]" aria-hidden="true" />
                    ) : (
                      <Plus className="h-[18px] w-[18px] stroke-[1.25]" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          {look.products.length > 1 && (
            <div className="mt-7 shrink-0">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[14px] text-neutral-950">Complete the look</p>
                  <p className="mt-1 text-[11px] text-neutral-500">
                    {soldOut
                      ? 'One of these pieces is sold out'
                      : `Bundle all ${look.products.length} and save ${look.discountType === 'PERCENT' ? `${look.discountValue}%` : formatBDT(look.discountValue)}`}
                  </p>
                </div>
                <p className="shrink-0 pb-0.5 text-right">
                  <span className="mr-2.5 text-[11px] text-neutral-500 line-through">{formatBDT(total)}</span>
                  <span className="text-[18px] text-neutral-950">{formatBDT(bundle)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={addLook}
                disabled={dragging || soldOut || lookAdding}
                className={`group mt-4 flex h-[55px] w-full items-center justify-center gap-3 rounded-md text-[15px] font-medium text-white transition-colors duration-300 ${
                  lookAdded ? 'bg-emerald-600' : 'bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-500'
                }`}
              >
                {lookAdded ? (
                  <>
                    <Check className="h-5 w-5" aria-hidden="true" /> Look added to bag
                  </>
                ) : (
                  <>
                    Add full look to bag
                    <ArrowRight className="h-5 w-6 stroke-[1.25] transition-transform group-hover:translate-x-1" />
                  </>
                )}
              </button>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
};
