import React from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';

export const AnnouncementBar: React.FC = () => {
  const { addToast } = useStore();

  const copyCoupon = () => {
    navigator.clipboard?.writeText('AURA20');
    addToast('Coupon code "AURA20" copied to clipboard!', 'success');
  };

  return (
    <aside aria-label="Special offers" className="bg-neutral-100 px-4 py-2 text-[12px] text-neutral-700">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
        <span>20% off your first order with</span>
        <button
          onClick={copyCoupon}
          className="font-semibold text-neutral-950 underline underline-offset-2 hover:no-underline"
          title="Copy promo code"
        >
          AURA20
        </button>
        <span className="hidden text-neutral-400 sm:inline">·</span>
        <span className="hidden sm:inline">Free express shipping over ৳5,000.</span>
        <Link to="/shop" className="hidden font-medium text-neutral-950 underline underline-offset-2 hover:no-underline md:inline">
          Shop now
        </Link>
      </div>
    </aside>
  );
};
