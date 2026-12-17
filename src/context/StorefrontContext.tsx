import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { publicApi } from '../services/api';
import { useStore } from './StoreContext';
import { BUNDLE_DISCOUNT, LOOKS } from '../components/showcase/showcaseUtils';
import { defaultHomepage } from '../../shared/defaultHomepage';
import { PREVIEW_PICK_MESSAGE, PREVIEW_PRODUCTS_MESSAGE, PREVIEW_RELOAD_MESSAGE, type StorefrontPayload } from '../../shared/storefront';

interface StorefrontState {
  storefront: StorefrontPayload;
  loading: boolean;
  /** True inside the Studio's preview frame (?preview=draft). */
  preview: boolean;
}

const StorefrontContext = createContext<StorefrontState | null>(null);

const isPreview = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview') === 'draft';

export const StorefrontProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { products, refreshProducts } = useStore();
  const refreshProductsRef = useRef(refreshProducts);
  refreshProductsRef.current = refreshProducts;
  const [preview] = useState(isPreview);
  const [remote, setRemote] = useState<StorefrontPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setRemote(await publicApi.storefront(preview));
    } catch (error) {
      // No CMS yet, or it can't be reached: the built-in homepage below takes over.
      console.warn('Storefront content unavailable, using the built-in homepage:', error);
    } finally {
      setLoading(false);
    }
  }, [preview]);

  useEffect(() => {
    void load();
  }, [load]);

  // The Studio asks its preview to reload after each change. Only messages from this site count.
  useEffect(() => {
    if (!preview) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === PREVIEW_RELOAD_MESSAGE) void load();
      if (event.data?.type === PREVIEW_PRODUCTS_MESSAGE) void refreshProductsRef.current();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [preview, load]);

  // Inside the Studio, clicking a product picks it for editing instead of opening it.
  useEffect(() => {
    if (!preview || window.parent === window) return;
    const style = document.createElement('style');
    style.textContent = '[data-studio-product]{cursor:pointer!important}[data-studio-product]:hover{outline:2px dashed #6366f1;outline-offset:2px}';
    document.head.appendChild(style);
    const onClick = (event: MouseEvent) => {
      const el = (event.target as Element | null)?.closest?.('[data-studio-product]');
      if (!el) return;
      event.preventDefault();
      event.stopPropagation();
      window.parent.postMessage(
        { type: PREVIEW_PICK_MESSAGE, productId: el.getAttribute('data-studio-product'), sectionSlug: el.closest('section[id]')?.id ?? null },
        window.location.origin,
      );
    };
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('click', onClick, true);
      style.remove();
    };
  }, [preview]);

  const fallback = useMemo(
    () =>
      defaultHomepage(
        products.map((p) => ({ id: p.id, slug: p.slug, category: p.category, available: p.stock > 0 })),
        LOOKS,
        Math.round(BUNDLE_DISCOUNT * 100),
      ),
    [products],
  );

  const value = useMemo(() => ({ storefront: remote ?? fallback, loading, preview }), [remote, fallback, loading, preview]);
  return <StorefrontContext.Provider value={value}>{children}</StorefrontContext.Provider>;
};

export const useStorefront = (): StorefrontState => {
  const value = useContext(StorefrontContext);
  if (!value) throw new Error('useStorefront must be used inside StorefrontProvider');
  return value;
};
