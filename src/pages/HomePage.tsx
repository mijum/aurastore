import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useStorefront } from '../context/StorefrontContext';
import { ProductCard } from '../components/product/ProductCard';
import { Product } from '../types';
import { CurvedRail } from '../components/showcase/CurvedRail';
import { HangingRail } from '../components/showcase/HangingRail';
import { TryTheLook } from '../components/showcase/TryTheLook';
import { OrbitShowcase } from '../components/showcase/OrbitShowcase';
import type { ShelfPiece } from '../components/showcase/showcaseUtils';
import type { SectionSettings, StorefrontSection } from '../../shared/storefront';

export const HomePage: React.FC = () => {
  const { products, productsLoading, recentlyViewed, getProductById } = useStore();
  const { storefront, loading: storefrontLoading } = useStorefront();
  const location = useLocation();
  const loading = (productsLoading && products.length === 0) || storefrontLoading;

  // Header links like "/#orbit" land here; scroll once the sections exist.
  useEffect(() => {
    if (!location.hash || loading) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [location.hash, loading]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  /** A section's pieces whose product is on sale and in stock, in the order set in the Studio. */
  const shelf = (section: StorefrontSection): ShelfPiece[] =>
    section.items.flatMap((item) => {
      const product = byId.get(item.productId);
      return product && product.stock > 0 ? [{ product, item }] : [];
    });

  const recent = recentlyViewed
    .map((id: string) => getProductById(id))
    .filter(Boolean) as Product[];

  if (loading) {
    return (
      <div className="grid min-h-[70vh] place-items-center bg-white">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-900 border-t-transparent" aria-label="Loading" />
      </div>
    );
  }

  const render = (section: StorefrontSection) => {
    const { slug: id, settings } = section;
    switch (section.type) {
      case 'CURVED_HERO_RAIL':
        return <CurvedRail id={id} pieces={shelf(section)} settings={settings} />;
      case 'RUNWAY_LOOKS':
        return <TryTheLook id={id} looks={section.looks} settings={settings} />;
      case 'STRAIGHT_RAIL':
        return <HangingRail id={id} pieces={shelf(section)} settings={settings} />;
      case 'ORBIT':
        return <OrbitShowcase id={id} pieces={shelf(section)} settings={settings} cursor={storefront.chrome.cursor} />;
      case 'PRODUCTS_GRID':
        return <ProductsGrid id={id} products={products} settings={settings} />;
    }
  };

  return (
    <div className="bg-white">
      {storefront.sections.map((section) =>
        section.settings.mobileHidden ? (
          <div key={section.id} className="max-sm:hidden">
            {render(section)}
          </div>
        ) : (
          <React.Fragment key={section.id}>{render(section)}</React.Fragment>
        ),
      )}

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

/** Catalogue grid: featured pieces and new arrivals. */
const ProductsGrid: React.FC<{ id: string; products: Product[]; settings: SectionSettings }> = ({ id, products, settings }) => {
  const [activeTab, setActiveTab] = useState<'featured' | 'newArrivals'>('featured');
  const featured = products.filter((p: Product) => p.featured).slice(0, 8);
  const newArrivals = products.filter((p: Product) => p.newArrival).slice(0, 8);
  const gridProducts = activeTab === 'featured' ? featured : newArrivals;

  return (
    <section id={id} className="mx-auto max-w-[1400px] px-5 py-16 sm:px-10 sm:py-24">
      <div className="mb-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-neutral-400">{String(settings.eyebrow)}</p>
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
          <div key={product.id} data-studio-product={product.id} className="contents">
            <ProductCard product={product} />
          </div>
        ))}
      </div>

      <div className="pt-12 text-center">
        <Link
          to={String(settings.ctaHref)}
          className="group inline-flex items-center gap-2 rounded-full bg-neutral-950 px-8 py-3.5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
        >
          {String(settings.ctaLabel)} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
        </Link>
      </div>
    </section>
  );
};
