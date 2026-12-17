import React from 'react';
import { ShoppingBag } from 'lucide-react';
import { useStore } from '../../context/StoreContext';

/**
 * The bag and its count, for full-screen views that cover the navbar's bag. It is a landing spot for the
 * add-to-cart animation, so the piece is seen to drop into the bag and the count to go up.
 */
export const BagCount: React.FC = () => {
  const { cartCount } = useStore();
  return (
    <span
      data-cart-animation-target
      role="status"
      aria-label={`Shopping bag, ${cartCount} items`}
      className="relative grid h-10 w-10 place-items-center rounded-full text-neutral-900"
    >
      <ShoppingBag className="h-5 w-5 stroke-[1.7]" aria-hidden="true" />
      {cartCount > 0 && (
        <span
          data-cart-badge
          className="cart-badge-enter absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-neutral-950 px-1 text-[9px] font-bold text-white"
        >
          {cartCount}
        </span>
      )}
    </span>
  );
};
