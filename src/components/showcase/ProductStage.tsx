import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { Product } from '../../types';
import { useCartAnimation } from '../../context/CartAnimationContext';
import { formatBDT } from '../../utils/formatters';
import { FaceImage, WoodenHanger } from './RailParts';
import { BagCount } from './BagCount';
import type { Spring } from './springs';
import { clamp, hangsOnBar, pad2, prefersReducedMotion, priceOf, viewsOf } from './showcaseUtils';

/** Measured on the reference: roughly 0.6 degrees of turn per pixel dragged. */
const DEG_PER_PX = 0.6;
/**
 * After letting go the piece eases onto the nearest face by exponential approach, as in the reference:
 * it sets off at once, time constant ~0.14 s, no overshoot, the visible part of the turn done in ~0.45 s.
 */
const SETTLE_TAU = 0.14;
/** Closer than this to face-on the piece's width is within 0.004 % of its final width, so it snaps there. */
const SETTLE_SNAP_DEG = 0.5;
const OPEN_MS = 560;
const CLOSE_MS = 440;

type Face = 'front' | 'back';
const faceOf = (angle: number): Face => (((Math.round(angle / 180) % 2) + 2) % 2 === 0 ? 'front' : 'back');

type Layout = { boxW: number; boxH: number; left: number; top: number; mobile: boolean };

/** Where the piece hangs: centred at a third of the width on desktop, top centre on phones. */
const computeLayout = (aspect: number): Layout => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const mobile = vw < 768;
  // desktop: the opened piece stands about 46 % of the window tall, centred at a third of its width (reference)
  const maxH = mobile ? vh * 0.36 : Math.min(vh * 0.46, 560);
  const maxW = mobile ? vw * 0.62 : Math.min(vw * 0.3, 460);
  let boxH = maxH;
  let boxW = boxH * aspect;
  if (boxW > maxW) {
    boxW = maxW;
    boxH = boxW / aspect;
  }
  const cx = mobile ? vw / 2 : vw * 0.33;
  const top = mobile ? Math.max(92, vh * 0.13) : vh * 0.5 - boxH * 0.5 + vh * 0.03;
  return { boxW, boxH, left: cx - boxW / 2, top, mobile };
};

interface ProductStageProps {
  product: Product;
  /** Position on the rail it came from, shown as "04 / 10". */
  index: number;
  total: number;
  /** The piece's front view on the page right now, so it can fly out of it and back into it. */
  getOrigin: () => DOMRect | null | undefined;
  /** Called once the closing flight has landed. */
  onClosed: () => void;
  tone?: 'white' | 'mist';
}

/**
 * Full-screen product view. The piece lifts off the rail, hangs on a wire and can be turned all the way round
 * by dragging (it settles on the nearest face when let go) or flipped with the Front / Back tabs.
 */
export const ProductStage: React.FC<ProductStageProps> = ({ product, index, total, getOrigin, onClosed, tone = 'white' }) => {
  const { animateAddToCart } = useCartAnimation();
  const titleId = useId();
  const views = viewsOf(product);
  const garment = product.category === 'Clothing';
  const sizes = product.sizes ?? [];

  const [layout, setLayout] = useState<Layout>(() => computeLayout(views.aspect));
  const [face, setFace] = useState<Face>('front');
  const [size, setSize] = useState<string | undefined>(sizes[0]);
  const [added, setAdded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState(true);

  const rootRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const closing = useRef(false);
  const reduced = useRef(prefersReducedMotion());
  const spin = useRef<Spring>({ x: 0, v: 0 });
  const spinTarget = useRef(0);
  const raf = useRef(0);
  const lastTick = useRef(0);
  const drag = useRef<{ id: number; x0: number; a0: number; lastX: number; lastT: number; moved: number; onPiece: boolean } | null>(null);

  const applySpin = () => {
    if (spinRef.current) spinRef.current.style.transform = `rotateY(${spin.current.x.toFixed(2)}deg)`;
  };

  const stopSpin = () => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
  };

  const runSpin = useCallback(() => {
    if (raf.current) return;
    lastTick.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTick.current) / 1000);
      lastTick.current = now;
      const target = spinTarget.current;
      spin.current.x = target + (spin.current.x - target) * Math.exp(-dt / SETTLE_TAU);
      if (Math.abs(spin.current.x - target) < SETTLE_SNAP_DEG) {
        spin.current = { x: target, v: 0 };
        applySpin();
        raf.current = 0;
        setFace(faceOf(spinTarget.current));
        return;
      }
      applySpin();
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, []);

  const settleTo = useCallback(
    (target: number) => {
      spinTarget.current = target;
      spin.current.v = 0;
      if (reduced.current) {
        spin.current = { x: target, v: 0 };
        applySpin();
        setFace(faceOf(target));
        return;
      }
      runSpin();
    },
    [runSpin],
  );

  const turnTo = (want: Face) => {
    const base = want === 'front' ? 0 : 180;
    settleTo(base + Math.round((spin.current.x - base) / 360) * 360);
  };

  // ---- open: fly out of the rail -------------------------------------------------------------
  useLayoutEffect(() => {
    const fly = flyRef.current;
    const backdrop = backdropRef.current;
    const panel = panelRef.current;
    if (!fly || !backdrop || !panel) return;
    const anims: Animation[] = [];
    const origin = getOrigin();
    const { boxW, boxH, left, top } = layoutRef.current;
    if (origin && origin.height > 0 && !reduced.current) {
      const s = origin.height / boxH;
      const dx = origin.left + origin.width / 2 - (left + boxW / 2);
      const dy = origin.top - top;
      anims.push(
        fly.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }], {
          duration: OPEN_MS,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        }),
      );
    } else {
      anims.push(fly.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out', fill: 'backwards' }));
    }
    anims.push(backdrop.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out', fill: 'backwards' }));
    anims.push(
      panel.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], {
        duration: 320,
        delay: reduced.current ? 0 : 170,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      }),
    );
    closeRef.current?.focus({ preventScroll: true });
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- close: turn back to the front and fly home ------------------------------------------
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    drag.current = null;
    setDragging(false);
    const root = rootRef.current;
    const fly = flyRef.current;
    const backdrop = backdropRef.current;
    const panel = panelRef.current;
    if (!root || !fly || !backdrop || !panel) {
      onClosed();
      return;
    }
    const origin = getOrigin();
    if (reduced.current || !origin || origin.height <= 0) {
      root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = () => onClosed();
      return;
    }
    stopSpin();
    settleTo(Math.round(spin.current.x / 360) * 360);

    const { boxW, boxH, left, top } = layoutRef.current;
    const s = origin.height / boxH;
    const dx = origin.left + origin.width / 2 - (left + boxW / 2);
    const dy = origin.top - top;
    // Start from wherever an unfinished opening left things.
    const from = { fly: getComputedStyle(fly).transform, backdrop: getComputedStyle(backdrop).opacity, panel: getComputedStyle(panel).opacity };
    [fly, backdrop, panel].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    panel.animate([{ opacity: from.panel }, { opacity: 0 }], { duration: 140, easing: 'ease-in', fill: 'forwards' });
    backdrop.animate([{ opacity: from.backdrop }, { opacity: 0 }], { duration: 280, delay: 40, easing: 'ease-in-out', fill: 'forwards' });
    fly.animate(
      [{ transform: from.fly === 'none' ? 'none' : from.fly }, { transform: `translate(${dx}px, ${dy}px) scale(${s})` }],
      { duration: CLOSE_MS, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' },
    ).onfinish = () => onClosed();
  }, [getOrigin, onClosed, settleTo]);

  // ---- page plumbing: scroll lock, keys, resize -------------------------------------------------
  useEffect(() => {
    const html = document.documentElement;
    const gutter = window.innerWidth - html.clientWidth;
    const prev = { overflow: html.style.overflow, padding: document.body.style.paddingRight };
    html.style.overflow = 'hidden';
    if (gutter > 0) document.body.style.paddingRight = `${gutter}px`;
    const onResize = () => setLayout(computeLayout(views.aspect));
    window.addEventListener('resize', onResize);
    return () => {
      html.style.overflow = prev.overflow;
      document.body.style.paddingRight = prev.padding;
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(raf.current);
    };
  }, [views.aspect]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      setHint(false);
      settleTo(Math.round(spinTarget.current / 180) * 180 + (e.key === 'ArrowRight' ? 180 : -180));
    } else if (e.key === 'Tab') {
      // keep focus inside the dialog
      const focusable = rootRef.current?.querySelectorAll<HTMLElement>('button, a[href]');
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  // ---- drag to turn ----------------------------------------------------------------------------
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || closing.current) return;
    stopSpin();
    spin.current.v = 0;
    drag.current = {
      id: e.pointerId,
      x0: e.clientX,
      a0: spin.current.x,
      lastX: e.clientX,
      lastT: performance.now(),
      moved: 0,
      onPiece: Boolean((e.target as HTMLElement).closest('[data-stage-piece]')),
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // the pointer is already gone (e.g. a lifted finger); the drag still works without capture
    }
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT) / 1000;
    const instant = ((e.clientX - d.lastX) * DEG_PER_PX) / dt;
    spin.current.v = spin.current.v * 0.55 + instant * 0.45;
    spin.current.x = d.a0 + (e.clientX - d.x0) * DEG_PER_PX;
    d.lastX = e.clientX;
    d.lastT = now;
    d.moved = Math.max(d.moved, Math.abs(e.clientX - d.x0));
    if (d.moved > 4) setHint(false);
    applySpin();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (d.moved < 4) {
      // A click rather than a drag: on empty space it closes, on the piece it does nothing.
      if (!d.onPiece) close();
      else settleTo(Math.round(spin.current.x / 180) * 180);
      return;
    }
    // A flick carries on to a further face (a quick flick turns it a full 360); a pause before letting go
    // means no flick, so it settles on the face nearest to where it was let go.
    const velocity = performance.now() - d.lastT > 90 ? 0 : clamp(spin.current.v, -1600, 1600);
    settleTo(Math.round((spin.current.x + velocity * 0.16) / 180) * 180);
  };

  // Like the product cards: the piece flies into the bag, then the button turns green with a check.
  const add = async () => {
    if (adding) return;
    setAdding(true);
    const ok = await animateAddToCart({
      product,
      sourceElement: spinRef.current,
      selectedSize: size,
      imageUrl: face === 'back' && views.back ? views.back : views.front,
    });
    setAdding(false);
    if (ok) {
      setAdded(true);
      window.setTimeout(() => setAdded(false), 1500);
    }
  };

  const { boxW, boxH, left, top, mobile } = layout;
  const neck = garment ? Math.max(8, boxW * 0.075) : 0;
  const backdropColor = tone === 'mist' ? 'rgba(232, 233, 237, 0.9)' : 'rgba(255, 255, 255, 0.88)';
  const soldOut = product.stock <= 0;

  const pieceFace = (side: Face) => (
    <div
      className="absolute inset-0"
      style={{
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        transform: side === 'back' ? 'rotateY(180deg)' : undefined,
        // A mirrored front standing in for the back reads as the back when it is a touch darker. (A tinted
        // overlay here composites as an opaque box behind 3D transforms in Chrome, so use a filter.)
        filter: side === 'back' && !views.back ? 'brightness(0.94)' : undefined,
      }}
    >
      {garment && <WoodenHanger width={boxW} bar={hangsOnBar(product)} />}
      <FaceImage
        src={side === 'back' && views.back ? views.back : views.front}
        alt={side === 'front' ? product.name : ''}
        cutout={views.cutout}
        shape={garment ? 'garment' : 'bag'}
        mirror={side === 'back' && !views.back}
        eager
      />
    </div>
  );

  return createPortal(
    <div
      ref={rootRef}
      className="fixed inset-0 z-[45] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
    >
      <div ref={backdropRef} className="absolute inset-0 backdrop-blur-[22px]" style={{ background: backdropColor }} onClick={close} />

      {/* Drag surface: the whole left of the screen, so a turn can start anywhere near the piece. */}
      <div
        className={`absolute inset-y-0 left-0 touch-none select-none ${mobile ? 'right-0 bottom-[42%]' : 'w-[54vw]'} ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-hidden="true"
      >
        <div
          ref={flyRef}
          data-stage-piece
          className="absolute will-change-transform"
          style={{ left, top, width: boxW, height: boxH, transformOrigin: '50% 0' }}
        >
          {/* the wire it hangs from, running up off the top of the screen */}
          <div
            className="absolute left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-neutral-300 to-neutral-500"
            style={{ bottom: `calc(100% + ${garment ? neck : 10}px)`, height: '140vh' }}
          />
          {!garment && (
            <svg className="absolute left-1/2 -translate-x-1/2" style={{ top: -10 }} width="18" height="22" viewBox="0 0 18 22" fill="none">
              <path d="M9 0 V 12 A 5 5 0 1 1 4 16" stroke="#8a8f97" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          )}
          <div className="absolute inset-0" style={{ perspective: 2600 }}>
            <div ref={spinRef} className="absolute inset-0" style={{ transformStyle: 'preserve-3d', transformOrigin: '50% 50%' }}>
              {pieceFace('front')}
              {pieceFace('back')}
            </div>
          </div>
        </div>

        <p
          className={`pointer-events-none absolute -translate-x-1/2 text-xs text-neutral-500 transition-opacity duration-500 ${hint ? 'opacity-100' : 'opacity-0'}`}
          style={{ left: left + boxW / 2, top: top + boxH + 22 }}
        >
          Drag to turn
        </p>
      </div>

      {/* Info panel */}
      <div
        className={
          mobile
            ? 'absolute inset-x-0 bottom-0 max-h-[44%] overflow-y-auto px-6 pb-8 pt-2'
            : 'absolute left-[57vw] top-1/2 w-[clamp(280px,28vw,420px)] -translate-y-1/2'
        }
      >
        <div ref={panelRef}>
          <p className="text-[11px] font-medium tabular-nums tracking-[0.2em] text-neutral-400">
            {pad2(index + 1)} / {pad2(total)}
          </p>
          <h2 id={titleId} className="mt-2 font-display text-2xl font-bold tracking-tight text-neutral-900 sm:text-[28px]">
            {product.name}
          </h2>
          <p className="mt-1 text-[15px] text-neutral-700">
            {formatBDT(priceOf(product))}
            {product.discountPrice !== undefined && product.discountPrice < product.price && (
              <s className="ml-2 text-neutral-400">{formatBDT(product.price)}</s>
            )}
          </p>

          <div className="mt-6 flex gap-6 text-sm" role="group" aria-label="Show side">
            {(['front', 'back'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setHint(false);
                  turnTo(f);
                }}
                aria-pressed={face === f}
                className={`border-b pb-1 capitalize transition-colors ${
                  face === f ? 'border-neutral-900 text-neutral-900' : 'border-transparent text-neutral-400 hover:text-neutral-700'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Size</p>
          {sizes.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Size">
              {sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={size === s}
                  onClick={() => setSize(s)}
                  className={`h-9 min-w-9 rounded-full border px-2.5 text-xs font-medium transition-colors duration-150 ${
                    size === s
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-300 bg-white/60 text-neutral-700 hover:border-neutral-900'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-neutral-600">One size</p>
          )}

          <button
            type="button"
            onClick={add}
            disabled={soldOut || adding}
            className={`mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed ${
              soldOut ? 'bg-neutral-300' : added ? 'bg-emerald-600' : 'bg-neutral-900 hover:bg-neutral-700'
            }`}
          >
            {soldOut ? (
              'Sold out'
            ) : added ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" /> Added to cart
              </>
            ) : (
              'Add to cart'
            )}
          </button>

          <div className="mt-7 flex items-center justify-between gap-4 border-t border-neutral-900/10 pt-4 text-sm">
            <span className="truncate text-neutral-500">{product.name}</span>
            <Link to={`/product/${product.slug}`} className="shrink-0 font-medium text-neutral-900 underline-offset-4 hover:underline">
              View in the shop
            </Link>
          </div>
        </div>
      </div>

      <div className="absolute right-5 top-5 flex items-center gap-1 sm:right-8 sm:top-7">
        <BagCount />
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          className="flex items-center gap-2 rounded-full px-3 py-2 text-sm text-neutral-700 transition-colors hover:bg-black/5 hover:text-neutral-900"
        >
          Close
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
};
