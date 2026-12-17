import React from 'react';
import { useStore } from '../../context/StoreContext';
import { formatBDT } from '../../utils/formatters';
import { CouponInput } from './CouponInput';
import { ShieldCheck, Truck, ArrowRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

interface OrderSummaryCardProps {
  showCheckoutButton?: boolean;
  onCheckoutClick?: () => void | Promise<void>;
  onBeforeCheckout?: () => boolean;
  customActionText?: string;
  isProcessing?: boolean;
  disabled?: boolean;
}

export const OrderSummaryCard: React.FC<OrderSummaryCardProps> = ({
  showCheckoutButton = true,
  onCheckoutClick,
  onBeforeCheckout,
  customActionText = 'Proceed to Checkout',
  isProcessing = false,
  disabled = false,
}) => {
  const navigate = useNavigate();
  const {
    cartSubtotal,
    cartTax,
    cartShippingFee,
    cartDiscount,
    cartBundleDiscount,
    cartTotal,
    appliedCoupon,
    lookBundle,
    selectedDeliveryMethod,
  } = useStore();

  // Ensure any orphaned animation DOM elements are completely cleaned up
  const cleanupAnimationArtifacts = () => {
    document.querySelectorAll('.order-flower-bloom, .order-button-flyer, .checkout-flower-bloom, .checkout-button-flyer, .cart-flower-bloom, .cart-button-flyer').forEach(el => el.remove());
    document.querySelectorAll('.order-trigger-launching, .checkout-trigger-launching, .cart-trigger-launching').forEach(el => {
      el.classList.remove('order-trigger-launching', 'checkout-trigger-launching', 'cart-trigger-launching');
    });
  };

  React.useEffect(() => {
    return () => {
      cleanupAnimationArtifacts();
    };
  }, []);

  const handleCheckoutTransition = (event: React.MouseEvent<HTMLElement>) => {
    // Check validation / pre-condition before launching animation
    if (onBeforeCheckout && !onBeforeCheckout()) {
      event.preventDefault();
      return;
    }

    // 1. Order Confirmation (Place Order Now on Checkout page)
    if (customActionText === 'Place Order Now') {
      event.preventDefault();
      const button = event.currentTarget;
      if (button.classList.contains('order-trigger-launching') || isProcessing || disabled) return;

      const rect = button.getBoundingClientRect();
      const flyer = document.createElement('span');
      flyer.className = 'order-button-flyer';
      flyer.setAttribute('aria-hidden', 'true');
      flyer.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>';

      const flyX = window.innerWidth / 2 - (rect.left + rect.width / 2);
      const flyY = window.innerHeight / 2 - (rect.top + rect.height / 2);
      flyer.style.setProperty('--order-fly-x', `${flyX}px`);
      flyer.style.setProperty('--order-fly-y', `${flyY}px`);
      flyer.style.setProperty('--order-fly-mid-x', `${flyX * 0.55}px`);
      flyer.style.setProperty('--order-fly-mid-y', `${flyY * 0.55 - 36}px`);
      flyer.style.left = `${rect.left + rect.width / 2}px`;
      flyer.style.top = `${rect.top + rect.height / 2}px`;

      document.body.appendChild(flyer);
      button.classList.add('order-trigger-launching');

      // Start order processing concurrently
      const actionPromise = Promise.resolve().then(() => onCheckoutClick?.());

      window.setTimeout(() => {
        flyer.remove();
        const bloom = document.createElement('span');
        bloom.className = 'order-flower-bloom';
        bloom.setAttribute('aria-hidden', 'true');
        bloom.innerHTML = `
          <span class="order-flower-halo"></span>
          <span class="order-flower-petals">
            <svg viewBox="-120 -120 240 240" focusable="false">
              <defs>
                <linearGradient id="order-flower-gradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#6ee7b7" />
                  <stop offset="100%" stop-color="#059669" />
                </linearGradient>
              </defs>
              ${Array.from({ length: 8 }, (_, index) => `<ellipse cx="0" cy="-48" rx="42" ry="76" transform="rotate(${index * 45})" />`).join('')}
            </svg>
          </span>
          <span class="order-flower-core">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>
          </span>`;
        document.body.appendChild(bloom);

        window.setTimeout(async () => {
          bloom.classList.add('order-flower-exit');
          try {
            await actionPromise;
          } catch {
            // Error handled by onCheckoutClick
          } finally {
            window.setTimeout(() => {
              bloom.remove();
              button.classList.remove('order-trigger-launching');
            }, 350);
          }
        }, 1500);
      }, 500);
      return;
    }

    if (customActionText !== 'Proceed to Checkout') {
      onCheckoutClick?.();
      return;
    }

    // 2. Checkout (Proceed to Checkout on Cart page)
    event.preventDefault();
    const button = event.currentTarget;
    if (button.classList.contains('checkout-trigger-launching') || disabled) return;

    const rect = button.getBoundingClientRect();
    const flyer = document.createElement('span');
    flyer.className = 'checkout-button-flyer';
    flyer.setAttribute('aria-hidden', 'true');
    flyer.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/><path d="m14 15 2 2 4-4"/></svg>';

    const flyX = window.innerWidth / 2 - (rect.left + rect.width / 2);
    const flyY = window.innerHeight / 2 - (rect.top + rect.height / 2);
    flyer.style.setProperty('--checkout-fly-x', `${flyX}px`);
    flyer.style.setProperty('--checkout-fly-y', `${flyY}px`);
    flyer.style.setProperty('--checkout-fly-mid-x', `${flyX * 0.55}px`);
    flyer.style.setProperty('--checkout-fly-mid-y', `${flyY * 0.55 - 36}px`);
    flyer.style.left = `${rect.left + rect.width / 2}px`;
    flyer.style.top = `${rect.top + rect.height / 2}px`;

    document.body.appendChild(flyer);
    button.classList.add('checkout-trigger-launching');

    window.setTimeout(() => {
      flyer.remove();
      const bloom = document.createElement('span');
      bloom.className = 'checkout-flower-bloom';
      bloom.setAttribute('aria-hidden', 'true');
      bloom.innerHTML = `
        <span class="checkout-flower-halo"></span>
        <span class="checkout-flower-petals">
          <svg viewBox="-120 -120 240 240" focusable="false">
            <defs>
              <linearGradient id="checkout-flower-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#c7d2fe" />
                <stop offset="100%" stop-color="#4f46e5" />
              </linearGradient>
            </defs>
            ${Array.from({ length: 8 }, (_, index) => `<ellipse cx="0" cy="-48" rx="42" ry="76" transform="rotate(${index * 45})" />`).join('')}
          </svg>
        </span>
        <span class="checkout-flower-core">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/><path d="m14 15 2 2 4-4"/></svg>
        </span>`;
      document.body.appendChild(bloom);

      window.setTimeout(() => {
        bloom.classList.add('checkout-flower-exit');
        if (onCheckoutClick) onCheckoutClick();
        else navigate('/checkout');

        window.setTimeout(() => {
          bloom.remove();
          button.classList.remove('checkout-trigger-launching');
        }, 350);
      }, 1500);
    }, 500);
  };

  return (
    <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200/80 shadow-sm space-y-6">
      <h3 className="text-lg font-extrabold text-slate-900 border-b border-slate-100 pb-4">
        Order Summary
      </h3>

      {/* Coupon Code Section */}
      <div className="space-y-2">
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
          Have a Promo Code?
        </label>
        <CouponInput />
      </div>

      {/* Cost Breakdown */}
      <div className="space-y-3 pt-4 border-t border-slate-100 text-sm">
        <div className="flex justify-between text-slate-600">
          <span>Subtotal</span>
          <span className="font-bold text-slate-900">{formatBDT(cartSubtotal)}</span>
        </div>

        {cartBundleDiscount > 0 && (
          <div className="flex justify-between text-emerald-600 font-semibold">
            <span>Look bundle ({lookBundle?.title})</span>
            <span>-{formatBDT(cartBundleDiscount)}</span>
          </div>
        )}

        {cartDiscount > 0 && (
          <div className="flex justify-between text-emerald-600 font-semibold">
            <span>Discount ({appliedCoupon?.code})</span>
            <span>-{formatBDT(cartDiscount)}</span>
          </div>
        )}

        <div className="flex justify-between text-slate-600">
          <span className="flex items-center gap-1.5">
            <Truck className="w-4 h-4 text-slate-400" />
            Delivery ({selectedDeliveryMethod === 'express' ? 'Express' : 'Standard'})
          </span>
          <span className="font-semibold text-slate-900">
            {cartShippingFee === 0 ? (
              <span className="text-emerald-600 font-bold">FREE</span>
            ) : (
              formatBDT(cartShippingFee)
            )}
          </span>
        </div>

        <div className="flex justify-between text-slate-600">
          <span>Estimated VAT (5%)</span>
          <span className="font-semibold text-slate-900">{formatBDT(cartTax)}</span>
        </div>

        {/* Final Total */}
        <div className="pt-4 border-t border-slate-200 flex justify-between items-baseline">
          <div>
            <div className="text-base font-extrabold text-slate-900">Final Total</div>
            <div className="text-[11px] text-slate-400">All applicable taxes included</div>
          </div>
          <div className="text-2xl font-black text-indigo-600">
            {formatBDT(cartTotal)}
          </div>
        </div>
      </div>

      {/* Action Button */}
      {showCheckoutButton && (
        <div>
          {onCheckoutClick ? (
            <button
              onClick={handleCheckoutTransition}
              disabled={disabled || isProcessing}
              className="w-full py-4 px-6 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm uppercase tracking-wider rounded-2xl transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed group"
            >
              {isProcessing ? (
                <span>Processing Order...</span>
              ) : (
                <>
                  <span>{customActionText}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </button>
          ) : (
            <Link
              to="/checkout"
              onClick={handleCheckoutTransition}
              className="w-full py-4 px-6 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm uppercase tracking-wider rounded-2xl transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 group text-center"
            >
              <span>{customActionText}</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </Link>
          )}
        </div>
      )}

      {/* Trust badges */}
      <div className="pt-2 flex items-center justify-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>100% Secure Checkout with 256-bit Encryption</span>
      </div>
    </div>
  );
};
