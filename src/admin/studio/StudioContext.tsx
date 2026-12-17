import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { adminApi, ApiError, type StudioState } from '../../services/api';
import { useAdmin } from '../AdminContext';
import { PREVIEW_RELOAD_MESSAGE } from '../../../shared/storefront';
import type { Product } from '../../types';

export interface Notice {
  text: string;
  tone: 'ok' | 'error' | 'busy';
}

interface StudioValue {
  state: StudioState | null;
  products: Product[];
  /** Managers can look but not change anything (the API refuses their writes with 403 as well). */
  canEdit: boolean;
  busy: boolean;
  notice: Notice | null;
  setNotice: (notice: Notice | null) => void;
  /** Runs a save, keeps the returned draft, refreshes the preview and reports how it went. */
  run: (done: string, action: () => Promise<StudioState>) => Promise<StudioState | null>;
  previewRef: React.RefObject<HTMLIFrameElement>;
  reloadProducts: () => Promise<void>;
}

const StudioContext = createContext<StudioValue | null>(null);

export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Something went wrong. Try again.';

export const StudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { admin } = useAdmin();
  const [state, setState] = useState<StudioState | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const previewRef = useRef<HTMLIFrameElement>(null);

  const reloadProducts = useCallback(async () => {
    const result = await adminApi.products({ limit: 100 });
    setProducts(result.items ?? []);
  }, []);

  useEffect(() => {
    Promise.all([adminApi.storefront.draft(), reloadProducts()])
      .then(([draft]) => setState(draft))
      .catch((error) => setNotice({ text: errorText(error), tone: 'error' }));
  }, [reloadProducts]);

  const run = useCallback(async (done: string, action: () => Promise<StudioState>) => {
    setBusy(true);
    setNotice({ text: 'Saving…', tone: 'busy' });
    try {
      const next = await action();
      setState(next);
      previewRef.current?.contentWindow?.postMessage({ type: PREVIEW_RELOAD_MESSAGE }, window.location.origin);
      setNotice({ text: done, tone: 'ok' });
      return next;
    } catch (error) {
      setNotice({ text: errorText(error), tone: 'error' });
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const value = useMemo(
    () => ({ state, products, canEdit: admin?.role !== 'MANAGER', busy, notice, setNotice, run, previewRef, reloadProducts }),
    [state, products, admin?.role, busy, notice, run, reloadProducts],
  );
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
};

export const useStudio = (): StudioValue => {
  const value = useContext(StudioContext);
  if (!value) throw new Error('useStudio must be used inside StudioProvider');
  return value;
};

/* Shared form styling, matching the rest of the admin. */
export const inputCls =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:bg-slate-50 disabled:text-slate-500';
export const labelCls = 'block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1';
export const btnCls =
  'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50';
export const btnPrimary = `${btnCls} bg-indigo-600 text-white hover:bg-indigo-700`;
export const btnGhost = `${btnCls} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
export const btnDanger = `${btnCls} border border-rose-200 bg-white text-rose-700 hover:bg-rose-50`;
