import React from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';
import { useStorefront } from '../../context/StorefrontContext';

export const AnnouncementBar: React.FC = () => {
  const { addToast } = useStore();
  const { announcement } = useStorefront().storefront.chrome;

  if (!announcement.enabled) return null;

  const copyCoupon = () => {
    navigator.clipboard?.writeText(announcement.code);
    addToast(`Coupon code "${announcement.code}" copied to clipboard!`, 'success');
  };

  return (
    <aside aria-label="Special offers" className="bg-neutral-100 px-4 py-2 text-[12px] text-neutral-700">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
        <span>{announcement.text}</span>
        {announcement.code && (
          <button
            onClick={copyCoupon}
            className="font-semibold text-neutral-950 underline underline-offset-2 hover:no-underline"
            title="Copy promo code"
          >
            {announcement.code}
          </button>
        )}
        {announcement.secondary && (
          <>
            <span className="hidden text-neutral-400 sm:inline">·</span>
            <span className="hidden sm:inline">{announcement.secondary}</span>
          </>
        )}
        {announcement.linkLabel && (
          <Link to={announcement.linkHref} className="hidden font-medium text-neutral-950 underline underline-offset-2 hover:no-underline md:inline">
            {announcement.linkLabel}
          </Link>
        )}
      </div>
    </aside>
  );
};
