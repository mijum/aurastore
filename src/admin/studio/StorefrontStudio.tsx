import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2, Copy, Eye, EyeOff, GripVertical, History, ImageIcon, LayoutTemplate, Loader2, Monitor, Plus, RotateCcw, Settings2, Smartphone, Trash2, Upload, X,
} from 'lucide-react';
import { adminApi } from '../../services/api';
import { Link } from 'react-router-dom';
import { PREVIEW_PICK_MESSAGE, SECTION_LABELS, SECTION_TYPES, isSectionLive, type SectionType, type StoreChrome, type StorefrontSection } from '../../../shared/storefront';
import { formatBDT } from '../../utils/formatters';
import { StudioProvider, btnDanger, btnGhost, btnPrimary, errorText, inputCls, labelCls, useStudio } from './StudioContext';
import { SectionPanel } from './SectionPanel';
import { MediaStudio, ProductViewsEditor } from './MediaStudio';

/** Admin › Storefront Studio: compose the homepage, preview the draft, publish or roll back. */
export function StorefrontStudioPage() {
  return (
    <StudioProvider>
      <Studio />
    </StudioProvider>
  );
}

type Selection = { kind: 'section'; id: string } | { kind: 'chrome' } | { kind: 'product'; productId: string; sectionSlug: string | null } | null;

function Studio() {
  const { state, canEdit, busy, notice, run } = useStudio();
  const [tab, setTab] = useState<'page' | 'media'>('page');
  const [selection, setSelection] = useState<Selection>(null);
  const [width, setWidth] = useState<1440 | 390>(1440);
  const [historyOpen, setHistoryOpen] = useState(false);

  // A product clicked in the preview opens its panel.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== PREVIEW_PICK_MESSAGE || typeof event.data.productId !== 'string') return;
      setSelection({ kind: 'product', productId: event.data.productId, sectionSlug: typeof event.data.sectionSlug === 'string' ? event.data.sectionSlug : null });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!state) {
    return (
      <div className="grid min-h-[50vh] place-items-center text-sm text-slate-500">
        {notice?.tone === 'error' ? notice.text : <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />}
      </div>
    );
  }

  const selected = selection?.kind === 'section' ? state.draft.sections.find((s) => s.id === selection.id) : undefined;

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex rounded-lg bg-slate-100 p-1 text-sm font-bold">
          {([['page', 'Page', LayoutTemplate], ['media', 'Product media', ImageIcon]] as const).map(([key, label, Icon]) => (
            <button key={key} onClick={() => setTab(key)} className={`flex items-center gap-2 rounded-md px-3 py-1.5 ${tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}>
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        <span className={`rounded-full px-3 py-1 text-xs font-bold ${state.hasUnpublishedChanges ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
          {state.hasUnpublishedChanges ? 'Draft has unpublished changes' : 'Draft matches the live store'}
        </span>
        {!canEdit && <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">View only (manager)</span>}

        <p className={`min-w-0 flex-1 truncate text-sm ${notice?.tone === 'error' ? 'font-bold text-rose-700' : 'text-slate-500'}`} role="status">
          {notice?.tone === 'busy' && <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" />}
          {notice?.tone === 'ok' && <CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5 text-emerald-600" />}
          {notice?.text ?? (state.publishedAt ? `Live version published ${new Date(state.publishedAt).toLocaleString()}` : 'Nothing published yet')}
        </p>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 p-0.5" aria-label="Preview width">
            <button onClick={() => setWidth(1440)} className={`rounded-md p-1.5 ${width === 1440 ? 'bg-slate-900 text-white' : 'text-slate-500'}`} title="Desktop, 1440 px">
              <Monitor className="h-4 w-4" />
            </button>
            <button onClick={() => setWidth(390)} className={`rounded-md p-1.5 ${width === 390 ? 'bg-slate-900 text-white' : 'text-slate-500'}`} title="Phone, 390 px">
              <Smartphone className="h-4 w-4" />
            </button>
          </div>
          <button className={btnGhost} onClick={() => setHistoryOpen(true)}>
            <History className="h-4 w-4" /> History
          </button>
          {canEdit && (
            <>
              <button
                className={btnGhost}
                disabled={busy || !state.hasUnpublishedChanges || !state.liveSnapshotId}
                onClick={() => window.confirm('Discard every change since the last publish?') && run('Draft changes discarded', adminApi.storefront.discard)}
              >
                <RotateCcw className="h-4 w-4" /> Discard
              </button>
              <button className={btnPrimary} disabled={busy || !state.hasUnpublishedChanges} onClick={() => run('Published. Shoppers now see this version.', adminApi.storefront.publish)}>
                <Upload className="h-4 w-4" /> Publish
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'media' ? (
        <MediaStudio />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            {selection ? (
              <>
                <button className="text-sm font-bold text-indigo-700 hover:text-indigo-900" onClick={() => setSelection(null)}>
                  ← All sections
                </button>
                {selection.kind === 'chrome' && <ChromeEditor />}
                {selected && <SectionPanel key={selected.id} section={selected} onPickProduct={(productId) => setSelection({ kind: 'product', productId, sectionSlug: selected.slug })} />}
                {selection.kind === 'product' && (
                  <ProductPanel
                    key={selection.productId}
                    productId={selection.productId}
                    section={state.draft.sections.find((s) => s.slug === selection.sectionSlug)}
                    onOpenSection={(id) => setSelection({ kind: 'section', id })}
                  />
                )}
              </>
            ) : (
              <PageComposer onSelect={setSelection} />
            )}
          </div>
          <Preview width={width} />
        </div>
      )}

      {historyOpen && <HistoryDialog onClose={() => setHistoryOpen(false)} />}
    </div>
  );
}

/* ---------------- Page composer ---------------- */

function PageComposer({ onSelect }: { onSelect: (s: Selection) => void }) {
  const { state, canEdit, busy, run } = useStudio();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [newType, setNewType] = useState<SectionType>('STRAIGHT_RAIL');
  const sections = state!.draft.sections;

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= sections.length) return;
    const ids = sections.map((s) => s.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    void run('Order saved to the draft', () => adminApi.storefront.reorder(ids));
  };

  return (
    <div className="space-y-3">
      <p className="rounded-xl bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-900">Click any product in the preview to change its photos (front, side and back).</p>
      <button
        onClick={() => onSelect({ kind: 'chrome' })}
        className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left text-sm font-bold text-slate-800 hover:border-slate-300"
      >
        <Settings2 className="h-4 w-4" /> Store settings
        <span className="ml-auto text-xs font-medium text-slate-400">Bar, header, cursor</span>
      </button>

      <ol className="space-y-2" aria-label="Homepage sections, top to bottom">
        {sections.map((section, i) => {
          const live = isSectionLive(section);
          return (
            <li
              key={section.id}
              draggable={canEdit && !busy}
              onDragStart={(e) => {
                setDragIndex(i);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (dragIndex === null) return;
                e.preventDefault();
                setOverIndex(i);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null) move(dragIndex, i);
                setDragIndex(null);
                setOverIndex(null);
              }}
              className={`group rounded-xl border bg-white p-2.5 transition border-slate-200 ${
                overIndex === i && dragIndex !== i ? 'border-indigo-400 bg-indigo-50' : ''
              } ${dragIndex === i ? 'opacity-50' : ''}`}
            >
              <div className="flex items-center gap-2">
                {canEdit && <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300" aria-hidden="true" />}
                <button className="min-w-0 flex-1 text-left" onClick={() => onSelect({ kind: 'section', id: section.id })}>
                  <span className={`block truncate text-sm font-bold ${live ? 'text-slate-900' : 'text-slate-400'}`}>
                    {SECTION_LABELS[section.type]}
                    {typeof section.settings.eyebrow === 'string' && section.settings.eyebrow && <span className="font-medium text-slate-500">: {section.settings.eyebrow}</span>}
                  </span>
                  <span className="block truncate text-xs text-slate-400">
                    #{section.slug}
                    {!section.isActive ? ' · hidden' : !live ? ' · scheduled' : ''}
                    {section.settings.mobileHidden ? ' · desktop only' : ''}
                  </span>
                </button>
                {canEdit && (
                  <div className="flex items-center">
                    <button className="rounded p-1 text-slate-400 hover:text-slate-900 disabled:opacity-30" disabled={busy || i === 0} onClick={() => move(i, i - 1)} aria-label="Move up">↑</button>
                    <button className="rounded p-1 text-slate-400 hover:text-slate-900 disabled:opacity-30" disabled={busy || i === sections.length - 1} onClick={() => move(i, i + 1)} aria-label="Move down">↓</button>
                    <button
                      className="rounded p-1 text-slate-400 hover:text-slate-900"
                      disabled={busy}
                      title={section.isActive ? 'Hide' : 'Show'}
                      onClick={() => run(section.isActive ? 'Section hidden in the draft' : 'Section shown in the draft', () => adminApi.storefront.updateSection(section.id, { isActive: !section.isActive }))}
                    >
                      {section.isActive ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </button>
                    <button className="rounded p-1 text-slate-400 hover:text-slate-900" disabled={busy} title="Duplicate" onClick={() => run('Section duplicated (hidden until you show it)', () => adminApi.storefront.duplicateSection(section.id))}>
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      className="rounded p-1 text-slate-400 hover:text-rose-600"
                      disabled={busy}
                      title="Delete"
                      onClick={async () => {
                        if (!window.confirm(`Delete the ${SECTION_LABELS[section.type]} section (#${section.slug}) from the draft?`)) return;
                        await run('Section deleted from the draft', () => adminApi.storefront.deleteSection(section.id));
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {canEdit && (
        <div className="flex gap-2">
          <select className={inputCls} value={newType} onChange={(e) => setNewType(e.target.value as SectionType)} aria-label="Section type">
            {SECTION_TYPES.map((type) => (
              <option key={type} value={type}>{SECTION_LABELS[type]}</option>
            ))}
          </select>
          <button
            className={btnGhost}
            disabled={busy}
            onClick={async () => {
              const next = await run('Section added to the draft', () => adminApi.storefront.addSection(newType));
              const added = next?.draft.sections[next.draft.sections.length - 1];
              if (added) onSelect({ kind: 'section', id: added.id });
            }}
          >
            <Plus className="h-4 w-4" /> Add
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- One product: its homepage photos and where it sits ---------------- */

function ProductPanel({ productId, section, onOpenSection }: { productId: string; section?: StorefrontSection; onOpenSection: (id: string) => void }) {
  const { products } = useStudio();
  const product = products.find((p) => p.id === productId);
  if (!product) return <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500">This product no longer exists.</p>;
  const inSection = section && (section.items.some((i) => i.productId === productId) || section.looks.some((l) => l.pins.some((p) => p.productId === productId)));

  return (
    <div className="space-y-4">
      <div className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <img src={product.views?.FRONT?.url ?? product.images[0]} alt="" className="h-20 w-16 shrink-0 rounded-lg bg-slate-50 object-contain" />
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg font-black leading-tight">{product.name}</h2>
          <p className="text-sm text-slate-500">
            {formatBDT(product.discountPrice ?? product.price)} · {product.stock > 0 ? `${product.stock} in stock` : 'Sold out: hidden on the homepage'}
          </p>
          <Link to={`/admin/products/${product.id}/edit`} className="inline-block text-sm font-bold text-indigo-700 hover:text-indigo-900">
            Edit name, price and shop photos →
          </Link>
        </div>
      </div>

      {inSection && (
        <button className={`${btnGhost} w-full`} onClick={() => onOpenSection(section.id)}>
          {section.type === 'RUNWAY_LOOKS' ? 'Edit its pin in Try the Look' : `Adjust its size and position in ${SECTION_LABELS[section.type]}`}
        </button>
      )}

      <div className="space-y-2">
        <h3 className="font-black">Homepage photos</h3>
        <p className="text-xs text-slate-500">Rails, the orbit and the 3D view use these transparent cut-outs. Choose a photo to replace one or add a missing view; the background can be removed for you. Photos go live as soon as you save them.</p>
        <ProductViewsEditor productId={productId} compact />
      </div>
    </div>
  );
}

/* ---------------- Store settings: announcement bar, header links, cursor ---------------- */

function ChromeEditor() {
  const { state, canEdit, busy, run } = useStudio();
  const [chrome, setChrome] = useState<StoreChrome>(state!.draft.chrome);
  const a = chrome.announcement;
  const setA = (patch: Partial<StoreChrome['announcement']>) => setChrome({ ...chrome, announcement: { ...a, ...patch } });

  return (
    <fieldset disabled={!canEdit} className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-black">Store settings</h2>

      <section className="space-y-3">
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={a.enabled} onChange={(e) => setA({ enabled: e.target.checked })} /> Show the announcement bar
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2"><span className={labelCls}>Text</span><input className={inputCls} value={a.text} onChange={(e) => setA({ text: e.target.value })} /></label>
          <label><span className={labelCls}>Code (click to copy)</span><input className={inputCls} value={a.code} onChange={(e) => setA({ code: e.target.value })} /></label>
          <label><span className={labelCls}>Second line</span><input className={inputCls} value={a.secondary} onChange={(e) => setA({ secondary: e.target.value })} /></label>
          <label><span className={labelCls}>Link text</span><input className={inputCls} value={a.linkLabel} onChange={(e) => setA({ linkLabel: e.target.value })} /></label>
          <label><span className={labelCls}>Link</span><input className={inputCls} value={a.linkHref} onChange={(e) => setA({ linkHref: e.target.value })} /></label>
        </div>
      </section>

      <section className="space-y-2">
        <p className={labelCls}>Header links (site paths such as /shop or /#runway)</p>
        {chrome.navLinks.map((link, i) => (
          <div key={i} className="flex gap-2">
            <input className={inputCls} value={link.label} aria-label="Link text" onChange={(e) => setChrome({ ...chrome, navLinks: chrome.navLinks.map((l, j) => (j === i ? { ...l, label: e.target.value } : l)) })} />
            <input className={inputCls} value={link.href} aria-label="Link path" onChange={(e) => setChrome({ ...chrome, navLinks: chrome.navLinks.map((l, j) => (j === i ? { ...l, href: e.target.value } : l)) })} />
            <button className="px-1 text-slate-400 hover:text-rose-600" aria-label="Remove link" onClick={() => setChrome({ ...chrome, navLinks: chrome.navLinks.filter((_, j) => j !== i) })}><X className="h-4 w-4" /></button>
          </div>
        ))}
        {chrome.navLinks.length < 10 && (
          <button className={btnGhost} onClick={() => setChrome({ ...chrome, navLinks: [...chrome.navLinks, { label: 'New link', href: '/' }] })}><Plus className="h-4 w-4" /> Add link</button>
        )}
      </section>

      <label className="block">
        <span className={labelCls}>Cursor over the orbit wheel</span>
        <select className={inputCls} value={chrome.cursor} onChange={(e) => setChrome({ ...chrome, cursor: e.target.value as StoreChrome['cursor'] })}>
          <option value="ring">Ring</option>
          <option value="default">Browser default</option>
        </select>
      </label>

      {canEdit && (
        <button className={btnPrimary} disabled={busy} onClick={() => run('Store settings saved to the draft', () => adminApi.storefront.saveChrome(chrome))}>
          Save to draft
        </button>
      )}
    </fieldset>
  );
}

/* ---------------- Live preview of the draft ---------------- */

function Preview({ width }: { width: 1440 | 390 }) {
  const { previewRef } = useStudio();
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 800, h: 700 });

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The page is laid out at the chosen width, then scaled to fit the panel.
  const scale = Math.min(1, box.w / width);
  return (
    <div ref={boxRef} className="sticky top-24 h-[calc(100vh-12rem)] min-h-[420px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 shadow-sm">
      <iframe
        ref={previewRef}
        title="Draft preview"
        src="/?preview=draft"
        className="block origin-top-left bg-white"
        style={{ width, height: box.h / scale, transform: `scale(${scale})`, marginLeft: width * scale < box.w ? (box.w - width * scale) / 2 : 0 }}
      />
    </div>
  );
}

/* ---------------- History and rollback ---------------- */

function HistoryDialog({ onClose }: { onClose: () => void }) {
  const { canEdit, busy, run } = useStudio();
  const [versions, setVersions] = useState<Awaited<ReturnType<typeof adminApi.storefront.snapshots>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi.storefront.snapshots().then(setVersions, (e) => setError(errorText(e)));
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Published versions">
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-black">Published versions</h2>
          <button onClick={onClose} aria-label="Close"><X className="h-5 w-5 text-slate-500" /></button>
        </div>
        <p className="mb-3 text-sm text-slate-500">The last 10 versions are kept. Rolling back makes that version live again and loads it into the draft.</p>
        {error && <p className="text-sm font-bold text-rose-700">{error}</p>}
        {!versions && !error && <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />}
        <ul className="divide-y divide-slate-100">
          {versions?.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-2.5 text-sm">
              <div className="flex-1">
                <p className="font-bold">{new Date(v.createdAt).toLocaleString()}</p>
                <p className="text-xs text-slate-500">by {v.createdBy}</p>
              </div>
              {v.isLive ? (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">Live</span>
              ) : (
                canEdit && (
                  <button
                    className={btnDanger}
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm('Make this version live again? Unpublished draft changes will be replaced.')) return;
                      if (await run('Rolled back. This version is live again.', () => adminApi.storefront.restore(v.id))) onClose();
                    }}
                  >
                    Roll back
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
