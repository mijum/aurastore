import React, { useEffect, useState } from 'react';
import { Loader2, Trash2, Upload, Wand2 } from 'lucide-react';
import { adminApi, type ProductViewRecord } from '../../services/api';
import { PREVIEW_PRODUCTS_MESSAGE, type ViewRole } from '../../../shared/storefront';
import { btnDanger, btnGhost, btnPrimary, errorText, inputCls, labelCls, useStudio } from './StudioContext';
import { removeBackgroundInBrowser, trimAndCompress, type PreparedImage } from './imageTools';

const ROLES: { role: ViewRole; label: string; hint: string }[] = [
  { role: 'FRONT', label: 'Front', hint: 'Used everywhere: rails on hover, the orbit, the 3D view.' },
  { role: 'SIDE', label: 'Side', hint: 'Rails at rest. Without one, the front is shown turned away.' },
  { role: 'BACK', label: 'Back', hint: 'The 3D view when turned round. Without one, the front is mirrored.' },
];

/** Transparent cut-outs for a product's showcase views, made in this browser and then uploaded. */
export function MediaStudio() {
  const { products, canEdit } = useStudio();
  const [productId, setProductId] = useState(products[0]?.id ?? '');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="min-w-[260px] flex-1">
          <span className={labelCls}>Product</span>
          <select className={inputCls} value={productId} onChange={(e) => setProductId(e.target.value)}>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <p className="max-w-xl text-xs text-slate-500">
          Everything runs in this browser: optional AI background removal, trimming of empty margins and WebP compression. Only the finished
          image is uploaded. The first background removal downloads the AI model (about 40 MB) from img.ly; your browser keeps it after that.
        </p>
      </div>
      {!canEdit && <p className="text-sm text-slate-500">Managers can view product media but not change it.</p>}
      {productId && <ProductViewsEditor key={productId} productId={productId} />}
    </div>
  );
}

/** The Front, Side and Back photos of one product. Compact: one column, for the Studio's side panel. */
export function ProductViewsEditor({ productId, compact = false }: { productId: string; compact?: boolean }) {
  const [views, setViews] = useState<ProductViewRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi.storefront.productViews(productId).then(setViews, (e) => setError(errorText(e)));
  }, [productId]);

  if (error) return <p className="text-sm font-bold text-rose-700">{error}</p>;
  if (views === null) return <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />;
  return (
    <div className={compact ? 'space-y-3' : 'grid gap-4 lg:grid-cols-3'}>
      {ROLES.map(({ role, label, hint }) => (
        <ViewSlot key={role} productId={productId} role={role} label={label} hint={hint} views={views} onSaved={setViews} compact={compact} />
      ))}
    </div>
  );
}

const CHECKER = 'repeating-conic-gradient(#f1f5f9 0% 25%, #ffffff 0% 50%) 50% / 16px 16px';

function ViewSlot({ productId, role, label, hint, views, onSaved, compact }: {
  productId: string;
  role: ViewRole;
  label: string;
  hint: string;
  views: ProductViewRecord[];
  onSaved: (views: ProductViewRecord[]) => void;
  compact: boolean;
}) {
  const { canEdit, setNotice, reloadProducts, previewRef } = useStudio();
  const current = views.find((v) => v.role === role);
  const [source, setSource] = useState<File | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [prepared, setPrepared] = useState<(PreparedImage & { url: string }) | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => () => {
    if (prepared) URL.revokeObjectURL(prepared.url);
  }, [prepared]);

  const prepare = async (file: File) => {
    setSource(file);
    setPrepared(null);
    try {
      let cutout: Blob = file;
      if (removeBg) cutout = await removeBackgroundInBrowser(file, (text, fraction) => setProgress(`${text}… ${Math.round(fraction * 100)}%`));
      setProgress('Trimming and compressing…');
      const image = await trimAndCompress(cutout);
      setPrepared({ ...image, url: URL.createObjectURL(image.blob) });
    } catch (error) {
      setNotice({ text: `${label} view: ${errorText(error)}`, tone: 'error' });
    } finally {
      setProgress(null);
    }
  };

  /** Saves the full set of views: this one replaced, the others kept. */
  const save = async (next: Array<Omit<ProductViewRecord, 'id'>>, done: string) => {
    setSaving(true);
    try {
      onSaved(await adminApi.storefront.saveProductViews(productId, next));
      await reloadProducts();
      // Photos are saved live, not in the draft: the preview just reloads its products.
      previewRef.current?.contentWindow?.postMessage({ type: PREVIEW_PRODUCTS_MESSAGE }, window.location.origin);
      setPrepared(null);
      setSource(null);
      setNotice({ text: done, tone: 'ok' });
    } catch (error) {
      setNotice({ text: errorText(error), tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const others = views.filter((v) => v.role !== role).map(({ role: r, url, width, height }) => ({ role: r, url, width, height }));

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div>
        <h3 className="font-black">{label}</h3>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>

      <div className={`grid ${compact ? 'h-40' : 'h-56'} place-items-center overflow-hidden rounded-xl border border-slate-100`} style={{ background: CHECKER }}>
        {progress ? (
          <p className="flex items-center gap-2 px-4 text-center text-sm font-bold text-slate-600"><Loader2 className="h-4 w-4 animate-spin" /> {progress}</p>
        ) : prepared ? (
          <img src={prepared.url} alt={`New ${label} view`} className="max-h-full max-w-full object-contain" />
        ) : current ? (
          <img src={current.url} alt={`${label} view`} className="max-h-full max-w-full object-contain" />
        ) : (
          <p className="text-sm text-slate-400">No {label.toLowerCase()} view yet</p>
        )}
      </div>
      <p className="text-xs text-slate-500">
        {prepared
          ? `New: ${prepared.width}×${prepared.height}, ${(prepared.blob.size / 1024).toFixed(0)} KB WebP (not saved yet)`
          : current
            ? `Saved: ${current.width}×${current.height}`
            : ''}
      </p>

      {canEdit && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} disabled={Boolean(progress)} />
            <Wand2 className="h-4 w-4 text-indigo-600" /> Remove the background (AI, in this browser)
          </label>
          <div className="flex flex-wrap gap-2">
            <label className={`${btnGhost} cursor-pointer`}>
              <Upload className="h-4 w-4" /> {source ? 'Choose another photo' : 'Choose a photo'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={Boolean(progress)} onChange={(e) => e.target.files?.[0] && prepare(e.target.files[0])} />
            </label>
            {prepared && (
              <button
                className={btnPrimary}
                disabled={saving}
                onClick={async () => {
                  const [uploaded] = await adminApi.upload([new File([prepared.blob], `${role.toLowerCase()}.webp`, { type: 'image/webp' })]).catch((e) => {
                    setNotice({ text: errorText(e), tone: 'error' });
                    return [];
                  });
                  if (uploaded) await save([...others, { role, url: uploaded.url, width: prepared.width, height: prepared.height }], `${label} view saved. It shows on the store right away.`);
                }}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save {label.toLowerCase()} view
              </button>
            )}
            {current && !prepared && (
              <button
                className={btnDanger}
                disabled={saving}
                onClick={() => window.confirm(`Remove the ${label.toLowerCase()} view?`) && save(others, `${label} view removed`)}
              >
                <Trash2 className="h-4 w-4" /> Remove
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
