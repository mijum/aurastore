import React from 'react';
import { Product } from '../../types';
import { cutoutOf, sized } from './showcaseUtils';

/** Product image: a free-floating cutout when the product has one, otherwise a softly shaped frame. */
export const ProductVisual: React.FC<{
  product: Product;
  shape?: 'garment' | 'bag' | 'tile';
  width?: number;
  className?: string;
}> = ({ product, shape = 'tile', width = 400, className = '' }) => {
  const cutout = cutoutOf(product);
  if (cutout) {
    return (
      <img
        src={cutout}
        alt={product.name}
        draggable={false}
        loading="lazy"
        className={`w-full h-full object-contain select-none drop-shadow-[0_16px_14px_rgba(0,0,0,0.16)] ${className}`}
      />
    );
  }
  const radius =
    shape === 'garment'
      ? '42% 42% 9px 9px / 15% 15% 6px 6px'
      : shape === 'bag'
        ? '18px 18px 28px 28px'
        : '18px';
  return (
    <div
      className={`w-full h-full overflow-hidden bg-neutral-200 shadow-[0_14px_24px_-12px_rgba(0,0,0,0.35)] ${className}`}
      style={{ borderRadius: radius }}
    >
      <img
        src={sized(product.images[0], width)}
        alt={product.name}
        draggable={false}
        loading="lazy"
        className="w-full h-full object-cover select-none"
      />
    </div>
  );
};

/** Little paper price tag on a string. */
export const HangTag: React.FC<{ label: string; tilt?: number; className?: string; style?: React.CSSProperties }> = ({
  label,
  tilt = -8,
  className = '',
  style,
}) => (
  <div className={`pointer-events-none absolute ${className}`} style={style}>
    <div
      className="relative origin-top-left whitespace-nowrap rounded-[3px] bg-[#fbfaf7] px-1.5 pb-[3px] pt-[7px] text-[10px] font-bold leading-none tracking-tight text-neutral-800 shadow-[0_2px_5px_rgba(0,0,0,0.18)] ring-1 ring-black/5"
      style={{ transform: `rotate(${tilt}deg)` }}
    >
      <span className="absolute left-1/2 top-[2px] h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-neutral-300" />
      {label}
    </div>
  </div>
);

/** Wire hook that curls over a rail whose centre sits at y = 0 of the parent. */
export const RailHook: React.FC<{ length?: number }> = ({ length = 26 }) => (
  <svg
    className="pointer-events-none absolute left-1/2 -translate-x-1/2"
    style={{ top: -9 }}
    width="22"
    height={length + 9}
    viewBox={`0 0 22 ${length + 9}`}
    fill="none"
    aria-hidden="true"
  >
    <path
      d={`M6.5 10 A 5 5 0 1 1 11 14 L 11 ${length + 9}`}
      stroke="#7b808a"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

/** Hanger shoulders drawn to the garment's width. */
export const Hanger: React.FC<{ width: number }> = ({ width }) => (
  <svg
    className="pointer-events-none absolute left-0 top-0"
    width={width}
    height="14"
    viewBox={`0 0 ${width} 14`}
    fill="none"
    aria-hidden="true"
  >
    <path
      d={`M${width / 2} 1 L 5 11 Q 2 13 6 13 L ${width - 6} 13 Q ${width - 2} 13 ${width - 5} 11 Z`}
      stroke="#8d9199"
      strokeWidth="1.5"
      strokeLinejoin="round"
      fill="rgba(255,255,255,0.35)"
    />
  </svg>
);

/**
 * One face of a turning product: a free-floating cutout, or an ordinary photo in a soft frame.
 * `mirror` flips it to stand in for a back view the catalogue does not have.
 */
export const FaceImage: React.FC<{
  src: string;
  alt: string;
  cutout: boolean;
  shape?: 'garment' | 'bag';
  mirror?: boolean;
  eager?: boolean;
}> = ({ src, alt, cutout, shape = 'garment', mirror = false, eager = false }) => {
  const flip = mirror ? { transform: 'scaleX(-1)' } : undefined;
  if (cutout) {
    return (
      <img
        src={src}
        alt={alt}
        draggable={false}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="absolute inset-0 h-full w-full select-none object-contain object-top drop-shadow-[0_18px_16px_rgba(0,0,0,0.16)]"
        style={flip}
      />
    );
  }
  return (
    <span
      className="absolute inset-0 block overflow-hidden bg-neutral-200 shadow-[0_14px_24px_-12px_rgba(0,0,0,0.35)]"
      style={{ borderRadius: shape === 'garment' ? '42% 42% 9px 9px / 15% 15% 6px 6px' : '18px 18px 28px 28px', ...flip }}
    >
      <img src={src} alt={alt} draggable={false} loading={eager ? 'eager' : 'lazy'} className="h-full w-full select-none object-cover" />
    </span>
  );
};

/**
 * Wooden hanger sitting inside a garment: drawn behind the image so only the neck shows above the collar
 * and the tips at the shoulders. `bar` gives trousers a straight clip bar instead.
 */
export const WoodenHanger: React.FC<{ width: number; bar?: boolean }> = ({ width, bar = false }) => {
  const neck = Math.max(8, width * 0.075);
  const h = neck + width * 0.16;
  const mid = width / 2;
  const thick = Math.max(3.5, width * 0.034);
  return (
    <svg
      className="pointer-events-none absolute left-0"
      style={{ top: -neck }}
      width={width}
      height={h}
      viewBox={`0 0 ${width} ${h}`}
      fill="none"
      aria-hidden="true"
    >
      {/* metal ferrule where the hook meets the wood */}
      <rect x={mid - thick * 0.45} y={0} width={thick * 0.9} height={thick * 0.9} rx={thick * 0.2} fill="#a3a8ae" />
      {/* neck: the wooden block that shows above the collar; the arms stay hidden inside the garment */}
      <rect x={mid - thick * 0.7} y={thick * 0.7} width={thick * 1.4} height={neck + thick * 0.6} rx={thick * 0.45} fill="#6b4229" />
      <rect x={mid - thick * 0.7} y={thick * 0.7} width={thick * 0.5} height={neck + thick * 0.6} rx={thick * 0.25} fill="#9b6b46" />
      {bar && (
        <>
          <rect x={width * 0.12} y={neck} width={width * 0.76} height={thick * 1.1} rx={thick * 0.5} fill="#6b4229" />
          {[0.2, 0.8].map((u) => (
            <rect key={u} x={width * u - thick} y={neck + thick * 0.6} width={thick * 2} height={thick * 2.6} rx={1} fill="#9aa0a6" />
          ))}
        </>
      )}
    </svg>
  );
};

/** Brushed-metal gradient shared by the straight rails. */
export const METAL_ROD =
  'linear-gradient(180deg,#fdfdfd 0%,#d9dadd 28%,#a4a7ad 55%,#c9cbcf 72%,#eef0f2 100%)';
