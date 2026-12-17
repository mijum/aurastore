import React, { useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { adminApi, type StudioLookInput } from '../../services/api';
import type { StorefrontLook, StorefrontPin, StorefrontSection } from '../../../shared/storefront';
import { btnDanger, btnGhost, btnPrimary, errorText, inputCls, labelCls, useStudio } from './StudioContext';
import { trimAndCompress } from './imageTools';

/** Try the Look: the looks, their bundle offer, and click-to-pin pieces on the model. */
export function LookBuilder({ section }: { section: StorefrontSection }) {
  const { canEdit, busy, run, setNotice } = useStudio();
  const [selectedId, setSelectedId] = useState<string | null>(section.looks[0]?.id ?? null);
  const [uploading, setUploading] = useState(false);
  const look = section.looks.find((l) => l.id === selectedId) ?? null;

  /** New look: the model photo is trimmed and compressed here in the browser, then uploaded. */
  const addLook = async (file: File) => {
    setUploading(true);
    try {
      const image = await trimAndCompress(file);
      const [uploaded] = await adminApi.upload([new File([image.blob], 'look.webp', { type: 'image/webp' })]);
      const next = await run('Look added to the draft', () =>
        adminApi.storefront.addLook(section.id, {
          title: 'New look',
          imageUrl: uploaded.url,
          imageAspect: Math.round((image.width / image.height) * 10000) / 10000,
          isActive: true,
          discountType: 'PERCENT',
          discountValue: 10,
        }),
      );
      const looks = next?.draft.sections.find((s) => s.id === section.id)?.looks;
      const added = looks?.[looks.length - 1];
      if (added) setSelectedId(added.id);
    } catch (error) {
      setNotice({ text: errorText(error), tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="font-black">Looks</h3>
        {canEdit && (
          <label className={`${btnGhost} cursor-pointer`}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} New look
            <input type="file" accept="image/png,image/webp" className="hidden" disabled={uploading || busy} onChange={(e) => e.target.files?.[0] && addLook(e.target.files[0])} />
          </label>
        )}
      </div>
      <p className="text-xs text-slate-500">New looks need a full-length photo of the model on a transparent background (PNG or WebP). Use Product media to cut one out.</p>

      <div className="flex flex-wrap gap-2">
        {section.looks.map((l) => (
          <button
            key={l.id}
            onClick={() => setSelectedId(l.id)}
            className={`flex items-center gap-2 rounded-lg border p-1.5 pr-3 text-sm font-bold ${l.id === selectedId ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} ${l.isActive ? '' : 'opacity-50'}`}
          >
            <img src={l.imageUrl} alt="" className="h-10 w-6 object-contain" />
            {l.title}
          </button>
        ))}
      </div>

      {look && <LookEditor key={look.id} look={look} onDeleted={() => setSelectedId(null)} />}
    </div>
  );
}

function LookEditor({ look, onDeleted }: { look: StorefrontLook; onDeleted: () => void }) {
  const { products, canEdit, busy, run } = useStudio();
  const [fields, setFields] = useState<StudioLookInput>({
    title: look.title,
    imageUrl: look.imageUrl,
    imageAspect: look.imageAspect,
    isActive: look.isActive,
    discountType: look.discountType,
    discountValue: look.discountValue,
  });
  const [pins, setPins] = useState<StorefrontPin[]>(look.pins);
  const [pinProduct, setPinProduct] = useState('');
  const byId = new Map(products.map((p) => [p.id, p]));

  /** Click on the model: drop a pin there for the chosen product. */
  const onImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canEdit || !pinProduct) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const round = (v: number) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
    setPins([...pins, { productId: pinProduct, xPct: round(((e.clientX - rect.left) / rect.width) * 100), yPct: round(((e.clientY - rect.top) / rect.height) * 100) }]);
    setPinProduct('');
  };

  return (
    <fieldset disabled={!canEdit} className="min-w-0 space-y-4 border-t border-slate-100 pt-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2"><span className={labelCls}>Title</span><input className={inputCls} value={fields.title} onChange={(e) => setFields({ ...fields, title: e.target.value })} /></label>
        <label>
          <span className={labelCls}>Bundle offer</span>
          <select className={inputCls} value={fields.discountType} onChange={(e) => setFields({ ...fields, discountType: e.target.value as StudioLookInput['discountType'] })}>
            <option value="PERCENT">Percent off the look</option>
            <option value="FIXED">Amount off the look (৳)</option>
          </select>
        </label>
        <label>
          <span className={labelCls}>{fields.discountType === 'PERCENT' ? 'Percent (0-90)' : 'Amount (৳)'}</span>
          <input type="number" className={inputCls} min={0} max={fields.discountType === 'PERCENT' ? 90 : 1000000} value={fields.discountValue} onChange={(e) => setFields({ ...fields, discountValue: Number(e.target.value) })} />
        </label>
        <label className="col-span-2 flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={fields.isActive} onChange={(e) => setFields({ ...fields, isActive: e.target.checked })} /> Show this look
        </label>
      </div>
      <p className="text-xs text-slate-500">The bundle price is worked out again at checkout from these rules and the live product prices.</p>
      {canEdit && (
        <div className="flex gap-2">
          <button className={btnPrimary} disabled={busy} onClick={() => run('Look saved to the draft', () => adminApi.storefront.updateLook(look.id, fields))}>Save look</button>
          <button
            className={btnDanger}
            disabled={busy}
            onClick={async () => {
              if (window.confirm(`Delete "${look.title}" from the draft?`) && (await run('Look deleted from the draft', () => adminApi.storefront.deleteLook(look.id)))) onDeleted();
            }}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </button>
        </div>
      )}

      <div className="border-t border-slate-100 pt-4">
        <p className={labelCls}>Pins: choose a product, then click on the model where it is worn</p>
        {canEdit && (
          <select className={`${inputCls} mb-3`} value={pinProduct} onChange={(e) => setPinProduct(e.target.value)}>
            <option value="">Choose a product to pin…</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <div className="flex gap-4">
          <div
            className={`relative w-40 shrink-0 select-none rounded-lg bg-slate-100 ${pinProduct ? 'cursor-crosshair ring-2 ring-indigo-500' : ''}`}
            style={{ aspectRatio: String(look.imageAspect) }}
            onClick={onImageClick}
          >
            <img src={look.imageUrl} alt={look.title} draggable={false} className="h-full w-full object-contain" />
            {pins.map((pin, n) => (
              <span
                key={n}
                className="absolute grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-[10px] font-bold text-slate-900 shadow"
                style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
              >
                {n + 1}
              </span>
            ))}
          </div>
          <ol className="min-w-0 flex-1 space-y-1.5 text-sm">
            {pins.map((pin, n) => {
              const product = byId.get(pin.productId);
              return (
                <li key={n} className="flex items-center gap-2">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-900 text-[10px] font-bold text-white">{n + 1}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {product?.name ?? 'Product no longer exists'}
                    {product && product.stock <= 0 && <span className="ml-1 text-xs font-bold text-amber-600">sold out</span>}
                  </span>
                  {canEdit && <button className="text-slate-400 hover:text-rose-600" onClick={() => setPins(pins.filter((_, j) => j !== n))} aria-label="Remove pin"><X className="h-4 w-4" /></button>}
                </li>
              );
            })}
            {pins.length === 0 && <li className="text-slate-400">No pins yet.</li>}
          </ol>
        </div>
        {canEdit && (
          <button className={`${btnPrimary} mt-3`} disabled={busy} onClick={() => run('Pins saved to the draft', () => adminApi.storefront.savePins(look.id, pins))}>
            Save pins
          </button>
        )}
      </div>
    </fieldset>
  );
}
