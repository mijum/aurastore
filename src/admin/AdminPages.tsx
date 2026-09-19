import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, BadgeDollarSign, Box, Boxes, Calendar, CheckCircle2, Copy, Download, Edit3, Eye, ImagePlus, Loader2, Mail, PackageCheck, Phone, Plus, RefreshCw, Save, Search, ShoppingBag, Trash2, Truck, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { adminApi } from '../services/api';
import { formatBDT } from '../utils/formatters';
import { PageTitle } from './AdminLayout';
import type { ShippingSettings } from '../types';
import { DEFAULT_SHIPPING_SETTINGS } from '../data/products';

const card = 'bg-white border border-slate-200 rounded-2xl shadow-sm';
const input = 'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10';
const button = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition disabled:opacity-50';
const date = (value?: string) => value ? new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium' }).format(new Date(value)) : '—';

function useLoad<T>(loader: () => Promise<T>, deps: React.DependencyList = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); setError(''); try { setData(await loader()); } catch (err) { setError(err instanceof Error ? err.message : 'Request failed'); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, deps);
  return { data, error, loading, reload: load, setData };
}

function Loading() { return <div className={`${card} p-16 grid place-items-center`}><Loader2 className="w-8 h-8 text-indigo-600 animate-spin" /></div>; }
function ErrorBox({ message, retry }: { message: string; retry: () => void }) { return <div className={`${card} p-8 text-center`}><AlertTriangle className="w-10 h-10 mx-auto text-rose-500" /><p className="mt-3 font-bold">{message}</p><button onClick={retry} className={`${button} bg-slate-900 text-white mt-4`}><RefreshCw className="w-4 h-4" />Try again</button></div>; }
function Status({ value }: { value: string }) { const good = ['ACTIVE', 'DELIVERED', 'PAID', 'CONFIRMED'].includes(value); const bad = ['ARCHIVED', 'CANCELLED', 'REFUNDED', 'OUT_OF_STOCK'].includes(value); return <span className={`inline-flex px-2.5 py-1 rounded-full text-[10px] font-black tracking-wide ${good ? 'bg-emerald-100 text-emerald-700' : bad ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>{value.replace(/_/g, ' ')}</span>; }
function Empty({ text }: { text: string }) { return <div className="p-12 text-center text-sm text-slate-400">{text}</div>; }

export function DashboardPage() {
  const { data, error, loading, reload } = useLoad(() => adminApi.dashboard(), []);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorBox message={error} retry={reload} />;
  const stats = [
    ['Revenue', formatBDT(data.stats.totalRevenue), BadgeDollarSign, 'bg-emerald-50 text-emerald-600 border border-emerald-100', 'Gross sales'],
    ['Orders', data.stats.totalOrders, ShoppingBag, 'bg-indigo-50 text-indigo-600 border border-indigo-100', 'All orders'],
    ['Customers', data.stats.totalCustomers, Users, 'bg-sky-50 text-sky-600 border border-sky-100', 'Profiles'],
    ['Products', data.stats.totalProducts, Boxes, 'bg-violet-50 text-violet-600 border border-violet-100', 'Active catalog'],
  ];
  return <><PageTitle title="Store overview" description="Live performance, fulfilment, and inventory signals from your database." action={<button onClick={reload} className={`${button} bg-white border border-slate-200 hover:bg-slate-50 text-slate-700`}><RefreshCw className="w-4 h-4" />Refresh</button>} />
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">{stats.map(([label, value, Icon, color, sub]: any) => (
      <div className={`${card} p-5 hover:shadow-md transition-all`} key={label}>
        <div className="flex items-center justify-between">
          <span className={`w-11 h-11 flex items-center justify-center rounded-xl font-bold ${color}`}>
            <Icon className="w-5 h-5" />
          </span>
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100">{sub}</span>
        </div>
        <p className="text-2xl font-black text-slate-900 mt-4 tracking-tight">{value}</p>
        <p className="text-xs font-semibold text-slate-500 mt-0.5">{label}</p>
      </div>
    ))}</div>
    <div className="grid xl:grid-cols-3 gap-5 mt-5"><section className={`${card} xl:col-span-2 overflow-hidden`}><div className="p-5 border-b border-slate-100 flex justify-between"><h3 className="font-black">Recent orders</h3><Link to="/admin/orders" className="text-xs font-bold text-indigo-600">View all</Link></div>{data.recentOrders.length ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-[10px] uppercase tracking-wider text-slate-400 bg-slate-50"><tr><th className="p-4">Order</th><th>Customer</th><th>Status</th><th>Total</th></tr></thead><tbody>{data.recentOrders.map((order: any) => <tr className="border-t border-slate-100" key={order.id}><td className="p-4"><Link className="font-bold text-indigo-600" to={`/admin/orders/${order.id}`}>{order.orderNumber}</Link><p className="text-[10px] text-slate-400">{date(order.createdAt)}</p></td><td>{order.customerName}</td><td><Status value={order.status} /></td><td className="font-bold">{formatBDT(order.total)}</td></tr>)}</tbody></table></div> : <Empty text="No orders yet" />}</section>
    <section className={`${card} overflow-hidden`}><div className="p-5 border-b border-slate-100"><h3 className="font-black">Inventory alerts</h3><p className="text-xs text-slate-400 mt-1">{data.stats.lowStockProducts} low · {data.stats.outOfStockProducts} out</p></div>{data.lowStock.length ? <div className="divide-y divide-slate-100">{data.lowStock.map((item: any) => <div className="p-4 flex items-center justify-between" key={item.id}><div><p className="text-sm font-bold">{item.product.name}</p><p className="text-[10px] text-slate-400">{item.product.sku}</p></div><span className={`text-xs font-black ${item.availableQuantity <= 0 ? 'text-rose-600' : 'text-amber-600'}`}>{item.availableQuantity} left</span></div>)}</div> : <Empty text="Stock levels look healthy" />}</section></div>
    <section className={`${card} mt-5 overflow-hidden`}><div className="p-5 border-b border-slate-100"><h3 className="font-black">Top selling products</h3><p className="text-xs text-slate-400 mt-1">Calculated from historical order items</p></div>{data.topProducts.length ? <div className="grid sm:grid-cols-2 xl:grid-cols-3 divide-y sm:divide-y-0">{data.topProducts.map((product: any, index: number) => <div className="p-5 flex items-center gap-4" key={`${product.productId}-${index}`}><span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 grid place-items-center font-black">{index + 1}</span><img src={product.productImage} className="w-12 h-12 rounded-xl object-cover bg-slate-100" /><div className="min-w-0"><p className="text-sm font-bold truncate">{product.productName}</p><p className="text-xs text-slate-400">{product.quantity} sold · {formatBDT(product.revenue)}</p></div></div>)}</div> : <Empty text="Top products will appear after orders are placed" />}</section>
  </>;
}

export function ProductsPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [stock, setStock] = useState('');
  const [sort, setSort] = useState('newest');
  const { data: categories } = useLoad(() => adminApi.categories(), []);
  const { data, error, loading, reload } = useLoad(() => adminApi.products({ limit: 100, search, status, categoryId, stock, sort }), [search, status, categoryId, stock, sort]);
  const archive = async (id: string, name: string) => { if (!confirm(`Archive “${name}”? Existing order history will be preserved.`)) return; await adminApi.archiveProduct(id); await reload(); };
  const duplicate = async (id: string) => { await adminApi.duplicateProduct(id); await reload(); };
  return <><PageTitle title="Products" description="Manage the database-backed storefront catalog, pricing, media, and publishing status." action={<Link to="/admin/products/new" className={`${button} bg-indigo-600 text-white`}><Plus className="w-4 h-4" />Add product</Link>} />
    <div className={`${card} p-4 mb-4 grid sm:grid-cols-2 xl:grid-cols-5 gap-3`}><div className="relative xl:col-span-2"><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${input} pl-10`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, SKU, or category…" /></div><select className={input} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">All categories</option>{categories?.map((item: any) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><select className={input} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['ACTIVE','DRAFT','OUT_OF_STOCK','ARCHIVED'].map((item) => <option key={item}>{item}</option>)}</select><div className="flex gap-2"><select className={input} value={stock} onChange={(e) => setStock(e.target.value)}><option value="">Any stock</option><option value="in">In stock</option><option value="out">Out of stock</option></select><select className={input} value={sort} onChange={(e) => setSort(e.target.value)}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="price_asc">Price ↑</option><option value="price_desc">Price ↓</option><option value="name">Name</option></select></div></div>
    {loading ? <Loading /> : error ? <ErrorBox message={error} retry={reload} /> : <div className={`${card} overflow-x-auto`}><table className="w-full text-sm min-w-[850px]"><thead className="bg-slate-50 text-left text-[10px] uppercase tracking-widest text-slate-400"><tr><th className="p-4">Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th className="text-right pr-4">Actions</th></tr></thead><tbody>{data?.items?.map((product: any) => <tr className="border-t border-slate-100 hover:bg-slate-50/50" key={product.id}><td className="p-4"><div className="flex items-center gap-3"><img className="w-12 h-12 rounded-xl object-cover bg-slate-100" src={product.images[0]} /><div><p className="font-bold">{product.name}</p><p className="text-[10px] text-slate-400">/{product.slug}</p></div></div></td><td className="font-mono text-xs">{product.sku}</td><td>{product.category}</td><td><p className="font-bold">{formatBDT(product.discountPrice ?? product.price)}</p>{product.discountPrice && <s className="text-[10px] text-slate-400">{formatBDT(product.price)}</s>}</td><td><span className={product.stock <= product.lowStockThreshold ? 'text-rose-600 font-black' : 'font-bold'}>{product.stock}</span></td><td><Status value={product.status} /></td><td><div className="flex justify-end gap-1"><Link title="Edit" to={`/admin/products/${product.id}/edit`} className="p-2 rounded-lg hover:bg-indigo-50 text-indigo-600"><Edit3 className="w-4 h-4" /></Link><button title="Duplicate" onClick={() => duplicate(product.id)} className="p-2 rounded-lg hover:bg-sky-50 text-sky-600"><Copy className="w-4 h-4" /></button><button title="Archive" onClick={() => archive(product.id, product.name)} className="p-2 rounded-lg hover:bg-rose-50 text-rose-600"><Trash2 className="w-4 h-4" /></button></div></td></tr>)}</tbody></table>{!data?.items?.length && <Empty text="No products match these filters" />}</div>}
  </>;
}

const emptyProduct = { name: '', slug: '', sku: '', categoryId: '', description: '', shortDescription: '', price: 0, compareAtPrice: null as number | null, costPrice: null as number | null, stock: 0, lowStockThreshold: 5, brand: '', status: 'DRAFT', featured: false, isNew: false, isBestSeller: false, details: [] as string[], specifications: {} as Record<string,string>, sizes: [] as string[], colors: [] as Array<{name:string;hex:string}>, tags: [] as string[], images: [] as Array<{url:string;altText?:string;position:number;isPrimary:boolean}> };

export function ProductFormPage() {
  const { id } = useParams(); const editing = Boolean(id); const navigate = useNavigate();
  const [form, setForm] = useState<any>(emptyProduct); const [categories, setCategories] = useState<any[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [imageUrl, setImageUrl] = useState('');
  const [sizeInput, setSizeInput] = useState(''); const [tagInput, setTagInput] = useState(''); const [categoryName, setCategoryName] = useState(''); const [categoryBusy, setCategoryBusy] = useState(false);
  const loadCategories = async () => { try { setCategories(await adminApi.categories()); } catch (err) { setError(err instanceof Error ? err.message : 'Unable to load categories'); } };
  useEffect(() => { void loadCategories(); if (id) adminApi.product(id).then((product) => setForm({ ...emptyProduct, ...product, images: product.imageRecords || product.images.map((url: string, position: number) => ({ url, position, isPrimary: position === 0 })) })).catch((err) => setError(err.message)); }, [id]);
  const field = (key: string, value: unknown) => setForm((current: any) => ({ ...current, [key]: value }));
  const addOption = (key: 'sizes' | 'tags', rawValue: string, clear: () => void) => { const value = rawValue.trim(); if (!value) return; setForm((current: any) => { const values = Array.isArray(current[key]) ? current[key] : []; return values.some((item: string) => item.toLowerCase() === value.toLowerCase()) ? current : { ...current, [key]: [...values, value] }; }); clear(); };
  const removeOption = (key: 'sizes' | 'tags', index: number) => setForm((current: any) => ({ ...current, [key]: current[key].filter((_: string, itemIndex: number) => itemIndex !== index) }));
  const addColor = () => field('colors', [...(Array.isArray(form.colors) ? form.colors : []), { name: 'New color', hex: '#6366f1' }]);
  const updateColor = (index: number, key: 'name' | 'hex', value: string) => field('colors', form.colors.map((color: any, colorIndex: number) => colorIndex === index ? { ...color, [key]: value } : color));
  const removeColor = (index: number) => field('colors', form.colors.filter((_: any, colorIndex: number) => colorIndex !== index));
  const addCategory = async () => { const name = categoryName.trim(); if (!name) return; setCategoryBusy(true); setError(''); try { const created = await adminApi.createCategory({ name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''), description: '', image: null, active: true, parentId: null }); setCategoryName(''); await loadCategories(); field('categoryId', created.id); } catch (err) { setError(err instanceof Error ? err.message : 'Unable to add category'); } finally { setCategoryBusy(false); } };
  const removeCategory = async (category: any) => { if (!confirm(`Delete “${category.name}”? Categories assigned to products cannot be deleted.`)) return; setCategoryBusy(true); setError(''); try { await adminApi.deleteCategory(category.id); if (form.categoryId === category.id) field('categoryId', ''); await loadCategories(); } catch (err) { setError(err instanceof Error ? err.message : 'Unable to delete category'); } finally { setCategoryBusy(false); } };
  const upload = async (files: FileList | null) => { if (!files?.length) return; setBusy(true); try { const records = await adminApi.upload(files); field('images', [...form.images, ...records].map((item, position) => ({ ...item, position, isPrimary: position === 0 }))); } catch (err) { setError(err instanceof Error ? err.message : 'Upload failed'); } finally { setBusy(false); } };
  const addUrl = () => { if (!imageUrl.trim()) return; field('images', [...form.images, { url: imageUrl.trim(), position: form.images.length, isPrimary: form.images.length === 0 }]); setImageUrl(''); };
  const submit = async (event: React.FormEvent) => { event.preventDefault(); setBusy(true); setError(''); const payload = { ...form, details: typeof form.details === 'string' ? form.details.split('\n').filter(Boolean) : form.details, sizes: typeof form.sizes === 'string' ? form.sizes.split(',').map((x: string) => x.trim()).filter(Boolean) : form.sizes, tags: typeof form.tags === 'string' ? form.tags.split(',').map((x: string) => x.trim()).filter(Boolean) : form.tags, images: form.images.map((image: any, position: number) => ({ url: image.url, altText: image.altText || form.name, position, isPrimary: position === 0 })) }; try { editing ? await adminApi.updateProduct(id!, payload) : await adminApi.createProduct(payload); navigate('/admin/products'); } catch (err) { setError(err instanceof Error ? err.message : 'Save failed'); } finally { setBusy(false); } };
  return <form onSubmit={submit}><PageTitle title={editing ? 'Edit product' : 'Add product'} description="Publish complete, validated catalog data to the storefront." breadcrumbs={[{ label: 'Products', href: '/admin/products' }, { label: editing ? 'Edit product' : 'Add product' }]} action={<div className="flex gap-2"><Link to="/admin/products" className={`${button} bg-white border border-slate-200`}><ArrowLeft className="w-4 h-4" />Cancel</Link><button disabled={busy} className={`${button} bg-indigo-600 text-white`}><Save className="w-4 h-4" />{busy ? 'Saving…' : 'Save product'}</button></div>} />{error && <div className="mb-4 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
    <div className="grid xl:grid-cols-3 gap-5"><div className="xl:col-span-2 space-y-5"><section className={`${card} p-5 sm:p-6`}><h3 className="font-black mb-5">Product information</h3><div className="grid sm:grid-cols-2 gap-4"><label className="sm:col-span-2 text-xs font-bold">Name<input required className={`${input} mt-2`} value={form.name} onChange={(e) => { field('name', e.target.value); if (!editing) field('slug', e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')); }} /></label><label className="text-xs font-bold">Slug<input required className={`${input} mt-2`} value={form.slug} onChange={(e) => field('slug', e.target.value)} /></label><label className="text-xs font-bold">SKU<input required className={`${input} mt-2`} value={form.sku} onChange={(e) => field('sku', e.target.value)} /></label><label className="sm:col-span-2 text-xs font-bold">Description<textarea required rows={5} className={`${input} mt-2`} value={form.description} onChange={(e) => field('description', e.target.value)} /></label><label className="sm:col-span-2 text-xs font-bold">Details (one per line)<textarea rows={4} className={`${input} mt-2`} value={Array.isArray(form.details) ? form.details.join('\n') : form.details} onChange={(e) => field('details', e.target.value)} /></label></div></section>
    <section className={`${card} p-5 sm:p-6`}><h3 className="font-black mb-5">Pricing & inventory</h3><div className="grid sm:grid-cols-3 gap-4">{[['price','Selling price'],['compareAtPrice','Compare-at price'],['costPrice','Cost price'],['stock','Stock'],['lowStockThreshold','Low-stock alert']].map(([key,label]) => <label key={key} className="text-xs font-bold">{label}<input type="number" min="0" step={key.includes('Price') || key === 'price' || key === 'costPrice' ? '.01' : '1'} required={key === 'price' || key === 'stock'} className={`${input} mt-2`} value={form[key] ?? ''} onChange={(e) => field(key, e.target.value === '' ? null : Number(e.target.value))} /></label>)}</div></section>
    <section className={`${card} p-5 sm:p-6`}><h3 className="font-black mb-5">Media</h3><div className="flex flex-col sm:flex-row gap-2"><input className={input} value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://… image URL" /><button type="button" onClick={addUrl} className={`${button} bg-slate-900 text-white shrink-0`}>Add URL</button><label className={`${button} bg-indigo-50 text-indigo-700 cursor-pointer shrink-0`}><ImagePlus className="w-4 h-4" />Upload<input type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} /></label></div><div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">{form.images.map((image: any, index: number) => <div className="relative aspect-square rounded-xl overflow-hidden bg-slate-100 group" key={`${image.url}-${index}`}><img src={image.url} className="w-full h-full object-cover" /><button type="button" onClick={() => field('images', form.images.filter((_: any, i: number) => i !== index))} className="absolute top-2 right-2 p-1.5 bg-white rounded-lg text-rose-600 shadow"><Trash2 className="w-3.5 h-3.5" /></button>{index === 0 && <span className="absolute bottom-2 left-2 bg-indigo-600 text-white text-[9px] font-black px-2 py-1 rounded">PRIMARY</span>}</div>)}</div></section></div>
    <aside className="space-y-5">
      <section className={`${card} p-5`}>
        <div className="flex items-center justify-between mb-4"><h3 className="font-black">Organization</h3><Link to="/admin/categories" className="text-[11px] font-bold text-indigo-600 hover:underline">Manage all</Link></div>
        <label className="text-xs font-bold">Category<select required className={`${input} mt-2`} value={form.categoryId} onChange={(e) => field('categoryId', e.target.value)}><option value="">Select category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <div className="flex gap-2 mt-3"><input className={`${input} py-2`} value={categoryName} onChange={(e) => setCategoryName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addCategory(); } }} placeholder="New category" /><button type="button" disabled={categoryBusy || !categoryName.trim()} onClick={() => void addCategory()} className="p-2.5 rounded-xl bg-indigo-600 text-white disabled:opacity-40" title="Add category"><Plus className="w-4 h-4" /></button></div>
        <div className="flex flex-wrap gap-1.5 mt-3">{categories.map((category) => <span key={category.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-bold text-slate-700">{category.name}<button type="button" disabled={categoryBusy} onClick={() => void removeCategory(category)} className="text-slate-400 hover:text-rose-600" aria-label={`Remove ${category.name}`}><Trash2 className="w-3 h-3" /></button></span>)}</div>
        <label className="text-xs font-bold block mt-4">Brand<input className={`${input} mt-2`} value={form.brand || ''} onChange={(e) => field('brand', e.target.value)} /></label>
        <label className="text-xs font-bold block mt-4">Status<select className={`${input} mt-2`} value={form.status} onChange={(e) => field('status', e.target.value)}>{['DRAFT','ACTIVE','OUT_OF_STOCK','ARCHIVED'].map((x) => <option key={x}>{x}</option>)}</select></label>
      </section>

      <section className={`${card} p-5`}>
        <h3 className="font-black mb-4">Options</h3>
        <div>
          <label className="text-xs font-bold">Sizes</label>
          <div className="flex gap-2 mt-2"><input className={`${input} py-2`} value={sizeInput} onChange={(e) => setSizeInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOption('sizes', sizeInput, () => setSizeInput('')); } }} placeholder="e.g. M or 42" /><button type="button" onClick={() => addOption('sizes', sizeInput, () => setSizeInput(''))} className="px-3 rounded-xl bg-slate-900 text-white"><Plus className="w-4 h-4" /></button></div>
          <div className="flex flex-wrap gap-2 mt-2">{(Array.isArray(form.sizes) ? form.sizes : []).map((size: string, index: number) => <span key={`${size}-${index}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold">{size}<button type="button" onClick={() => removeOption('sizes', index)} className="hover:text-rose-600" aria-label={`Remove size ${size}`}>×</button></span>)}</div>
        </div>

        <div className="mt-5">
          <label className="text-xs font-bold">Tags</label>
          <div className="flex gap-2 mt-2"><input className={`${input} py-2`} value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOption('tags', tagInput, () => setTagInput('')); } }} placeholder="e.g. summer" /><button type="button" onClick={() => addOption('tags', tagInput, () => setTagInput(''))} className="px-3 rounded-xl bg-slate-900 text-white"><Plus className="w-4 h-4" /></button></div>
          <div className="flex flex-wrap gap-2 mt-2">{(Array.isArray(form.tags) ? form.tags : []).map((tag: string, index: number) => <span key={`${tag}-${index}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 text-xs font-bold">{tag}<button type="button" onClick={() => removeOption('tags', index)} className="hover:text-rose-600" aria-label={`Remove tag ${tag}`}>×</button></span>)}</div>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between"><label className="text-xs font-bold">Colors</label><button type="button" onClick={addColor} className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800"><Plus className="w-3.5 h-3.5" />Add color</button></div>
          <div className="space-y-2 mt-2">{(Array.isArray(form.colors) ? form.colors : []).map((color: any, index: number) => <div key={index} className="grid grid-cols-[38px_1fr_86px_34px] gap-2 items-center p-2 rounded-xl border border-slate-200 bg-slate-50"><input type="color" value={color.hex} onChange={(e) => updateColor(index, 'hex', e.target.value)} className="w-9 h-9 rounded-lg border-0 bg-transparent cursor-pointer" title="Choose color" /><input value={color.name} onChange={(e) => updateColor(index, 'name', e.target.value)} className="min-w-0 px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs" placeholder="Color name" /><input value={color.hex} onChange={(e) => updateColor(index, 'hex', e.target.value)} pattern="^#[0-9a-fA-F]{6}$" className="w-full px-2 py-2 rounded-lg border border-slate-200 bg-white font-mono text-[10px] uppercase" aria-label={`${color.name} hex value`} /><button type="button" onClick={() => removeColor(index)} className="w-8 h-8 grid place-items-center rounded-lg text-rose-500 hover:bg-rose-50" aria-label={`Remove ${color.name}`}><Trash2 className="w-4 h-4" /></button></div>)}</div>
          {!form.colors?.length && <p className="text-[11px] text-slate-400 mt-2">No colors added. This product will not show a color selector.</p>}
        </div>

        <div className="mt-5 pt-5 border-t border-slate-100 space-y-3">{[['featured','Featured product'],['isNew','New arrival'],['isBestSeller','Best seller']].map(([key,label]) => <label className="flex items-center gap-3 text-sm font-bold" key={key}><input type="checkbox" checked={form[key]} onChange={(e) => field(key, e.target.checked)} className="rounded text-indigo-600" />{label}</label>)}</div>
      </section>
    </aside></div>
  </form>;
}

export function CategoriesPage() {
  const { data, error, loading, reload } = useLoad(() => adminApi.categories(), []); const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [busy, setBusy] = useState(false);
  const add = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); await adminApi.createCategory({ name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g,''), description, image: null, active: true, parentId: null }); setName(''); setDescription(''); setBusy(false); reload(); };
  const remove = async (id: string, label: string) => { if (!confirm(`Delete “${label}”?`)) return; try { await adminApi.deleteCategory(id); reload(); } catch (err) { alert(err instanceof Error ? err.message : 'Delete failed'); } };
  const update = async (category: any, changes: Record<string, unknown>) => { await adminApi.updateCategory(category.id, { name: category.name, slug: category.slug, description: category.description, image: category.image, active: category.active, parentId: category.parentId, ...changes }); reload(); };
  const edit = async (category: any) => { const nextName = prompt('Category name', category.name); if (!nextName?.trim()) return; await update(category, { name: nextName.trim(), slug: nextName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') }); };
  return <><PageTitle title="Categories" description="Organize the catalog navigation and merchandising groups." /> <div className="grid lg:grid-cols-3 gap-5"><form onSubmit={add} className={`${card} p-5 h-fit`}><h3 className="font-black mb-5">New category</h3><label className="text-xs font-bold">Name<input required className={`${input} mt-2`} value={name} onChange={(e) => setName(e.target.value)} /></label><label className="text-xs font-bold block mt-4">Description<textarea className={`${input} mt-2`} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label><button disabled={busy} className={`${button} bg-indigo-600 text-white w-full mt-4`}><Plus className="w-4 h-4" />Add category</button></form><div className="lg:col-span-2">{loading ? <Loading /> : error ? <ErrorBox message={error} retry={reload} /> : <div className={`${card} divide-y divide-slate-100`}>{data?.map((category: any) => <div key={category.id} className="p-4 flex items-center justify-between"><div><p className="font-bold">{category.name}</p><p className="text-xs text-slate-400">/{category.slug} · {category.productCount} products</p></div><div className="flex items-center gap-2"><button onClick={() => update(category, { active: !category.active })}><Status value={category.active ? 'ACTIVE' : 'ARCHIVED'} /></button><button onClick={() => edit(category)} className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg"><Edit3 className="w-4 h-4" /></button><button onClick={() => remove(category.id, category.name)} className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg"><Trash2 className="w-4 h-4" /></button></div></div>)}</div>}</div></div></>;
}

export function OrdersPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useLoad(() => adminApi.orders({ limit: 100, search, status }), [search, status]);
  const [deletingOrder, setDeletingOrder] = useState<any>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(null), 4000);
  };

  const handleDeleteOrder = async () => {
    if (!deletingOrder) return;
    setDeleteBusy(true);
    try {
      await adminApi.deleteOrder(deletingOrder.id);
      showToast(`Order ${deletingOrder.orderNumber} deleted successfully.`);
      setDeletingOrder(null);
      void reload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete order', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <>
      <PageTitle
        title="Orders"
        description="Track payments, fulfilment, customer details, and order history."
      />

      {toastMsg && (
        <div className={`p-4 rounded-xl mb-4 text-sm font-bold flex items-center justify-between shadow-sm animate-in fade-in duration-200 ${toastMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
            {toastMsg.text}
          </div>
          <button onClick={() => setToastMsg(null)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className={`${card} p-4 mb-4 flex flex-col sm:flex-row gap-3`}>
        <input
          className={input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order number, customer, or email…"
        />
        <select
          className={`${input} sm:w-52`}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {['PENDING','CONFIRMED','PROCESSING','PACKED','SHIPPED','DELIVERED','CANCELLED','REFUNDED'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox message={error} retry={reload} />
      ) : (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full min-w-[800px] text-sm">
            <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-widest text-slate-400">
              <tr>
                <th className="p-4">Order</th>
                <th>Customer</th>
                <th>Items</th>
                <th>Status</th>
                <th>Payment</th>
                <th>Total</th>
                <th className="p-4 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.items?.map((order: any) => (
                <tr key={order.id} className="border-t border-slate-100 hover:bg-slate-50/75 transition-colors">
                  <td className="p-4">
                    <p className="font-black">{order.orderNumber}</p>
                    <p className="text-[10px] text-slate-400">{date(order.createdAt)}</p>
                  </td>
                  <td>
                    <p className="font-bold">{order.customerName}</p>
                    <p className="text-[10px] text-slate-400">{order.customerEmail}</p>
                  </td>
                  <td>{order.itemCount}</td>
                  <td><Status value={order.status} /></td>
                  <td><Status value={order.paymentStatus} /></td>
                  <td className="font-black">{formatBDT(order.total)}</td>
                  <td className="p-4 pr-5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Link
                        to={`/admin/orders/${order.id}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition"
                        title="View Order Details"
                      >
                        <Eye className="w-4 h-4" />
                      </Link>
                      <button
                        onClick={() => setDeletingOrder(order)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                        title="Delete Order"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Delete Order Confirmation Modal */}
      {deletingOrder && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150`}>
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 grid place-items-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-slate-900 text-center">Delete Order?</h3>
            <p className="text-xs text-slate-500 text-center mt-2">
              Are you sure you want to permanently delete order <span className="font-bold text-slate-800">{deletingOrder.orderNumber}</span> ({formatBDT(deletingOrder.total)})? This will remove the order record and restore any unfulfilled inventory.
            </p>

            <div className="flex gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setDeletingOrder(null)}
                className={`${button} bg-slate-100 text-slate-700 hover:bg-slate-200 flex-1`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={handleDeleteOrder}
                className={`${button} bg-rose-600 text-white hover:bg-rose-700 flex-1`}
              >
                {deleteBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Yes, Delete Order
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: order, error, loading, reload } = useLoad(() => adminApi.order(id), [id]);
  const [busy, setBusy] = useState(false);
  const [adminNotes, setAdminNotes] = useState('');
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (order) setAdminNotes(order.adminNotes || '');
  }, [order?.adminNotes]);

  if (loading) return <Loading />;
  if (error || !order) return <ErrorBox message={error} retry={reload} />;

  const update = async (key: string, value: string) => {
    setBusy(true);
    try {
      await adminApi.updateOrder(id, { [key]: value });
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setDeleteBusy(true);
    try {
      await adminApi.deleteOrder(id);
      navigate('/admin/orders', { replace: true });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete order');
      setDeleteBusy(false);
      setIsDeleteOpen(false);
    }
  };

  const address = order.shippingAddress as any;

  return (
    <>
      <PageTitle
        title={order.orderNumber}
        description={`Placed ${date(order.createdAt)} · ${order.items.length} line items`}
        breadcrumbs={[
          { label: 'Orders', href: '/admin/orders' },
          { label: order.orderNumber },
        ]}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsDeleteOpen(true)}
              className={`${button} bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 shadow-xs`}
              title="Permanently remove order"
            >
              <Trash2 className="w-4 h-4" />
              Delete order
            </button>
            <Link to="/admin/orders" className={`${button} bg-white border border-slate-200 hover:bg-slate-50`}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Link>
          </div>
        }
      />

      <div className="grid xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          <section className={`${card} overflow-hidden`}>
            <div className="p-5 border-b border-slate-100">
              <h3 className="font-black">Order items</h3>
            </div>
            {order.items.map((item: any) => (
              <div key={item.id} className="p-5 flex gap-4 border-b last:border-0 border-slate-100">
                <img src={item.productImage} className="w-16 h-16 rounded-xl object-cover bg-slate-100" />
                <div className="flex-1">
                  <p className="font-bold">{item.productName}</p>
                  <p className="text-xs text-slate-400">
                    SKU {item.productSku} · Qty {item.quantity}{item.selectedSize ? ` · ${item.selectedSize}` : ''}
                  </p>
                </div>
                <p className="font-black">{formatBDT(item.totalPrice)}</p>
              </div>
            ))}
          </section>

          <section className={`${card} p-5`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-black">Shipping address</h3>
              {order.customerEmail && (
                <Link
                  to={`/admin/customers?search=${encodeURIComponent(order.customerEmail)}`}
                  className="text-xs text-indigo-600 hover:underline font-bold"
                >
                  Customer profile →
                </Link>
              )}
            </div>
            <p className="font-bold">{order.customerName}</p>
            <p className="text-sm text-slate-500 mt-1">
              {address.streetAddress}, {address.area}<br />
              {address.city}, {address.district} {address.postalCode}<br />
              {address.country}
            </p>
            <p className="text-sm mt-3">{order.customerPhone} · {order.customerEmail}</p>
          </section>
        </div>

        <aside className="space-y-5">
          <section className={`${card} p-5`}>
            <h3 className="font-black mb-4">Fulfilment</h3>
            <label className="text-xs font-bold">
              Order status
              <select disabled={busy} value={order.status} onChange={(e) => update('status', e.target.value)} className={`${input} mt-2`}>
                {['PENDING','CONFIRMED','PROCESSING','PACKED','SHIPPED','DELIVERED','CANCELLED','REFUNDED'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-bold block mt-4">
              Payment status
              <select disabled={busy} value={order.paymentStatus} onChange={(e) => update('paymentStatus', e.target.value)} className={`${input} mt-2`}>
                {['UNPAID','PENDING','PAID','FAILED','REFUNDED','PARTIALLY_REFUNDED'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-bold block mt-4">
              Admin notes
              <textarea rows={4} value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} className={`${input} mt-2`} />
            </label>

            <button
              disabled={busy || adminNotes === (order.adminNotes || '')}
              onClick={() => update('adminNotes', adminNotes)}
              className={`${button} bg-slate-900 text-white w-full mt-3`}
            >
              <Save className="w-4 h-4" />
              Save notes
            </button>
          </section>

          <section className={`${card} p-5`}>
            <h3 className="font-black mb-4">Totals</h3>
            {[['Subtotal',order.subtotal],['Discount',-order.discount],['Shipping',order.shipping],['Tax',order.tax]].map(([label,value]) => (
              <div className="flex justify-between text-sm py-2" key={label as string}>
                <span className="text-slate-500">{label}</span>
                <span className="font-bold">{formatBDT(Number(value))}</span>
              </div>
            ))}
            <div className="flex justify-between border-t border-slate-200 pt-4 mt-2">
              <span className="font-black">Total</span>
              <span className="text-xl font-black text-indigo-600">{formatBDT(order.total)}</span>
            </div>
          </section>
        </aside>
      </div>

      {/* Delete Order Confirmation Modal */}
      {isDeleteOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150`}>
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 grid place-items-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-slate-900 text-center">Delete Order {order.orderNumber}?</h3>
            <p className="text-xs text-slate-500 text-center mt-2">
              Are you sure you want to permanently delete this order? This will remove the record and restore any unfulfilled inventory.
            </p>

            <div className="flex gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setIsDeleteOpen(false)}
                className={`${button} bg-slate-100 text-slate-700 hover:bg-slate-200 flex-1`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={handleDelete}
                className={`${button} bg-rose-600 text-white hover:bg-rose-700 flex-1`}
              >
                {deleteBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'buyers' | 'no_orders' | 'high_value'>('all');
  const { data, error, loading, reload } = useLoad(() => adminApi.customers({ limit: 100, search }), [search]);

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<any>(null);
  const [viewingCustomer, setViewingCustomer] = useState<any>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<any>(null);

  // Form states
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formError, setFormError] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(null), 4000);
  };

  const openAdd = () => {
    setFormName('');
    setFormEmail('');
    setFormPhone('');
    setFormError('');
    setIsAddOpen(true);
  };

  const openEdit = (cust: any) => {
    setEditingCustomer(cust);
    setFormName(cust.name || '');
    setFormEmail(cust.email || '');
    setFormPhone(cust.phone || '');
    setFormError('');
  };

  const handleSaveAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormBusy(true);
    setFormError('');
    try {
      await adminApi.createCustomer({
        name: formName.trim(),
        email: formEmail.trim(),
        phone: formPhone.trim() || undefined,
      });
      setIsAddOpen(false);
      showToast('Customer created successfully!');
      void reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create customer');
    } finally {
      setFormBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setFormBusy(true);
    setFormError('');
    try {
      await adminApi.updateCustomer(editingCustomer.id, {
        name: formName.trim(),
        email: formEmail.trim(),
        phone: formPhone.trim() || undefined,
      });
      setEditingCustomer(null);
      showToast('Customer updated successfully!');
      void reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not update customer');
    } finally {
      setFormBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingCustomer) return;
    setFormBusy(true);
    try {
      await adminApi.deleteCustomer(deletingCustomer.id);
      setDeletingCustomer(null);
      showToast('Customer removed successfully!');
      void reload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete customer', 'error');
    } finally {
      setFormBusy(false);
    }
  };

  const items = useMemo(() => {
    let list = data?.items || [];
    if (filter === 'buyers') list = list.filter((c: any) => c.orderCount > 0);
    else if (filter === 'no_orders') list = list.filter((c: any) => c.orderCount === 0);
    else if (filter === 'high_value') list = list.filter((c: any) => c.totalSpent >= 10000);
    return list;
  }, [data?.items, filter]);

  const stats = useMemo(() => {
    const all = data?.items || [];
    const totalCustomers = all.length;
    const activeBuyers = all.filter((c: any) => c.orderCount > 0).length;
    const totalRevenue = all.reduce((sum: number, c: any) => sum + (Number(c.totalSpent) || 0), 0);
    const avgSpend = totalCustomers > 0 ? totalRevenue / totalCustomers : 0;
    return { totalCustomers, activeBuyers, totalRevenue, avgSpend };
  }, [data?.items]);

  const exportCSV = () => {
    const headers = ['Name', 'Email', 'Phone', 'Orders Count', 'Lifetime Value (BDT)', 'Last Order Date'];
    const rows = (data?.items || []).map((c: any) => [
      `"${(c.name || '').replace(/"/g, '""')}"`,
      `"${(c.email || '').replace(/"/g, '""')}"`,
      `"${(c.phone || '').replace(/"/g, '""')}"`,
      c.orderCount || 0,
      c.totalSpent || 0,
      c.lastOrder ? new Date(c.lastOrder).toISOString().split('T')[0] : 'N/A',
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r: any) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `customers-export-${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getInitials = (name: string) => {
    const parts = (name || '').trim().split(' ').filter(Boolean);
    if (!parts.length) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const getAvatarGradient = (str: string) => {
    const gradients = [
      'from-indigo-500 to-purple-600',
      'from-blue-500 to-cyan-600',
      'from-emerald-500 to-teal-600',
      'from-rose-500 to-pink-600',
      'from-amber-500 to-orange-600',
      'from-violet-500 to-fuchsia-600',
    ];
    let hash = 0;
    const text = str || 'aura';
    for (let i = 0; i < text.length; i++) hash = text.charCodeAt(i) + ((hash << 5) - hash);
    return gradients[Math.abs(hash) % gradients.length];
  };

  return (
    <>
      <PageTitle
        title="Customers"
        description="Manage customer profiles, lifetime order values, add new customers, and remove accounts."
        action={
          <div className="flex items-center gap-2.5">
            <button onClick={exportCSV} className={`${button} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50`} title="Export to CSV">
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <button onClick={reload} className={`${button} bg-white border border-slate-200 text-slate-700 hover:bg-slate-50`} title="Reload">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button onClick={openAdd} className={`${button} bg-indigo-600 text-white hover:bg-indigo-700 shadow-md shadow-indigo-600/20`}>
              <Plus className="w-4 h-4" />
              Add Customer
            </button>
          </div>
        }
      />

      {toastMsg && (
        <div className={`p-4 rounded-xl mb-4 text-sm font-bold flex items-center justify-between shadow-sm animate-in fade-in duration-200 ${toastMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'}`}>
          <div className="flex items-center gap-2">
            {toastMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
            {toastMsg.text}
          </div>
          <button onClick={() => setToastMsg(null)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Activity / Stat KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <div className={`${card} p-5 hover:shadow-md transition-all`}>
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center font-bold">
              <Users className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100">
              Profiles
            </span>
          </div>
          <p className="text-2xl font-black text-slate-900 mt-4 tracking-tight">{stats.totalCustomers}</p>
          <p className="text-xs font-semibold text-slate-500 mt-0.5">Total Customers</p>
        </div>

        <div className={`${card} p-5 hover:shadow-md transition-all`}>
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center font-bold">
              <UserCheck className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-600 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-100">
              Active
            </span>
          </div>
          <p className="text-2xl font-black text-slate-900 mt-4 tracking-tight">{stats.activeBuyers}</p>
          <p className="text-xs font-semibold text-slate-500 mt-0.5">Active Buyers</p>
        </div>

        <div className={`${card} p-5 hover:shadow-md transition-all`}>
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center font-bold">
              <BadgeDollarSign className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">
              Revenue
            </span>
          </div>
          <p className="text-2xl font-black text-emerald-700 mt-4 tracking-tight">{formatBDT(stats.totalRevenue)}</p>
          <p className="text-xs font-semibold text-slate-500 mt-0.5">Total Lifetime Value</p>
        </div>

        <div className={`${card} p-5 hover:shadow-md transition-all`}>
          <div className="flex items-center justify-between">
            <span className="w-11 h-11 rounded-xl bg-violet-50 border border-violet-100 text-violet-600 flex items-center justify-center font-bold">
              <ShoppingBag className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-600 bg-violet-50 px-2 py-0.5 rounded-md border border-violet-100">
              Average
            </span>
          </div>
          <p className="text-2xl font-black text-slate-900 mt-4 tracking-tight">{formatBDT(stats.avgSpend)}</p>
          <p className="text-xs font-semibold text-slate-500 mt-0.5">Avg Spend / Customer</p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className={`${card} p-3.5 mb-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between`}>
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition placeholder:text-slate-400"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, or phone…"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/60 overflow-x-auto shrink-0">
          {(['all', 'buyers', 'no_orders', 'high_value'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                filter === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {f === 'all' && 'All Customers'}
              {f === 'buyers' && 'Buyers'}
              {f === 'no_orders' && 'No Orders'}
              {f === 'high_value' && 'High Value (৳10k+)'}
            </button>
          ))}
        </div>
      </div>

      {/* Customer List */}
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox message={error} retry={reload} />
      ) : (
        <div className={`${card} overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[750px] text-sm">
              <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-widest text-slate-400 border-b border-slate-100">
                <tr>
                  <th className="p-4 pl-5">Customer</th>
                  <th className="p-4">Contact</th>
                  <th className="p-4">Orders</th>
                  <th className="p-4">Lifetime value</th>
                  <th className="p-4">Last order</th>
                  <th className="p-4 text-right pr-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-slate-400">
                      No customers found matching your criteria.
                    </td>
                  </tr>
                ) : (
                  items.map((customer: any) => (
                    <tr key={customer.id} className="hover:bg-slate-50/75 transition-colors">
                      <td className="p-4 pl-5">
                        <div className="flex items-center gap-3">
                          <div className={`w-9 h-9 rounded-xl bg-gradient-to-tr ${getAvatarGradient(customer.name || customer.email)} text-white font-black text-xs grid place-items-center shrink-0 shadow-sm`}>
                            {getInitials(customer.name || customer.email)}
                          </div>
                          <div>
                            <p className="font-bold text-slate-900">{customer.name}</p>
                            <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                              <Mail className="w-3 h-3" />
                              {customer.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="p-4">
                        {customer.phone ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {customer.phone}
                          </span>
                        ) : (
                          <span className="text-slate-300 text-xs">—</span>
                        )}
                      </td>
                      <td className="p-4">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-black ${customer.orderCount > 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>
                          {customer.orderCount} {customer.orderCount === 1 ? 'order' : 'orders'}
                        </span>
                      </td>
                      <td className="p-4">
                        <span className="font-black text-emerald-700 text-sm">
                          {formatBDT(customer.totalSpent || 0)}
                        </span>
                      </td>
                      <td className="p-4 text-xs text-slate-500">
                        {date(customer.lastOrder)}
                      </td>
                      <td className="p-4 pr-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setViewingCustomer(customer)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition"
                            title="View Customer Details"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openEdit(customer)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-sky-600 hover:bg-sky-50 transition"
                            title="Edit Customer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setDeletingCustomer(customer)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                            title="Remove Customer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <form onSubmit={handleSaveAdd} className={`${card} p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150`}>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 grid place-items-center font-bold">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Add New Customer</h3>
                  <p className="text-xs text-slate-400">Create a new customer profile</p>
                </div>
              </div>
              <button type="button" onClick={() => setIsAddOpen(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {formError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  className={input}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. John Doe"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Email Address <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  className={input}
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="e.g. john@example.com"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Phone Number
                </label>
                <input
                  className={input}
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="e.g. +880 1800-000000"
                />
              </div>
            </div>

            <div className="flex gap-2.5 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className={`${button} bg-slate-100 text-slate-700 hover:bg-slate-200 flex-1`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formBusy || !formName || !formEmail}
                className={`${button} bg-indigo-600 text-white hover:bg-indigo-700 flex-1`}
              >
                {formBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                Create Customer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Customer Modal */}
      {editingCustomer && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <form onSubmit={handleSaveEdit} className={`${card} p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150`}>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-600 grid place-items-center font-bold">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Edit Customer</h3>
                  <p className="text-xs text-slate-400">Update customer information</p>
                </div>
              </div>
              <button type="button" onClick={() => setEditingCustomer(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {formError}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  className={input}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Email Address <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  className={input}
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Phone Number
                </label>
                <input
                  className={input}
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="flex gap-2.5 mt-6 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className={`${button} bg-slate-100 text-slate-700 hover:bg-slate-200 flex-1`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formBusy || !formName || !formEmail}
                className={`${button} bg-indigo-600 text-white hover:bg-indigo-700 flex-1`}
              >
                {formBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* View Customer Details Modal */}
      {viewingCustomer && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} p-6 w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto`}>
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 rounded-2xl bg-gradient-to-tr ${getAvatarGradient(viewingCustomer.name || viewingCustomer.email)} text-white font-black text-sm grid place-items-center shadow-md`}>
                  {getInitials(viewingCustomer.name || viewingCustomer.email)}
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">{viewingCustomer.name}</h3>
                  <p className="text-xs text-slate-400">{viewingCustomer.email}</p>
                </div>
              </div>
              <button type="button" onClick={() => setViewingCustomer(null)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-5">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Orders</p>
                <p className="text-lg font-black text-indigo-700 mt-0.5">{viewingCustomer.orderCount || 0}</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Lifetime Spend</p>
                <p className="text-lg font-black text-emerald-700 mt-0.5">{formatBDT(viewingCustomer.totalSpent || 0)}</p>
              </div>
            </div>

            <div className="space-y-3 mb-5 text-sm">
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500 text-xs font-semibold">Phone</span>
                <span className="font-bold text-slate-800">{viewingCustomer.phone || 'Not provided'}</span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500 text-xs font-semibold">Member Since</span>
                <span className="font-bold text-slate-800">{date(viewingCustomer.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500 text-xs font-semibold">Last Order</span>
                <span className="font-bold text-slate-800">{date(viewingCustomer.lastOrder)}</span>
              </div>
            </div>

            {viewingCustomer.orders && viewingCustomer.orders.length > 0 && (
              <div className="mb-5">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-400 mb-2.5">Recent Orders</h4>
                <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
                  {viewingCustomer.orders.slice(0, 5).map((o: any) => (
                    <div key={o.id} className="p-3 flex items-center justify-between bg-slate-50/50 hover:bg-slate-50 text-xs">
                      <div>
                        <span className="font-bold text-indigo-600 block">{o.orderNumber || o.id.slice(0, 8)}</span>
                        <span className="text-slate-400 text-[10px]">{date(o.createdAt)}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-black text-slate-900 block">{formatBDT(Number(o.total || 0))}</span>
                        <span className="text-[10px] font-bold text-slate-500">{o.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = viewingCustomer;
                  setViewingCustomer(null);
                  openEdit(target);
                }}
                className={`${button} bg-indigo-50 text-indigo-700 hover:bg-indigo-100 flex-1`}
              >
                <Edit3 className="w-4 h-4" />
                Edit Profile
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewingCustomer;
                  setViewingCustomer(null);
                  setDeletingCustomer(target);
                }}
                className={`${button} bg-rose-50 text-rose-700 hover:bg-rose-100`}
              >
                <Trash2 className="w-4 h-4" />
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingCustomer && (
        <div className="fixed inset-0 z-[60] bg-slate-950/50 backdrop-blur-sm grid place-items-center p-4">
          <div className={`${card} p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150`}>
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 grid place-items-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-slate-900 text-center">Remove Customer?</h3>
            <p className="text-xs text-slate-500 text-center mt-2">
              Are you sure you want to remove <span className="font-bold text-slate-800">{deletingCustomer.name}</span> ({deletingCustomer.email})? This will delete the customer profile.
            </p>

            <div className="flex gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                className={`${button} bg-slate-100 text-slate-700 hover:bg-slate-200 flex-1`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={formBusy}
                onClick={handleDelete}
                className={`${button} bg-rose-600 text-white hover:bg-rose-700 flex-1`}
              >
                {formBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Yes, Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function InventoryPage() {
  const { data, error, loading, reload } = useLoad(() => adminApi.inventory(), []); const [active, setActive] = useState<any>(null); const [mode, setMode] = useState('set'); const [quantity, setQuantity] = useState(0); const [reason, setReason] = useState('Admin stock correction'); const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); await adminApi.adjustInventory(active.productId, { mode, quantity, reason }); setActive(null); setBusy(false); reload(); };
  return <><PageTitle title="Inventory" description="Adjust stock safely with an auditable inventory change log." />{loading ? <Loading /> : error ? <ErrorBox message={error} retry={reload} /> : <div className={`${card} overflow-x-auto`}><table className="w-full min-w-[760px] text-sm"><thead className="bg-slate-50 text-left text-[10px] uppercase tracking-widest text-slate-400"><tr><th className="p-4">Product</th><th>On hand</th><th>Reserved</th><th>Available</th><th>Alert at</th><th></th></tr></thead><tbody>{data?.map((item: any) => <tr key={item.id} className="border-t border-slate-100"><td className="p-4"><div className="flex items-center gap-3"><img src={item.product.images[0]?.url} className="w-11 h-11 rounded-xl object-cover bg-slate-100" /><div><p className="font-bold">{item.product.name}</p><p className="text-[10px] text-slate-400">{item.product.sku}</p></div></div></td><td className="font-bold">{item.stockQuantity}</td><td>{item.reservedQuantity}</td><td><span className={`font-black ${item.availableQuantity <= item.lowStockThreshold ? 'text-rose-600' : 'text-emerald-700'}`}>{item.availableQuantity}</span></td><td>{item.lowStockThreshold}</td><td><button onClick={() => { setActive(item); setQuantity(item.stockQuantity); }} className={`${button} bg-indigo-50 text-indigo-700 py-2`}><Edit3 className="w-4 h-4" />Adjust</button></td></tr>)}</tbody></table></div>}{active && <div className="fixed inset-0 z-[60] bg-slate-950/50 grid place-items-center p-4"><form onSubmit={save} className={`${card} p-6 w-full max-w-md`}><h3 className="text-xl font-black">Adjust {active.product.name}</h3><p className="text-xs text-slate-400 mt-1 mb-5">Current stock: {active.stockQuantity}</p><label className="text-xs font-bold">Mode<select className={`${input} mt-2`} value={mode} onChange={(e) => setMode(e.target.value)}><option value="set">Set exact quantity</option><option value="increase">Increase by</option><option value="decrease">Decrease by</option></select></label><label className="text-xs font-bold block mt-4">Quantity<input type="number" min="0" required className={`${input} mt-2`} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></label><label className="text-xs font-bold block mt-4">Reason<input required className={`${input} mt-2`} value={reason} onChange={(e) => setReason(e.target.value)} /></label><div className="flex gap-2 mt-6"><button type="button" onClick={() => setActive(null)} className={`${button} bg-slate-100 flex-1`}>Cancel</button><button disabled={busy} className={`${button} bg-indigo-600 text-white flex-1`}><Save className="w-4 h-4" />Save</button></div></form></div>}</>;
}

export function CouponsPage() {
  const { data, error, loading, reload } = useLoad(() => adminApi.coupons(), []); const [code, setCode] = useState(''); const [type, setType] = useState('PERCENTAGE'); const [value, setValue] = useState(10); const [minimumOrder, setMinimumOrder] = useState(0); const [busy, setBusy] = useState(false);
  const add = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); await adminApi.createCoupon({ code, type, value, minimumOrder, maximumDiscount: null, usageLimit: null, startDate: null, endDate: null, active: true }); setCode(''); setBusy(false); reload(); };
  const remove = async (id: string) => { if (!confirm('Delete this coupon?')) return; await adminApi.deleteCoupon(id); reload(); };
  const update = async (coupon: any, changes: Record<string, unknown>) => { await adminApi.updateCoupon(coupon.id, { code: coupon.code, type: coupon.type, value: Number(coupon.value), minimumOrder: coupon.minimumOrder == null ? null : Number(coupon.minimumOrder), maximumDiscount: coupon.maximumDiscount == null ? null : Number(coupon.maximumDiscount), usageLimit: coupon.usageLimit, startDate: coupon.startDate, endDate: coupon.endDate, active: coupon.active, ...changes }); reload(); };
  const edit = async (coupon: any) => { const next = prompt('Discount value', String(coupon.value)); if (!next || Number(next) <= 0) return; await update(coupon, { value: Number(next) }); };
  return <><PageTitle title="Coupons" description="Create and monitor server-validated storefront promotions." /><div className="grid lg:grid-cols-3 gap-5"><form onSubmit={add} className={`${card} p-5 h-fit`}><h3 className="font-black mb-5">New coupon</h3><label className="text-xs font-bold">Code<input required className={`${input} mt-2 uppercase`} value={code} onChange={(e) => setCode(e.target.value)} /></label><div className="grid grid-cols-2 gap-3 mt-4"><label className="text-xs font-bold">Type<select className={`${input} mt-2`} value={type} onChange={(e) => setType(e.target.value)}><option value="PERCENTAGE">Percentage</option><option value="FIXED">Fixed</option></select></label><label className="text-xs font-bold">Value<input type="number" min="1" required className={`${input} mt-2`} value={value} onChange={(e) => setValue(Number(e.target.value))} /></label></div><label className="text-xs font-bold block mt-4">Minimum order<input type="number" min="0" className={`${input} mt-2`} value={minimumOrder} onChange={(e) => setMinimumOrder(Number(e.target.value))} /></label><button disabled={busy} className={`${button} bg-indigo-600 text-white w-full mt-5`}><Plus className="w-4 h-4" />Create coupon</button></form><div className="lg:col-span-2">{loading ? <Loading /> : error ? <ErrorBox message={error} retry={reload} /> : <div className="grid sm:grid-cols-2 gap-4">{data?.map((coupon: any) => <div key={coupon.id} className={`${card} p-5 border-dashed`}><div className="flex justify-between"><span className="font-mono font-black text-xl text-indigo-700">{coupon.code}</span><div className="flex gap-2"><button onClick={() => edit(coupon)} className="text-indigo-600"><Edit3 className="w-4 h-4" /></button><button onClick={() => remove(coupon.id)} className="text-rose-500"><Trash2 className="w-4 h-4" /></button></div></div><p className="text-2xl font-black mt-5">{coupon.type === 'PERCENTAGE' ? `${Number(coupon.value)}%` : formatBDT(Number(coupon.value))} off</p><p className="text-xs text-slate-400 mt-1">Minimum {formatBDT(Number(coupon.minimumOrder || 0))}</p><div className="flex justify-between mt-5 pt-4 border-t border-slate-100"><button onClick={() => update(coupon, { active: !coupon.active })}><Status value={coupon.active ? 'ACTIVE' : 'ARCHIVED'} /></button><span className="text-xs font-bold text-slate-500">Used {coupon.usedCount}{coupon.usageLimit ? ` / ${coupon.usageLimit}` : ''}</span></div></div>)}</div>}</div></div></>;
}

export function SettingsPage() {
  const { data, error, loading, reload } = useLoad(() => adminApi.shippingSettings(), []);
  const [form, setForm] = useState<ShippingSettings>(DEFAULT_SHIPPING_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => { if (data) setForm(data); }, [data]);
  const numberField = (key: keyof ShippingSettings, value: string) => setForm((current) => ({ ...current, [key]: Math.max(0, Number(value)) }));
  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setNotice('');
    try { setForm(await adminApi.updateShippingSettings(form)); setNotice('Delivery settings saved. New checkout totals will use these rules.'); }
    catch (err) { setNotice(err instanceof Error ? err.message : 'Could not save delivery settings.'); }
    finally { setBusy(false); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} retry={reload} />;
  return <><PageTitle title="Delivery settings" description="Control regional courier fees and automatic free-delivery rules." />
    <form onSubmit={saveSettings} className="grid xl:grid-cols-3 gap-5 items-start">
      <section className={`${card} p-6 xl:col-span-2`}>
        <div className="flex items-center gap-3 mb-6"><span className="w-11 h-11 rounded-2xl bg-indigo-100 text-indigo-700 grid place-items-center"><Truck /></span><div><h3 className="font-black text-xl">Regional delivery fees</h3><p className="text-xs text-slate-400">Standard courier charge in Bangladeshi taka</p></div></div>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="text-xs font-bold">Inside Dhaka City (৳)<input type="number" min="0" required className={`${input} mt-2`} value={form.dhakaCityFee} onChange={(e) => numberField('dhakaCityFee', e.target.value)} /></label>
          <label className="text-xs font-bold">Dhaka Sub-area (৳)<input type="number" min="0" required className={`${input} mt-2`} value={form.dhakaSubAreaFee} onChange={(e) => numberField('dhakaSubAreaFee', e.target.value)} /></label>
          <label className="text-xs font-bold">Outside Dhaka (৳)<input type="number" min="0" required className={`${input} mt-2`} value={form.outsideDhakaFee} onChange={(e) => numberField('outsideDhakaFee', e.target.value)} /></label>
          <label className="text-xs font-bold">Express surcharge (৳)<input type="number" min="0" required className={`${input} mt-2`} value={form.expressSurcharge} onChange={(e) => numberField('expressSurcharge', e.target.value)} /></label>
          <label className="text-xs font-bold">VAT rate (%)<input type="number" min="0" max="100" step="0.1" required className={`${input} mt-2`} value={form.taxRate * 100} onChange={(e) => setForm((current) => ({ ...current, taxRate: Math.max(0, Number(e.target.value)) / 100 }))} /></label>
        </div>
      </section>
      <section className={`${card} p-6`}>
        <div className="flex items-center justify-between gap-4"><div><h3 className="font-black text-xl">Free delivery</h3><p className="text-xs text-slate-400 mt-1">Automatically waive the full courier charge</p></div><button type="button" onClick={() => setForm((current) => ({ ...current, freeDeliveryEnabled: !current.freeDeliveryEnabled }))} className={`relative w-12 h-7 rounded-full transition ${form.freeDeliveryEnabled ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-label="Toggle free delivery"><span className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow transition-all ${form.freeDeliveryEnabled ? 'left-6' : 'left-1'}`} /></button></div>
        <div className={`space-y-4 mt-6 ${form.freeDeliveryEnabled ? '' : 'opacity-45 pointer-events-none'}`}>
          <label className="text-xs font-bold block">Minimum order amount (৳)<input type="number" min="0" className={`${input} mt-2`} value={form.freeDeliveryMinAmount} onChange={(e) => numberField('freeDeliveryMinAmount', e.target.value)} /><span className="block font-normal text-slate-400 mt-1">Use 0 to disable this threshold.</span></label>
          <label className="text-xs font-bold block">Minimum product quantity<input type="number" min="0" step="1" className={`${input} mt-2`} value={form.freeDeliveryMinItems} onChange={(e) => numberField('freeDeliveryMinItems', e.target.value)} /><span className="block font-normal text-slate-400 mt-1">Counts all units in the cart. Use 0 to disable.</span></label>
          <label className="text-xs font-bold block">Customer must meet<select className={`${input} mt-2`} value={form.freeDeliveryRequirement} onChange={(e) => setForm((current) => ({ ...current, freeDeliveryRequirement: e.target.value as ShippingSettings['freeDeliveryRequirement'] }))}><option value="EITHER">Either amount or quantity</option><option value="BOTH">Both amount and quantity</option></select></label>
        </div>
        <button disabled={busy} className={`${button} bg-indigo-600 text-white w-full mt-6`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save delivery settings</button>
        {notice && <p className={`text-xs font-semibold mt-3 ${notice.startsWith('Delivery') ? 'text-emerald-600' : 'text-rose-600'}`}>{notice}</p>}
      </section>
    </form></>;
}
