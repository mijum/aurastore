import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { AdminRole, Prisma, ProductStatus } from '../../../generated/prisma/client.js';
import { env } from '../config.js';
import { prisma } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { fail, ok, productDto, productInclude } from '../utils.js';
import {
  categoryInputSchema,
  couponInputSchema,
  customerInputSchema,
  orderUpdateSchema,
  paginationSchema,
  productInputSchema,
  shippingSettingsSchema,
} from '../validation.js';
import { shippingSettingsDto } from '../shipping.js';
import { validateSafeRemoteUrl } from '../ssrf.js';
import { storefrontAdminRouter } from './storefront.js';

export const adminRouter = Router();
adminRouter.use((req, res, next) => {
  if (req.method === 'GET') return next();
  return requireRole(AdminRole.SUPER_ADMIN, AdminRole.ADMIN)(req, res, next);
});
adminRouter.use(storefrontAdminRouter);

const uploadRoot = path.resolve(env.UPLOAD_DIR);
fs.mkdirSync(uploadRoot, { recursive: true });

const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];

export function verifyImageMagicBytes(filePath: string): boolean {
  try {
    const buffer = Buffer.alloc(12);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buffer, 0, 12, 0);
    fs.closeSync(fd);

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
    // PNG: 89 50 4E 47
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
    // WEBP: RIFF...WEBP
    if (
      buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadRoot,
    filename: (_req, file, callback) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!allowedExtensions.includes(ext)) {
        return callback(new Error('Only JPEG, PNG, and WebP images are permitted'), '');
      }
      callback(null, `${Date.now()}-${randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, callback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedExtensions.includes(ext) || !allowedMimes.includes(file.mimetype)) {
      return callback(new Error('Invalid file type: Only JPEG, PNG, and WebP images are permitted'));
    }
    callback(null, true);
  },
});

adminRouter.get('/dashboard', async (_req, res) => {
  const [orderStats, totalProducts, totalCustomers, pendingOrders, processingOrders, inventories, recentOrders, topItems] = await Promise.all([
    prisma.order.aggregate({ _sum: { total: true }, _count: true, where: { status: { notIn: ['CANCELLED', 'REFUNDED'] } } }),
    prisma.product.count({ where: { status: { not: ProductStatus.ARCHIVED } } }),
    prisma.customer.count(),
    prisma.order.count({ where: { status: 'PENDING' } }),
    prisma.order.count({ where: { status: { in: ['CONFIRMED', 'PROCESSING', 'PACKED'] } } }),
    prisma.inventory.findMany({ include: { product: { select: { id: true, name: true, sku: true, slug: true } } } }),
    prisma.order.findMany({ orderBy: { createdAt: 'desc' }, take: 8, include: { _count: { select: { items: true } } } }),
    prisma.orderItem.groupBy({ by: ['productId', 'productName', 'productImage'], _sum: { quantity: true, totalPrice: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 6 }),
  ]);
  const lowStock = inventories.filter((item) => item.stockQuantity - item.reservedQuantity <= item.lowStockThreshold && item.stockQuantity > 0);
  const outOfStock = inventories.filter((item) => item.stockQuantity - item.reservedQuantity <= 0);
  return ok(res, {
    stats: {
      totalRevenue: Number(orderStats._sum.total || 0), totalOrders: orderStats._count,
      totalProducts, totalCustomers, pendingOrders, processingOrders,
      lowStockProducts: lowStock.length, outOfStockProducts: outOfStock.length,
    },
    recentOrders: recentOrders.map((order) => ({ ...order, total: Number(order.total), itemCount: order._count.items, sequence: order.sequence.toString() })),
    lowStock: [...outOfStock, ...lowStock].slice(0, 8).map((item) => ({ ...item, availableQuantity: item.stockQuantity - item.reservedQuantity })),
    topProducts: topItems.map((item) => ({ ...item, revenue: Number(item._sum?.totalPrice || 0), quantity: item._sum?.quantity || 0 })),
  });
});

adminRouter.get('/products', async (req, res) => {
  const pagination = paginationSchema.parse(req.query);
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : '';
  const status = typeof req.query.status === 'string' && Object.values(ProductStatus).includes(req.query.status as ProductStatus) ? req.query.status as ProductStatus : undefined;
  const stock = typeof req.query.stock === 'string' ? req.query.stock : '';
  const where: Prisma.ProductWhereInput = {
    ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { sku: { contains: search, mode: 'insensitive' } }, { category: { name: { contains: search, mode: 'insensitive' } } }] } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(status ? { status } : {}),
    ...(stock === 'out' ? { inventory: { stockQuantity: 0 } } : stock === 'in' ? { inventory: { stockQuantity: { gt: 0 } } } : {}),
  };
  const sort = String(req.query.sort || 'newest');
  const orderBy: Prisma.ProductOrderByWithRelationInput = sort === 'oldest' ? { createdAt: 'asc' } : sort === 'price_asc' ? { price: 'asc' } : sort === 'price_desc' ? { price: 'desc' } : sort === 'name' ? { name: 'asc' } : { createdAt: 'desc' };
  const [items, total] = await Promise.all([
    prisma.product.findMany({ where, include: productInclude, orderBy, skip: (pagination.page - 1) * pagination.limit, take: pagination.limit }),
    prisma.product.count({ where }),
  ]);
  return ok(res, { items: items.map(productDto), pagination: { ...pagination, total, totalPages: Math.ceil(total / pagination.limit) } });
});

adminRouter.get('/products/:id', async (req, res) => {
  const product = await prisma.product.findUnique({ where: { id: req.params.id }, include: productInclude });
  if (!product) return fail(res, 'Product not found', 404);
  return ok(res, productDto(product));
});

adminRouter.post('/products', async (req, res) => {
  const parsed = productInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid product information', 422, parsed.error.flatten());
  const { stock, lowStockThreshold, images, ...data } = parsed.data;
  try {
    const product = await prisma.product.create({
      data: {
        id: randomUUID(), ...data,
        details: data.details, specifications: data.specifications, sizes: data.sizes, colors: data.colors,
        images: { create: images }, inventory: { create: { stockQuantity: stock, lowStockThreshold } },
      }, include: productInclude,
    });
    return ok(res, productDto(product), 'Product created successfully', 201);
  } catch (error) {
    return fail(res, error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' ? 'Slug or SKU already exists' : 'Product could not be created', 409);
  }
});

adminRouter.put('/products/:id', async (req, res) => {
  const parsed = productInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid product information', 422, parsed.error.flatten());
  const { stock, lowStockThreshold, images, ...data } = parsed.data;
  try {
    const existingImages = await prisma.productImage.findMany({ where: { productId: req.params.id } });
    const product = await prisma.$transaction(async (tx) => {
      await tx.productImage.deleteMany({ where: { productId: req.params.id } });
      return tx.product.update({
        where: { id: req.params.id },
        data: {
          ...data, details: data.details, specifications: data.specifications, sizes: data.sizes, colors: data.colors,
          images: { create: images },
          inventory: { upsert: { create: { stockQuantity: stock, lowStockThreshold }, update: { stockQuantity: stock, lowStockThreshold } } },
        }, include: productInclude,
      });
    }, { maxWait: 10000, timeout: 25000 });

    return ok(res, productDto(product), 'Product updated successfully');
  } catch {
    return fail(res, 'Product could not be updated', 409);
  }
});

adminRouter.delete('/products/:id', async (req, res) => {
  const orderItems = await prisma.orderItem.count({ where: { productId: req.params.id } });
  if (orderItems > 0) {
    await prisma.product.update({ where: { id: req.params.id }, data: { status: ProductStatus.ARCHIVED } });
    return ok(res, null, 'Product archived to preserve order history');
  }
  await prisma.product.delete({ where: { id: req.params.id } });

  return ok(res, null, 'Product deleted successfully');
});

adminRouter.post('/products/:id/duplicate', async (req, res) => {
  const source = await prisma.product.findUnique({ where: { id: req.params.id }, include: productInclude });
  if (!source) return fail(res, 'Product not found', 404);
  const suffix = Date.now().toString().slice(-6);
  const duplicate = await prisma.product.create({
    data: {
      id: crypto.randomUUID(), name: `${source.name} Copy`, slug: `${source.slug}-copy-${suffix}`, sku: `${source.sku}-C${suffix}`,
      description: source.description, shortDescription: source.shortDescription, price: source.price, compareAtPrice: source.compareAtPrice,
      costPrice: source.costPrice, categoryId: source.categoryId, brand: source.brand, status: ProductStatus.DRAFT,
      featured: false, isNew: false, isBestSeller: false, rating: source.rating, reviewCount: 0,
      details: source.details ?? Prisma.JsonNull, specifications: source.specifications ?? Prisma.JsonNull,
      sizes: source.sizes ?? Prisma.JsonNull, colors: source.colors ?? Prisma.JsonNull, tags: source.tags,
      images: { create: source.images.map((image) => ({ url: image.url, altText: image.altText, position: image.position, isPrimary: image.isPrimary })) },
      inventory: { create: { stockQuantity: 0, lowStockThreshold: source.inventory?.lowStockThreshold || 5 } },
    }, include: productInclude,
  });
  return ok(res, productDto(duplicate), 'Product duplicated', 201);
});

adminRouter.post('/uploads', upload.array('images', 8), async (req, res) => {
  const files = (req.files || []) as Express.Multer.File[];

  // Validate magic bytes for all files first
  for (const file of files) {
    if (!verifyImageMagicBytes(file.path)) {
      for (const f of files) {
        try { if (fs.existsSync(f.path)) fs.unlinkSync(f.path); } catch { /* ignore */ }
      }
      return fail(res, 'One or more uploaded files have an invalid image content signature', 422);
    }
  }

  // Local disk storage
  return ok(res, files.map((file, idx) => ({
    url: `/uploads/${file.filename}`,
    storagePath: null,
    altText: file.originalname,
    position: idx,
    isPrimary: idx === 0,
  })), 'Images uploaded locally');
});

adminRouter.post('/uploads/remote-url', async (req, res) => {
  const rawUrl = String(req.body?.url || '').trim();
  if (!rawUrl) return fail(res, 'Image URL is required', 422);

  const check = await validateSafeRemoteUrl(rawUrl);
  if (!check.safe) {
    return fail(res, `Remote URL blocked for security reasons: ${check.reason}`, 400);
  }

  try {
    const response = await fetch(rawUrl, {
      headers: { 'User-Agent': 'AuraStore-Image-Fetcher/2.0' },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) return fail(res, 'Failed to fetch remote image from source', 400);
    const contentType = response.headers.get('content-type') || '';
    if (!allowedMimes.some((mime) => contentType.toLowerCase().includes(mime))) {
      return fail(res, 'Remote resource is not a supported image type (JPEG, PNG, WebP)', 422);
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > 5 * 1024 * 1024) {
      return fail(res, 'Remote image exceeds maximum allowed size (5MB)', 413);
    }

    const buffer = Buffer.from(arrayBuffer);
    const ext = contentType.includes('png') ? '.png' : contentType.includes('webp') ? '.webp' : '.jpg';
    const filename = `${Date.now()}-${randomUUID()}${ext}`;
    const filePath = path.join(uploadRoot, filename);
    fs.writeFileSync(filePath, buffer);

    if (!verifyImageMagicBytes(filePath)) {
      fs.unlinkSync(filePath);
      return fail(res, 'Remote file content does not match valid image signature', 422);
    }

    return ok(res, { url: `/uploads/${filename}`, storagePath: null, altText: 'Remote image import', position: 0, isPrimary: false }, 'Remote image imported');
  } catch {
    return fail(res, 'Could not download remote image', 500);
  }
});

adminRouter.get('/categories', async (_req, res) => {
  const categories = await prisma.category.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { products: true } } } });
  return ok(res, categories.map((category) => ({ ...category, productCount: category._count.products, _count: undefined })));
});

adminRouter.post('/categories', async (req, res) => {
  const parsed = categoryInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid category information', 422, parsed.error.flatten());
  const category = await prisma.category.create({ data: parsed.data });
  return ok(res, category, 'Category created successfully', 201);
});

adminRouter.put('/categories/:id', async (req, res) => {
  const parsed = categoryInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid category information', 422, parsed.error.flatten());
  const category = await prisma.category.update({ where: { id: req.params.id }, data: parsed.data });
  return ok(res, category, 'Category updated successfully');
});

adminRouter.delete('/categories/:id', async (req, res) => {
  const productCount = await prisma.product.count({ where: { categoryId: req.params.id } });
  if (productCount > 0) return fail(res, 'Move or archive associated products before deleting this category', 409);
  await prisma.category.delete({ where: { id: req.params.id } });
  return ok(res, null, 'Category deleted successfully');
});

adminRouter.get('/inventory', async (_req, res) => {
  const inventory = await prisma.inventory.findMany({ include: { product: { include: { images: { orderBy: { position: 'asc' }, take: 1 }, category: true } } }, orderBy: { updatedAt: 'desc' } });
  return ok(res, inventory.map((item) => ({ ...item, availableQuantity: item.stockQuantity - item.reservedQuantity })));
});

adminRouter.patch('/inventory/:productId', async (req, res) => {
  const mode = String(req.body?.mode || 'set');
  const quantity = Number(req.body?.quantity);
  if (!Number.isInteger(quantity) || (mode === 'set' && quantity < 0) || !['set', 'increase', 'decrease'].includes(mode)) return fail(res, 'Valid adjustment mode and quantity are required', 422);
  const result = await prisma.$transaction(async (tx) => {
    const current = await tx.inventory.findUnique({ where: { productId: req.params.productId }, include: { product: true } });
    if (!current) throw new Error('Inventory not found');
    const next = mode === 'set' ? quantity : mode === 'increase' ? current.stockQuantity + Math.abs(quantity) : Math.max(0, current.stockQuantity - Math.abs(quantity));
    const inventory = await tx.inventory.update({ where: { productId: req.params.productId }, data: { stockQuantity: next } });
    await tx.inventoryAdjustment.create({ data: { productId: req.params.productId, type: mode === 'set' ? 'SET' : mode === 'increase' ? 'INCREASE' : 'DECREASE', quantity: next - current.stockQuantity, before: current.stockQuantity, after: next, reason: String(req.body?.reason || 'Admin adjustment') } });
    await tx.product.update({ where: { id: req.params.productId }, data: { status: next === 0 ? ProductStatus.OUT_OF_STOCK : current.product.status === ProductStatus.OUT_OF_STOCK ? ProductStatus.ACTIVE : current.product.status } });
    return inventory;
  }, { maxWait: 10000, timeout: 25000 });
  return ok(res, result, 'Inventory adjusted successfully');
});

adminRouter.get('/orders', async (req, res) => {
  const pagination = paginationSchema.parse(req.query);
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '');
  const where: Prisma.OrderWhereInput = {
    ...(search ? { OR: [{ orderNumber: { contains: search, mode: 'insensitive' } }, { customerName: { contains: search, mode: 'insensitive' } }, { customerEmail: { contains: search, mode: 'insensitive' } }] } : {}),
    ...(status ? { status: status as never } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.order.findMany({ where, include: { _count: { select: { items: true } } }, orderBy: { createdAt: req.query.sort === 'oldest' ? 'asc' : 'desc' }, skip: (pagination.page - 1) * pagination.limit, take: pagination.limit }),
    prisma.order.count({ where }),
  ]);
  return ok(res, { items: items.map((order) => ({ ...order, sequence: order.sequence.toString(), subtotal: Number(order.subtotal), discount: Number(order.discount), shipping: Number(order.shipping), tax: Number(order.tax), total: Number(order.total), itemCount: order._count.items })), pagination: { ...pagination, total, totalPages: Math.ceil(total / pagination.limit) } });
});

adminRouter.get('/orders/:id', async (req, res) => {
  const order = await prisma.order.findUnique({ where: { id: req.params.id }, include: { items: true, customer: true } });
  if (!order) return fail(res, 'Order not found', 404);
  return ok(res, { ...order, sequence: order.sequence.toString(), subtotal: Number(order.subtotal), discount: Number(order.discount), shipping: Number(order.shipping), tax: Number(order.tax), total: Number(order.total), items: order.items.map((item) => ({ ...item, unitPrice: Number(item.unitPrice), totalPrice: Number(item.totalPrice) })) });
});

adminRouter.patch('/orders/:id/status', async (req, res) => {
  const orderId = String(req.params.id);
  const parsed = orderUpdateSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid order update', 422, parsed.error.flatten());

  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });
  if (!existing) return fail(res, 'Order not found', 404);

  const ALLOWED_TRANSITIONS: Record<string, string[]> = {
    PENDING: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['PROCESSING', 'CANCELLED'],
    PROCESSING: ['PACKED', 'CANCELLED'],
    PACKED: ['SHIPPED', 'CANCELLED'],
    SHIPPED: ['DELIVERED', 'REFUNDED'],
    DELIVERED: ['REFUNDED'],
    CANCELLED: [],
    REFUNDED: [],
  };

  if (parsed.data.status && parsed.data.status !== existing.status) {
    const allowed = ALLOWED_TRANSITIONS[existing.status] || [];
    if (!allowed.includes(parsed.data.status)) {
      return fail(
        res,
        `Cannot transition order status from ${existing.status} to ${parsed.data.status}. Permitted transitions: ${allowed.join(', ') || 'None (terminal state)'}`,
        400
      );
    }
  }

  // Inventory restoration on cancellation before shipment
  const isCancelling = parsed.data.status === 'CANCELLED' && existing.status !== 'CANCELLED';
  const shouldRestock = isCancelling && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED'].includes(existing.status);

  const updated = await prisma.$transaction(async (tx) => {
    if (shouldRestock) {
      for (const item of existing.items) {
        if (item.productId) {
          await tx.$executeRaw`
            UPDATE "Inventory"
            SET "stockQuantity" = "stockQuantity" + ${item.quantity}
            WHERE "productId" = ${item.productId}
          `;
          await tx.inventoryAdjustment.create({
            data: {
              productId: item.productId,
              type: 'RESTOCK',
              quantity: item.quantity,
              before: 0,
              after: item.quantity,
              reason: `Order cancelled: ${existing.orderNumber}`,
            },
          });
        }
      }
    }

    return tx.order.update({
      where: { id: orderId },
      data: parsed.data,
    });
  });

  return ok(res, { ...updated, sequence: updated.sequence.toString(), total: Number(updated.total) }, 'Order updated successfully');
});

adminRouter.delete('/orders/:id', async (req, res) => {
  const orderId = String(req.params.id);
  const existing = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!existing) return fail(res, 'Order not found', 404);

  // If the order has not been shipped or cancelled yet, restore any reserved/allocated stock
  const shouldRestock = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED'].includes(existing.status);

  try {
    await prisma.$transaction(async (tx) => {
      if (shouldRestock) {
        for (const item of existing.items) {
          if (item.productId) {
            await tx.$executeRaw`
              UPDATE "Inventory"
              SET "stockQuantity" = "stockQuantity" + ${item.quantity}
              WHERE "productId" = ${item.productId}
            `;
            await tx.inventoryAdjustment.create({
              data: {
                productId: item.productId,
                type: 'RESTOCK',
                quantity: item.quantity,
                before: 0,
                after: item.quantity,
                reason: `Order deleted by admin: ${existing.orderNumber}`,
              },
            });
          }
        }
      }

      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.order.delete({ where: { id: orderId } });
    });

    return ok(res, null, `Order ${existing.orderNumber} deleted successfully`);
  } catch (err) {
    console.error('Order deletion error:', err);
    return fail(res, 'Failed to delete order', 500);
  }
});

adminRouter.get('/customers', async (req, res) => {
  const pagination = paginationSchema.parse(req.query);
  const search = String(req.query.search || '').trim();
  const where: Prisma.CustomerWhereInput = search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } : {};
  const [customers, total] = await Promise.all([
    prisma.customer.findMany({ where, include: { orders: { select: { id: true, total: true, createdAt: true, status: true }, orderBy: { createdAt: 'desc' } } }, orderBy: { createdAt: 'desc' }, skip: (pagination.page - 1) * pagination.limit, take: pagination.limit }),
    prisma.customer.count({ where }),
  ]);
  return ok(res, { items: customers.map((customer) => ({ ...customer, orderCount: customer.orders.length, totalSpent: customer.orders.filter((order) => !['CANCELLED', 'REFUNDED'].includes(order.status)).reduce((sum, order) => sum + Number(order.total), 0), lastOrder: customer.orders[0]?.createdAt })), pagination: { ...pagination, total, totalPages: Math.ceil(total / pagination.limit) } });
});

adminRouter.get('/customers/:id', async (req, res) => {
  const customer = await prisma.customer.findUnique({
    where: { id: req.params.id },
    include: {
      orders: {
        select: { id: true, orderNumber: true, total: true, status: true, paymentStatus: true, createdAt: true, items: { select: { id: true, productName: true, quantity: true, totalPrice: true } } },
        orderBy: { createdAt: 'desc' },
      },
      addresses: true,
    },
  });
  if (!customer) return fail(res, 'Customer not found', 404);
  const totalSpent = customer.orders.filter((order) => !['CANCELLED', 'REFUNDED'].includes(order.status)).reduce((sum, order) => sum + Number(order.total), 0);
  return ok(res, {
    ...customer,
    orderCount: customer.orders.length,
    totalSpent,
    lastOrder: customer.orders[0]?.createdAt,
  });
});

adminRouter.post('/customers', async (req, res) => {
  const parsed = customerInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid customer information', 422, parsed.error.flatten());
  const existing = await prisma.customer.findUnique({ where: { email: parsed.data.email } });
  if (existing) return fail(res, 'A customer with this email already exists', 409);
  const customer = await prisma.customer.create({
    data: {
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
    },
  });
  return ok(res, { ...customer, orderCount: 0, totalSpent: 0, lastOrder: null }, 'Customer created successfully', 201);
});

adminRouter.put('/customers/:id', async (req, res) => {
  const parsed = customerInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid customer information', 422, parsed.error.flatten());
  const duplicate = await prisma.customer.findFirst({
    where: { email: parsed.data.email, id: { not: req.params.id } },
  });
  if (duplicate) return fail(res, 'Another customer is already registered with this email', 409);
  try {
    const updated = await prisma.customer.update({
      where: { id: req.params.id },
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone || null,
      },
      include: {
        orders: { select: { id: true, total: true, createdAt: true, status: true }, orderBy: { createdAt: 'desc' } },
      },
    });
    return ok(res, {
      ...updated,
      orderCount: updated.orders.length,
      totalSpent: updated.orders.filter((order) => !['CANCELLED', 'REFUNDED'].includes(order.status)).reduce((sum, order) => sum + Number(order.total), 0),
      lastOrder: updated.orders[0]?.createdAt,
    }, 'Customer updated successfully');
  } catch {
    return fail(res, 'Customer not found or could not be updated', 404);
  }
});

adminRouter.delete('/customers/:id', async (req, res) => {
  const customerId = String(req.params.id);
  try {
    const existing = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!existing) return fail(res, 'Customer not found', 404);

    await prisma.$transaction(async (tx) => {
      // 1. Delete associated active customer sessions
      await tx.customerSession.deleteMany({ where: { customerId } });
      // 2. Delete customer saved delivery addresses
      await tx.address.deleteMany({ where: { customerId } });
      // 3. Unlink customer from product reviews (preserve review text with customerId = null)
      await tx.productReview.updateMany({ where: { customerId }, data: { customerId: null } });
      // 4. Unlink customer from past orders (preserve financial order records and order history)
      await tx.order.updateMany({ where: { customerId }, data: { customerId: null, accountId: null } });
      // 5. Delete customer record
      await tx.customer.delete({ where: { id: customerId } });
    });

    return ok(res, null, `Customer ${existing.name} removed successfully`);
  } catch (err) {
    console.error('Customer deletion error:', err);
    return fail(res, 'Customer could not be removed', 500);
  }
});

adminRouter.get('/coupons', async (_req, res) => ok(res, await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } })));
adminRouter.post('/coupons', async (req, res) => {
  const parsed = couponInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid coupon information', 422, parsed.error.flatten());
  return ok(res, await prisma.coupon.create({ data: parsed.data }), 'Coupon created successfully', 201);
});
adminRouter.put('/coupons/:id', async (req, res) => {
  const parsed = couponInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid coupon information', 422, parsed.error.flatten());
  return ok(res, await prisma.coupon.update({ where: { id: req.params.id }, data: parsed.data }), 'Coupon updated successfully');
});
adminRouter.delete('/coupons/:id', async (req, res) => {
  await prisma.coupon.delete({ where: { id: req.params.id } });
  return ok(res, null, 'Coupon deleted successfully');
});

adminRouter.get('/shipping-settings', async (_req, res) => {
  const settings = await prisma.shippingSettings.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
  return ok(res, shippingSettingsDto(settings));
});

adminRouter.put('/shipping-settings', async (req, res) => {
  const parsed = shippingSettingsSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid shipping settings', 422, parsed.error.flatten());
  const settings = await prisma.shippingSettings.upsert({
    where: { id: 'default' },
    update: parsed.data,
    create: { id: 'default', ...parsed.data },
  });
  return ok(res, shippingSettingsDto(settings), 'Shipping settings updated successfully');
});

adminRouter.get('/users', requireRole(AdminRole.SUPER_ADMIN), async (req, res) => {
  const search = String(req.query.search || '').trim();
  const where: Prisma.AdminUserWhereInput = search ? {
    OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ],
  } : {};
  const users = await prisma.adminUser.findMany({
    where,
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: 'desc' },
  });
  return ok(res, { items: users, total: users.length });
});

adminRouter.post('/users', requireRole(AdminRole.SUPER_ADMIN), async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const role = req.body?.role === 'SUPER_ADMIN' ? AdminRole.SUPER_ADMIN : req.body?.role === 'MANAGER' ? AdminRole.MANAGER : AdminRole.ADMIN;

  if (!name || !email || !password) return fail(res, 'Name, email, and password are required', 422);
  if (password.length < 8) return fail(res, 'Password must be at least 8 characters', 422);

  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing) return fail(res, 'A user with this email already exists', 409);

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.adminUser.create({
    data: { name, email, passwordHash, role, active: true },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  });
  return ok(res, user, 'Staff member created successfully', 201);
});

adminRouter.put('/users/:id', requireRole(AdminRole.SUPER_ADMIN), async (req, res) => {
  const targetId = String(req.params.id);
  const currentUserId = req.admin!.sub;

  if (targetId === currentUserId) {
    if (req.body?.role && req.body.role !== AdminRole.SUPER_ADMIN) {
      return fail(res, 'Super Administrators cannot demote their own account role', 400);
    }
    if (req.body?.active === false) {
      return fail(res, 'Super Administrators cannot deactivate their own account', 400);
    }
  }

  const name = req.body?.name ? String(req.body.name).trim() : undefined;
  const email = req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined;
  const role = req.body?.role && Object.values(AdminRole).includes(req.body.role) ? req.body.role : undefined;
  const active = typeof req.body?.active === 'boolean' ? req.body.active : undefined;

  try {
    const user = await prisma.adminUser.update({
      where: { id: targetId },
      data: { ...(name ? { name } : {}), ...(email ? { email } : {}), ...(role ? { role } : {}), ...(active !== undefined ? { active } : {}) },
      select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
    });
    return ok(res, user, 'User updated successfully');
  } catch {
    return fail(res, 'User not found or could not be updated', 404);
  }
});

adminRouter.delete('/users/:id', requireRole(AdminRole.SUPER_ADMIN), async (req, res) => {
  const targetId = String(req.params.id);
  const currentUserId = req.admin!.sub;

  if (targetId === currentUserId) {
    return fail(res, 'You cannot delete your own administrator account', 400);
  }

  const target = await prisma.adminUser.findUnique({ where: { id: targetId } });
  if (!target) return fail(res, 'User not found', 404);

  if (target.role === AdminRole.SUPER_ADMIN) {
    const activeSuperAdminCount = await prisma.adminUser.count({
      where: { role: AdminRole.SUPER_ADMIN, active: true },
    });
    if (activeSuperAdminCount <= 1) {
      return fail(res, 'Cannot delete the final active Super Administrator', 400);
    }
  }

  try {
    await prisma.adminUser.delete({ where: { id: targetId } });
    return ok(res, null, 'User deleted successfully');
  } catch {
    return fail(res, 'User not found or could not be removed', 404);
  }
});

adminRouter.patch('/users/:id/toggle-status', requireRole(AdminRole.SUPER_ADMIN), async (req, res) => {
  const targetId = String(req.params.id);
  const currentUserId = req.admin!.sub;

  if (targetId === currentUserId) {
    return fail(res, 'You cannot toggle your own active status', 400);
  }

  try {
    const user = await prisma.adminUser.findUnique({ where: { id: targetId } });
    if (!user) return fail(res, 'User not found', 404);

    if (user.active && user.role === AdminRole.SUPER_ADMIN) {
      const activeSuperAdminCount = await prisma.adminUser.count({
        where: { role: AdminRole.SUPER_ADMIN, active: true },
      });
      if (activeSuperAdminCount <= 1) {
        return fail(res, 'Cannot deactivate the final active Super Administrator', 400);
      }
    }

    const updated = await prisma.adminUser.update({
      where: { id: targetId },
      data: { active: !user.active },
      select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
    });
    return ok(res, updated, 'User status toggled successfully');
  } catch {
    return fail(res, 'Could not toggle user status', 404);
  }
});

