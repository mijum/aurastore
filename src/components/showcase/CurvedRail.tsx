import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Product } from '../../types';
import { formatBDT } from '../../utils/formatters';
import { Hanger, HangTag, ProductVisual, RailHook } from './RailParts';
import { ProductStage } from './ProductStage';
import { clamp, cutoutOf, fillTo, priceOf, useElementWidth, useEased } from './showcaseUtils';

interface CurvedRailProps {
  id?: string;
  products: Product[];
  eyebrow?: [string, string];
  copy?: string;
  ctaHref?: string;
}

/**
 * Hero rail: garments hang side-on from a gently curved rod. Moving the pointer (or dragging on touch)
 * along the rail turns the garment underneath to face forward while its neighbours part.
 */
export const CurvedRail: React.FC<CurvedRailProps> = ({
  id,
  products,
  eyebrow = ['New Collection', 'Premium Essentials'],
  copy = 'Crafted in heavyweight fabrics. Cut to move. Made to last.',
  ctaHref = '/shop?category=Clothing',
}) => {
  const [stageRef, width] = useElementWidth<HTMLDivElement>();
  const stageEl = useRef<HTMLDivElement | null>(null);

  const mobile = width > 0 && width < 640;
  const count = width ? clamp(Math.floor(width / (mobile ? 40 : 72)), 7, 15) : 0;
  const items = useMemo(() => fillTo(products, count), [products, count]);

  const [target, setTarget] = useState<number | null>(null);
  const activeIndex = target ?? Math.floor(count / 2);
  const a = useEased(activeIndex, 0.16);
  const [stageIndex, setStageIndex] = useState<number | null>(null);
  const visuals = useRef<(HTMLDivElement | null)[]>([]);
  const getOrigin = useCallback(
    () => (stageIndex !== null ? visuals.current[stageIndex]?.getBoundingClientRect() : null),
    [stageIndex],
  );

  if (products.length === 0) return null;

  const cardW = mobile ? 62 : 100;
  const cardH = mobile ? 82 : 128;
  const hookLen = mobile ? 18 : 24;
  const stageH = mobile ? 230 : 290;
  const rodTop = mobile ? 34 : 44;
  const sag = mobile ? 16 : 26;
  const span = Math.min(width - (mobile ? 40 : 140), (count - 1) * (mobile ? 40 : 68));
  const x0 = (width - span) / 2;
  const step = count > 1 ? span / (count - 1) : 0;
  const push = cardW * (mobile ? 0.5 : 0.62);
  const rodY = (x: number) => {
    const u = (x - width / 2) / (width / 2 + 20);
    return rodTop + sag * (1 - u * u);
  };

  const indexAt = (clientX: number) => {
    const rect = stageEl.current?.getBoundingClientRect();
    if (!rect || step === 0) return activeIndex;
    return clamp(Math.round((clientX - rect.left - x0) / step), 0, count - 1);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || e.buttons > 0) setTarget(indexAt(e.clientX));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') setTarget(clamp(activeIndex + 1, 0, count - 1));
    else if (e.key === 'ArrowLeft') setTarget(clamp(activeIndex - 1, 0, count - 1));
    else if (e.key === 'Enter' || e.key === ' ') setStageIndex(activeIndex);
    else return;
    e.preventDefault();
  };

  const current = items[activeIndex];

  return (
    <section id={id} className="isolate relative scroll-mt-20 overflow-hidden bg-white pt-12 sm:pt-16">
      <p className="mb-6 flex items-center justify-center gap-3 text-[11px] font-semibold uppercase tracking-[0.22em] sm:mb-10 sm:text-xs">
        <span className="text-neutral-900">{eyebrow[0]}</span>
        <span className="h-3.5 w-px bg-neutral-300" />
        <span className="text-neutral-400">{eyebrow[1]}</span>
      </p>

      <div
        ref={(node) => {
          stageRef(node);
          stageEl.current = node;
        }}
        className="relative w-full touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20"
        style={{ height: stageH }}
        onPointerMove={onPointerMove}
        onPointerDown={(e) => setTarget(indexAt(e.clientX))}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="listbox"
        aria-label="Collection rail. Use the arrow keys to browse and Enter to open a piece."
        aria-activedescendant={current ? `rail-item-${activeIndex}` : undefined}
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

            {items.map((product, i) => {
              const d = i - a;
              const f = clamp(d, -1, 1);
              const near = Math.max(0, 1 - Math.abs(d));
              const x = x0 + i * step + push * f;
              const y = rodY(x);
              const rot = -f * 66;
              const scale = 1 + (mobile ? 0.25 : 0.3) * near;
              const isActive = i === activeIndex;
              return (
                <div
                  key={`${product.id}-${i}`}
                  id={`rail-item-${i}`}
                  role="option"
                  aria-selected={isActive}
                  aria-label={`${product.name}, ${formatBDT(priceOf(product))}`}
                  className="absolute cursor-pointer"
                  style={{
                    left: x - cardW / 2,
                    top: y,
                    width: cardW,
                    zIndex: 100 - Math.round(Math.abs(d) * 4),
                    visibility: stageIndex === i ? 'hidden' : undefined,
                  }}
                  onClick={() => (isActive ? setStageIndex(i) : setTarget(i))}
                >
                  <RailHook length={hookLen} />
                  <HangTag
                    label={formatBDT(priceOf(product))}
                    tilt={-10 + ((i * 7) % 9)}
                    style={{ left: cardW / 2 + 3, top: 5, transform: `scale(${mobile ? 0.85 : 1})`, transformOrigin: 'top left' }}
                  />
                  <div
                    className="absolute left-0"
                    style={{
                      top: hookLen,
                      width: cardW,
                      transformOrigin: '50% 0',
                      transform: `perspective(700px) rotateY(${rot}deg) scale(${scale})`,
                    }}
                  >
                    <Hanger width={cardW} />
                    <div
                      ref={(node) => (visuals.current[i] = node)}
                      className="absolute left-0"
                      style={{
                        top: 9,
                        width: cardW,
                        height: cardH,
                        // Turned-away cutouts read as side-on when they are a touch darker.
                        filter: cutoutOf(product) ? `brightness(${(1 - 0.22 * Math.abs(f)).toFixed(3)})` : undefined,
                      }}
                    >
                      <ProductVisual product={product} shape="garment" width={300} className="object-top" />
                      {!cutoutOf(product) && (
                        <div
                          className="pointer-events-none absolute inset-0"
                          style={{
                            borderRadius: '42% 42% 9px 9px / 15% 15% 6px 6px',
                            background: `linear-gradient(90deg, rgba(0,0,0,${0.28 * Math.abs(f)}) 0%, rgba(255,255,255,0) 60%)`,
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-5 pb-12 sm:flex-row sm:items-end sm:justify-between sm:px-10 sm:pb-16">
        <div key={current?.id} className="animate-fade-in" aria-live="polite">
          <p className="text-[15px] font-semibold text-neutral-900">{current?.name}</p>
          <p className="mt-0.5 text-[15px] text-neutral-700">{current ? formatBDT(priceOf(current)) : ''}</p>
        </div>
        <div className="sm:text-right">
          <p className="max-w-xs text-lg font-bold leading-snug text-neutral-900 sm:ml-auto">{copy}</p>
          <Link
            to={ctaHref}
            className="group mt-5 inline-flex items-center gap-2 border-b border-neutral-900 pb-1 text-sm font-medium text-neutral-900"
          >
            Shop the Collection
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
      </div>

      {stageIndex !== null && items[stageIndex] && (
        <ProductStage
          product={items[stageIndex]}
          index={stageIndex}
          total={items.length}
          getOrigin={getOrigin}
          onClosed={() => setStageIndex(null)}
        />
      )}
    </section>
  );
};
