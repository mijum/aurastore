import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/product/ProductCard';
import { Product } from '../types';
import { CurvedRail } from '../components/showcase/CurvedRail';
import { HangingRail } from '../components/showcase/HangingRail';
import { TryTheLook } from '../components/showcase/TryTheLook';
import { OrbitShowcase } from '../components/showcase/OrbitShowcase';
import { byCategories } from '../components/showcase/showcaseUtils';

export const HomePage: React.FC = () => {
  const { products, productsLoading, recentlyViewed, getProductById } = useStore();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'featured' | 'newArrivals'>('featured');

  // Header links like "/#orbit" land here; scroll once the sections exist.
  useEffect(() => {
    if (!location.hash || productsLoading) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [location.hash, productsLoading]);

  const apparel = useMemo(() => byCategories(products, ['Clothing']), [products]);
  const orbit = useMemo(() => {
    const picks = byCategories(products, ['Shoes', 'Watches']);
    return picks.length >= 5 ? picks.slice(0, 7) : [...picks, ...byCategories(products, ['Electronics'])].slice(0, 7);
  }, [products]);
  const carry = useMemo(() => byCategories(products, ['Bags', 'Accessories']), [products]);
  const heroRail = useMemo(
    () => (apparel.length >= 3 ? apparel : [...apparel, ...byCategories(products, ['Accessories'])]),
    [apparel, products],
  );

  const featured = products.filter((p: Product) => p.featured).slice(0, 8);
  const newArrivals = products.filter((p: Product) => p.newArrival).slice(0, 8);
  const gridProducts = activeTab === 'featured' ? featured : newArrivals;

  const recent = recentlyViewed
    .map((id: string) => getProductById(id))
    .filter(Boolean) as Product[];

  if (productsLoading && products.length === 0) {
    return (
      <div className="grid min-h-[70vh] place-items-center bg-white">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-900 border-t-transparent" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="bg-white">
      <CurvedRail id="rail" products={heroRail} />

      {/* Same order as the reference: the looks, the two rails, then the orbit. */}
      <TryTheLook id="runway" />

      <HangingRail
        id="apparel"
        products={apparel}
        variant="apparel"
        label={['Apparel', 'New collection']}
        tagline="Heavyweight cotton and wool. Cut oversized. Made to last."
        ctaHref="/shop?category=Clothing"
      />

      <HangingRail
        id="carry"
        products={carry}
        variant="bags"
        tone="mist"
        label={['Bags', 'Hang on the rail']}
        tagline="Canvas, leather and titanium, made to be carried every day."
        ctaHref="/shop?category=Bags"
      />

      <OrbitShowcase id="orbit" products={orbit} />

      {/* Catalogue grid */}
      <section className="mx-auto max-w-[1400px] px-5 py-16 sm:px-10 sm:py-24">
        <div className="mb-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-neutral-400">The edit</p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900 sm:text-4xl">
              {activeTab === 'featured' ? 'Featured now' : 'Just landed'}
            </h2>
          </div>
          <div className="flex gap-6 text-sm" role="tablist">
            {(
              [
                ['featured', 'Featured'],
                ['newArrivals', 'New arrivals'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => setActiveTab(key)}
                className={`border-b pb-1 transition-colors ${
                  activeTab === key ? 'border-neutral-900 text-neutral-900' : 'border-transparent text-neutral-400 hover:text-neutral-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
          {gridProducts.map((product: Product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>

        <div className="pt-12 text-center">
          <Link
            to="/shop"
            className="group inline-flex items-center gap-2 rounded-full bg-neutral-950 px-8 py-3.5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
          >
            Shop everything <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
      </section>

      {recent.length > 0 && (
        <section className="mx-auto max-w-[1400px] px-5 pb-20 sm:px-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-neutral-400">Recently viewed</p>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
            {recent.slice(0, 4).map((product: Product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
