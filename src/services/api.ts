import type { DeliveryMethod, Order, PaymentMethod, Product, ShippingSettings } from '../types';
import type {
  SectionSettings,
  SectionType,
  StoreChrome,
  StorefrontItem,
  StorefrontLook,
  StorefrontPayload,
  StorefrontPin,
  ViewRole,
} from '../../shared/storefront';

type ApiEnvelope<T> = { success: boolean; data: T; message: string; details?: unknown };

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

let authToken = typeof window !== 'undefined' ? localStorage.getItem('aura_admin_token') || '' : '';
let cachedCsrfToken = '';

export const getCsrfToken = async (): Promise<string> => {
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(new RegExp('(^|;\\s*)aura_csrf_token=([^;]+)'));
    if (match?.[2]) return decodeURIComponent(match[2]);
  }
  if (cachedCsrfToken) return cachedCsrfToken;
  try {
    const res = await fetch(`${API_URL}/api/csrf-token`, { credentials: 'include' });
    const data = await res.json();
    if (data?.data?.csrfToken) {
      cachedCsrfToken = data.data.csrfToken;
      return cachedCsrfToken;
    }
  } catch {
    // Network or server offline
  }
  return '';
};

export const setAuthToken = (token: string | null) => {
  authToken = token || '';
  if (typeof window !== 'undefined') {
    if (token) {
      localStorage.setItem('aura_admin_token', token);
    } else {
      localStorage.removeItem('aura_admin_token');
    }
  }
};

export const getAuthToken = () => authToken;

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const isForm = init.body instanceof FormData;
  const authHeaders: Record<string, string> = {};
  if (authToken && path.startsWith('/api/admin/')) {
    authHeaders['Authorization'] = `Bearer ${authToken}`;
  }

  const method = (init.method || 'GET').toUpperCase();
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const csrfHeaders: Record<string, string> = {};
  if (mutating) {
    const csrfToken = await getCsrfToken();
    if (csrfToken) csrfHeaders['x-csrf-token'] = csrfToken;
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...authHeaders, ...csrfHeaders, ...init.headers },
  });

  if (response.status === 401 && retry && path.startsWith('/api/admin/') && !path.includes('/auth/')) {
    const refreshed = await fetch(`${API_URL}/api/admin/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...authHeaders, ...csrfHeaders },
    });
    if (refreshed.ok) {
      const data = (await refreshed.json().catch(() => null)) as ApiEnvelope<{ token?: string }>;
      if (data?.data?.token) setAuthToken(data.data.token);
      return request<T>(path, init, false);
    }
  }

  if (response.status === 403) {
    cachedCsrfToken = '';
  }

  const payload = await response.json().catch(() => ({ success: false, message: 'The server returned an invalid response' })) as ApiEnvelope<T>;
  if (!response.ok || !payload.success) throw new ApiError(payload.message || 'Request failed', response.status, payload.details);
  return payload.data;
}

const query = (params: Record<string, string | number | boolean | undefined>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => value !== undefined && value !== '' && search.set(key, String(value)));
  const value = search.toString();
  return value ? `?${value}` : '';
};

export type CustomerAuthResponse = {
  customer: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    createdAt?: string;
    updatedAt?: string;
  };
};

export const customerAuthApi = {
  register: (data: { name: string; email: string; phone?: string; password: string }) =>
    request<CustomerAuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  login: (data: { email: string; password: string }) =>
    request<CustomerAuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  me: () => request<CustomerAuthResponse>('/api/auth/me'),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  logoutAll: () => request<void>('/api/auth/logout-all', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
};

export const publicApi = {
  products: (params: Record<string, string | number | boolean | undefined> = {}) =>
    request<{ items: Product[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(`/api/products${query(params)}`),
  productBySlug: (slug: string) => request<Product>(`/api/products/slug/${encodeURIComponent(slug)}`),
  categories: () => request<any[]>('/api/categories'),
  shippingSettings: () => request<ShippingSettings>('/api/shipping-settings'),
  storefront: (preview: boolean) => request<StorefrontPayload>(`/api/storefront${preview ? '?preview=draft' : ''}`),
  orderHistory: (accountId: string, accountEmail: string) =>
    request<Order[]>('/api/orders/history', {
      method: 'POST', body: JSON.stringify({ accountId, accountEmail }),
    }),
  trackOrder: (orderNumber: string, email: string) =>
    request<Order>('/api/orders/track', {
      method: 'POST',
      body: JSON.stringify({ orderNumber, email }),
    }),
  reviews: (productId: string) => request<any[]>(`/api/products/${productId}/reviews`),
  submitReview: (productId: string, rating: number, comment: string) =>
    request<any>(`/api/products/${productId}/reviews`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment }),
    }),
  validateCoupon: (code: string, subtotal: number) =>
    request<{ code: string; discount: number; type: 'PERCENTAGE' | 'FIXED'; value: number }>('/api/coupons/validate', {
      method: 'POST', body: JSON.stringify({ code, subtotal }),
    }),
  createOrder: (payload: {
    accountId?: string;
    accountEmail?: string;
    customer: Record<string, string>;
    items: Array<{ productId: string; quantity: number; selectedSize?: string; selectedColor?: { name: string; hex: string } }>;
    couponCode?: string;
    lookId?: string;
    deliveryMethod: DeliveryMethod;
    paymentMethod: PaymentMethod;
    idempotencyKey?: string;
  }, idempotencyKey?: string) => {
    const key = idempotencyKey || payload.idempotencyKey;
    const headers: Record<string, string> = {};
    if (key) headers['x-idempotency-key'] = key;
    return request<Order>('/api/orders', { method: 'POST', body: JSON.stringify(payload), headers });
  },
};

export const adminApi = {
  login: async (email: string, password: string) => {
    const data = await request<any>('/api/admin/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (data?.token) setAuthToken(data.token);
    return data;
  },
  me: () => request<any>('/api/admin/auth/me'),
  logout: async () => {
    try {
      await request<void>('/api/admin/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },
  dashboard: () => request<any>('/api/admin/dashboard'),
  products: (params: Record<string, string | number | boolean | undefined> = {}) => request<any>(`/api/admin/products${query(params)}`),
  product: (id: string) => request<any>(`/api/admin/products/${id}`),
  createProduct: (data: unknown) => request<any>('/api/admin/products', { method: 'POST', body: JSON.stringify(data) }),
  updateProduct: (id: string, data: unknown) => request<any>(`/api/admin/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  archiveProduct: (id: string) => request<any>(`/api/admin/products/${id}`, { method: 'DELETE' }),
  duplicateProduct: (id: string) => request<any>(`/api/admin/products/${id}/duplicate`, { method: 'POST' }),
  upload: (files: FileList | File[]) => {
    const form = new FormData();
    Array.from(files).forEach((file) => form.append('images', file));
    return request<Array<{ url: string; storagePath?: string | null; altText: string; position: number; isPrimary: boolean }>>('/api/admin/uploads', { method: 'POST', body: form });
  },
  categories: () => request<any[]>('/api/admin/categories'),
  createCategory: (data: unknown) => request<any>('/api/admin/categories', { method: 'POST', body: JSON.stringify(data) }),
  updateCategory: (id: string, data: unknown) => request<any>(`/api/admin/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCategory: (id: string) => request<void>(`/api/admin/categories/${id}`, { method: 'DELETE' }),
  inventory: (params: Record<string, string | number | boolean | undefined> = {}) => request<any>(`/api/admin/inventory${query(params)}`),
  adjustInventory: (productId: string, data: unknown) => request<any>(`/api/admin/inventory/${productId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  orders: (params: Record<string, string | number | boolean | undefined> = {}) => request<any>(`/api/admin/orders${query(params)}`),
  order: (id: string) => request<any>(`/api/admin/orders/${id}`),
  updateOrder: (id: string, data: unknown) => request<any>(`/api/admin/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteOrder: (id: string) => request<void>(`/api/admin/orders/${id}`, { method: 'DELETE' }),
  customers: (params: Record<string, string | number | boolean | undefined> = {}) => request<any>(`/api/admin/customers${query(params)}`),
  customer: (id: string) => request<any>(`/api/admin/customers/${id}`),
  createCustomer: (data: { name: string; email: string; phone?: string | null }) => request<any>('/api/admin/customers', { method: 'POST', body: JSON.stringify(data) }),
  updateCustomer: (id: string, data: { name: string; email: string; phone?: string | null }) => request<any>(`/api/admin/customers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCustomer: (id: string) => request<void>(`/api/admin/customers/${id}`, { method: 'DELETE' }),
  coupons: () => request<any[]>('/api/admin/coupons'),
  createCoupon: (data: unknown) => request<any>('/api/admin/coupons', { method: 'POST', body: JSON.stringify(data) }),
  updateCoupon: (id: string, data: unknown) => request<any>(`/api/admin/coupons/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCoupon: (id: string) => request<void>(`/api/admin/coupons/${id}`, { method: 'DELETE' }),
  shippingSettings: () => request<ShippingSettings>('/api/admin/shipping-settings'),
  updateShippingSettings: (data: ShippingSettings) => request<ShippingSettings>('/api/admin/shipping-settings', { method: 'PUT', body: JSON.stringify(data) }),
  // User management endpoints (admin)
  users: (params: Record<string, string | number | boolean | undefined> = {}) => request<any>('/api/admin/users' + query(params)),
  createUser: (data: unknown) => request<any>('/api/admin/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id: string, data: unknown) => request<any>('/api/admin/users/' + id, { method: 'PUT', body: JSON.stringify(data) }),
  deleteUser: (id: string) => request<void>('/api/admin/users/' + id, { method: 'DELETE' }),
  toggleUserStatus: (id: string) => request<any>('/api/admin/users/' + id + '/toggle-status', { method: 'PATCH' }),
  // Storefront Studio. Every write returns the fresh draft state.
  storefront: {
    draft: () => request<StudioState>('/api/admin/storefront/draft'),
    saveChrome: (chrome: StoreChrome) => request<StudioState>('/api/admin/storefront/settings', { method: 'PUT', body: JSON.stringify(chrome) }),
    addSection: (type: SectionType) => request<StudioState & { id: string }>('/api/admin/storefront/sections', { method: 'POST', body: JSON.stringify({ type }) }),
    updateSection: (id: string, data: { slug?: string; isActive?: boolean; startsAt?: string | null; endsAt?: string | null; settings?: SectionSettings }) =>
      request<StudioState>(`/api/admin/storefront/sections/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteSection: (id: string) => request<StudioState>(`/api/admin/storefront/sections/${id}`, { method: 'DELETE' }),
    duplicateSection: (id: string) => request<StudioState>(`/api/admin/storefront/sections/${id}/duplicate`, { method: 'POST' }),
    reorder: (ids: string[]) => request<StudioState>('/api/admin/storefront/sections/order', { method: 'PUT', body: JSON.stringify({ ids }) }),
    saveItems: (sectionId: string, items: StorefrontItem[]) =>
      request<StudioState>(`/api/admin/storefront/sections/${sectionId}/items`, { method: 'PUT', body: JSON.stringify({ items }) }),
    addLook: (sectionId: string, look: StudioLookInput) =>
      request<StudioState & { id: string }>(`/api/admin/storefront/sections/${sectionId}/looks`, { method: 'POST', body: JSON.stringify(look) }),
    updateLook: (id: string, look: StudioLookInput) => request<StudioState>(`/api/admin/storefront/looks/${id}`, { method: 'PUT', body: JSON.stringify(look) }),
    deleteLook: (id: string) => request<StudioState>(`/api/admin/storefront/looks/${id}`, { method: 'DELETE' }),
    savePins: (lookId: string, pins: StorefrontPin[]) =>
      request<StudioState>(`/api/admin/storefront/looks/${lookId}/pins`, { method: 'PUT', body: JSON.stringify({ pins }) }),
    publish: () => request<StudioState>('/api/admin/storefront/publish', { method: 'POST' }),
    discard: () => request<StudioState>('/api/admin/storefront/discard', { method: 'POST' }),
    snapshots: () => request<Array<{ id: string; isLive: boolean; createdAt: string; createdBy: string }>>('/api/admin/storefront/snapshots'),
    restore: (id: string) => request<StudioState>(`/api/admin/storefront/snapshots/${id}/restore`, { method: 'POST' }),
    productViews: (productId: string) => request<ProductViewRecord[]>(`/api/admin/products/${productId}/assets`),
    saveProductViews: (productId: string, assets: Array<Omit<ProductViewRecord, 'id'>>) =>
      request<ProductViewRecord[]>(`/api/admin/products/${productId}/assets`, { method: 'PUT', body: JSON.stringify({ assets }) }),
  },
};

export interface StudioState {
  draft: StorefrontPayload;
  liveSnapshotId: string | null;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
}

export type StudioLookInput = Omit<StorefrontLook, 'id' | 'pins'>;
export interface ProductViewRecord {
  id: string;
  role: ViewRole;
  url: string;
  width: number;
  height: number;
}



