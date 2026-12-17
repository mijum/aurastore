import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ImageIcon, Plus, Trash2 } from 'lucide-react';
import { adminApi } from '../../services/api';
import {
  SECTION_FIELDS,
  SECTION_LABELS,
  type HookType,
  type SectionSettings,
  type SettingField,
  type StorefrontItem,
  type StorefrontSection,
  type ViewRole,
} from '../../../shared/storefront';
import type { Product } from '../../types';
import { btnGhost, btnPrimary, inputCls, labelCls, useStudio } from './StudioContext';

const numberCls = 'w-[4.5rem] shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm tabular-nums outline-none focus:border-indigo-500';
import { LookBuilder } from './LookBuilder';

/** One section: its anchor and schedule, its settings, and its pieces (or looks). */
export function SectionPanel({ section, onPickProduct }: { section: StorefrontSection; onPickProduct: (productId: string) => void }) {
  const { canEdit, busy, run } = useStudio();
  const [slug, setSlug] = useState(section.slug);
  const [startsAt, setStartsAt] = useState(toLocal(section.startsAt));
  const [endsAt, setEndsAt] = useState(toLocal(section.endsAt));
  const [settings, setSettings] = useState<SectionSettings>(section.settings);

  const save = () =>
    run('Section saved to the draft', () =>
      adminApi.storefront.updateSection(section.id, { slug, startsAt: fromLocal(startsAt), endsAt: fromLocal(endsAt), settings }),
    );

  const groups = ['Copy', 'Behaviour', 'Motion', 'Mobile'] as const;
  return (
    <div className="space-y-4">
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-black">{SECTION_LABELS[section.type]}</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2">
            <span className={labelCls}>Anchor (for links like /#{slug})</span>
            <input className={inputCls} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
          </label>
          <label>
            <span className={labelCls}>Show from (optional)</span>
            <input type="datetime-local" className={inputCls} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </label>
          <label>
            <span className={labelCls}>Show until (optional)</span>
            <input type="datetime-local" className={inputCls} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </label>
        </div>

        {groups.map((group) => {
          const fields = SECTION_FIELDS[section.type].filter((f) => f.group === group);
          if (!fields.length) return null;
          return (
            <div key={group} className="space-y-3 border-t border-slate-100 pt-3">
              <p className="text-xs font-black uppercase tracking-wider text-slate-400">{group}</p>
              <div className="grid grid-cols-2 gap-3">
                {fields.map((field) => (
                  <SettingInput key={field.key} field={field} value={settings[field.key]} onChange={(value) => setSettings({ ...settings, [field.key]: value })} />
                ))}
              </div>
            </div>
          );
        })}

        {canEdit && (
          <button className={btnPrimary} disabled={busy} onClick={save}>
            Save to draft
          </button>
        )}
      </fieldset>

      {section.type === 'RUNWAY_LOOKS' && <LookBuilder section={section} />}
      {(section.type === 'CURVED_HERO_RAIL' || section.type === 'STRAIGHT_RAIL' || section.type === 'ORBIT') && <ItemCalibrator section={section} onPickProduct={onPickProduct} />}
    </div>
  );
}

function SettingInput({ field, value, onChange }: { field: SettingField; value: SectionSettings[string]; onChange: (value: SectionSettings[string]) => void }) {
  if (field.kind === 'toggle') {
    return (
      <label className="col-span-2 flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {field.label}
      </label>
    );
  }
  if (field.kind === 'select') {
    return (
      <label>
        <span className={labelCls}>{field.label}</span>
        <select className={inputCls} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {field.options!.map((o) => (
            <option key={o} value={o}>{OPTION_LABELS[o] ?? o}</option>
          ))}
        </select>
      </label>
    );
  }
  if (field.kind === 'number') {
    return (
      <label>
        <span className={labelCls}>{field.label}</span>
        <div className="flex items-center gap-2">
          <input type="range" className="min-w-0 flex-1 accent-indigo-600" min={field.min} max={field.max} step={field.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
          <input type="number" className={numberCls} min={field.min} max={field.max} step={field.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
        </div>
      </label>
    );
  }
  return (
    <label className="col-span-2">
      <span className={labelCls}>{field.label}</span>
      <input className={inputCls} value={String(value)} maxLength={200} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const OPTION_LABELS: Record<string, string> = {
  turn: 'Turn to face you',
  none: 'Nothing',
  stage: 'Open the 3D view',
  product_page: 'Go to the product page',
  apparel: 'Clothes (tall hangers)',
  bags: 'Bags and accessories',
  white: 'White',
  mist: 'Mist grey',
};

/* ---------------- Item calibrator ---------------- */

const HOOKS: { value: HookType; label: string }[] = [
  { value: 'HANGER', label: 'Hanger' },
  { value: 'CLIP', label: 'Clip bar' },
  { value: 'RING', label: 'Ring hook' },
  { value: 'NONE', label: 'No hook' },
];
const VIEWS: ViewRole[] = ['FRONT', 'SIDE', 'BACK'];

const newItem = (product: Product, type: StorefrontSection['type']): StorefrontItem => ({
  productId: product.id,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  hookType: type === 'ORBIT' ? 'NONE' : type === 'CURVED_HERO_RAIL' ? 'HANGER' : product.category !== 'Clothing' ? 'RING' : /trouser|pant|jean|chino|short/i.test(product.slug) ? 'CLIP' : 'HANGER',
  tagAngleDeg: null,
  showPriceTag: true,
  restViewRole: 'SIDE',
  hoverViewRole: 'FRONT',
});

function ItemCalibrator({ section, onPickProduct }: { section: StorefrontSection; onPickProduct: (productId: string) => void }) {
  const { products, canEdit, busy, run } = useStudio();
  const [items, setItems] = useState<StorefrontItem[]>(section.items);
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState('');
  const byId = new Map(products.map((p) => [p.id, p]));
  const isOrbit = section.type === 'ORBIT';

  const patch = (i: number, change: Partial<StorefrontItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...change } : it)));
  const move = (i: number, to: number) => {
    if (to < 0 || to >= items.length) return;
    const next = [...items];
    const [it] = next.splice(i, 1);
    next.splice(to, 0, it);
    setItems(next);
    setOpen(to);
  };

  return (
    <fieldset disabled={!canEdit} className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between">
        <h3 className="font-black">Pieces</h3>
        <p className="text-xs text-slate-400">Sold-out and unpublished products are hidden on the store.</p>
      </div>

      <ul className="space-y-2">
        {items.map((item, i) => {
          const product = byId.get(item.productId);
          const views = product?.views ?? {};
          return (
            <li key={`${item.productId}-${i}`} className="rounded-xl border border-slate-200">
              <div className="flex items-center gap-2 p-2">
                <img src={views.FRONT?.url ?? product?.images[0]} alt="" className="h-10 w-10 rounded bg-slate-50 object-contain" />
                <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === i ? null : i)}>
                  <span className="block truncate text-sm font-bold">{product?.name ?? 'Product no longer exists'}</span>
                  <span className="block text-xs text-slate-400">
                    {product && product.stock <= 0 ? 'Sold out (hidden) · ' : ''}
                    {item.scale !== 1 || item.offsetX || item.offsetY || item.rotationDeg ? 'Adjusted' : 'As drawn'}
                  </span>
                </button>
                {product && (
                  <button type="button" className="p-1 text-slate-400 hover:text-indigo-700" onClick={() => onPickProduct(product.id)} title="Change its photos" aria-label={`Change the photos of ${product.name}`}>
                    <ImageIcon className="h-4 w-4" />
                  </button>
                )}
                <button className="p-1 text-slate-400 hover:text-slate-900" onClick={() => move(i, i - 1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
                <button className="p-1 text-slate-400 hover:text-slate-900" onClick={() => move(i, i + 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
                <button className="p-1 text-slate-400 hover:text-rose-600" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
              </div>

              {open === i && (
                <div className="grid grid-cols-2 gap-3 border-t border-slate-100 p-3">
                  <Slider label="Size" min={0.2} max={3} step={0.05} value={item.scale} onChange={(scale) => patch(i, { scale })} />
                  <Slider label="Rotate (deg)" min={-180} max={180} step={1} value={item.rotationDeg} onChange={(rotationDeg) => patch(i, { rotationDeg })} />
                  <Slider label="Move left / right (px)" min={-400} max={400} step={1} value={item.offsetX} onChange={(offsetX) => patch(i, { offsetX })} />
                  <Slider label="Move up / down (px)" min={-400} max={400} step={1} value={item.offsetY} onChange={(offsetY) => patch(i, { offsetY })} />
                  {!isOrbit && (
                    <>
                      <label>
                        <span className={labelCls}>Hangs from</span>
                        <select className={inputCls} value={item.hookType} onChange={(e) => patch(i, { hookType: e.target.value as HookType })}>
                          {HOOKS.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
                        </select>
                      </label>
                      <label className="flex items-end gap-2 pb-2 text-sm font-bold">
                        <input type="checkbox" checked={item.showPriceTag} onChange={(e) => patch(i, { showPriceTag: e.target.checked })} /> Price tag
                      </label>
                      <label className="col-span-2">
                        <span className={labelCls}>Tag angle</span>
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1 text-xs font-bold text-slate-500">
                            <input type="checkbox" checked={item.tagAngleDeg === null} onChange={(e) => patch(i, { tagAngleDeg: e.target.checked ? null : 0 })} /> Auto
                          </label>
                          <input type="range" className="min-w-0 flex-1 accent-indigo-600" min={-45} max={45} step={1} disabled={item.tagAngleDeg === null} value={item.tagAngleDeg ?? 0} onChange={(e) => patch(i, { tagAngleDeg: Number(e.target.value) })} />
                          <span className="w-10 text-right text-xs tabular-nums">{item.tagAngleDeg ?? 'auto'}</span>
                        </div>
                      </label>
                    </>
                  )}
                  {(section.type === 'STRAIGHT_RAIL' || section.type === 'CURVED_HERO_RAIL') && (
                    <>
                      <ViewSelect label="View at rest" value={item.restViewRole} views={views} onChange={(restViewRole) => patch(i, { restViewRole })} />
                      <ViewSelect label="View on hover" value={item.hoverViewRole} views={views} onChange={(hoverViewRole) => patch(i, { hoverViewRole })} />
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {canEdit && (
        <div className="flex gap-2">
          <select className={inputCls} value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Product to add">
            <option value="">Add a product…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}{items.some((it) => it.productId === p.id) ? ' (already here)' : ''}</option>
            ))}
          </select>
          <button
            className={btnGhost}
            disabled={!adding || items.length >= 40}
            onClick={() => {
              const product = byId.get(adding);
              if (product) setItems([...items, newItem(product, section.type)]);
              setAdding('');
            }}
          >
            <Plus className="h-4 w-4" /> Add
          </button>
        </div>
      )}
      {canEdit && (
        <button className={btnPrimary} disabled={busy} onClick={() => run('Pieces saved to the draft', () => adminApi.storefront.saveItems(section.id, items))}>
          Save pieces to draft
        </button>
      )}
    </fieldset>
  );
}

function Slider({ label, min, max, step, value, onChange }: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label>
      <span className={labelCls}>{label}</span>
      <div className="flex items-center gap-2">
        <input type="range" className="min-w-0 flex-1 accent-indigo-600" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="w-10 text-right text-xs tabular-nums">{value}</span>
      </div>
    </label>
  );
}

/** A view with no photo yet still works: the rail uses the front instead (a side view turns it away). */
function ViewSelect({ label, value, views, onChange }: { label: string; value: ViewRole; views: NonNullable<Product['views']>; onChange: (v: ViewRole) => void }) {
  return (
    <label>
      <span className={labelCls}>{label}</span>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value as ViewRole)}>
        {VIEWS.map((v) => (
          <option key={v} value={v}>
            {v.charAt(0) + v.slice(1).toLowerCase()}
            {v !== 'FRONT' && !views[v] ? ' (no photo yet: uses the front)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/** <input type="datetime-local"> works in local time without a zone; the API takes ISO dates. */
const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocal = (local: string) => (local ? new Date(local).toISOString() : null);
