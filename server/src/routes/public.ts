import { Router } from 'express';
import { z } from 'zod';
import { Prisma, ProductStatus, CouponType } from '../../../generated/prisma/client.js';
import { prisma } from '../db.js';
import { fail, ok, publicProductDto, productInclude } from '../utils.js';
import { orderInputSchema, paginationSchema } from '../validation.js';
import { calculateShipping, shippingSettingsDto } from '../shipping.js';
import { optionalCustomer, requireCustomer } from '../middleware/auth.js';
import { accountOrdersWhere, isAccountOrder } from '../orderAccess.js';
import { liveSnapshot, publicView } from '../storefront.js';
import { lookBundleDiscount } from '../../../shared/lookBundle.js';
import type { StorefrontPayload } from '../../../shared/storefront.js';

export const publicRouter = Router();

publicRouter.get('/shipping-settings', async (_req, res) => {
  const settings = await prisma.shippingSettings.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
  return ok(res, shippingSettingsDto(settings));
});

publicRouter.get('/products', async (req, res) => {
  const pagination = paginationSchema.parse(req.query);
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'featured';
  const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
  const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
  const featured = req.query.featured === 'true';
  const inStock = req.query.inStock === 'true';

  const where: Prisma.ProductWhereInput = {
    status: ProductStatus.ACTIVE,
    ...(featured ? { featured: true } : {}),
    ...(category ? { category: { OR: [{ slug: category.toLowerCase() }, { name: { equals: category, mode: 'insensitive' } }] } } : {}),
    ...(search ? { OR: [
      { name: { contains: search, mode: 'insensitive' } },
      { sku: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { tags: { has: search.toLowerCase() } },
    ] } : {}),
    ...((minPrice != null || maxPrice != null) ? { price: { gte: minPrice, lte: maxPrice } } : {}),
    ...(inStock ? { inventory: { stockQuantity: { gt: 0 } } } : {}),
  };

  const orderBy: Prisma.ProductOrderByWithRelationInput =
    sort === 'price_asc' || sort === 'price-asc' ? { price: 'asc' } :
    sort === 'price_desc' || sort === 'price-desc' ? { price: 'desc' } :
    sort === 'newest' ? { createdAt: 'desc' } :
    sort === 'rating' ? { rating: 'desc' } : { featured: 'desc' };

  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where,
      include: productInclude,
      orderBy,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
    }),
    prisma.product.count({ where }),
  ]);

  return ok(res, {
    items: items.map(publicProductDto),
    pagination: { page: pagination.page, limit: pagination.limit, total, totalPages: Math.ceil(total / pagination.limit) },
  });
});

publicRouter.get('/products/slug/:slug', async (req, res) => {
  const product = await prisma.product.findFirst({
    where: { slug: req.params.slug, status: ProductStatus.ACTIVE },
    include: productInclude,
  });
  if (!product) return fail(res, 'Product not found', 404);
  return ok(res, publicProductDto(product));
});

publicRouter.get('/products/:id', async (req, res) => {
  const product = await prisma.product.findFirst({
    where: { id: req.params.id, status: ProductStatus.ACTIVE },
    include: productInclude,
  });
  if (!product) return fail(res, 'Product not found', 404);
  return ok(res, publicProductDto(product));
});

publicRouter.get('/categories', async (_req, res) => {
  const categories = await prisma.category.findMany({
    where: { active: true },
    orderBy: { name: 'asc' },
    include: { _count: { select: { products: { where: { status: ProductStatus.ACTIVE } } } } },
  });
  return ok(res, categories.map((category) => ({ ...category, productCount: category._count.products, _count: undefined })));
});

publicRouter.get('/categories/:slug/products', async (req, res) => {
  req.query.category = req.params.slug;
  const category = await prisma.category.findUnique({ where: { slug: req.params.slug } });
  if (!category?.active) return fail(res, 'Category not found', 404);
  const products = await prisma.product.findMany({ where: { categoryId: category.id, status: ProductStatus.ACTIVE }, include: productInclude });
  return ok(res, { category, items: products.map(publicProductDto) });
});

publicRouter.post('/coupons/validate', async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const subtotal = Number(req.body?.subtotal || 0);
  const coupon = await prisma.coupon.findUnique({ where: { code } });
  const now = new Date();
  if (!coupon || !coupon.active || (coupon.startDate && coupon.startDate > now) || (coupon.endDate && coupon.endDate < now) ||
      (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) ||
      (coupon.minimumOrder != null && subtotal < Number(coupon.minimumOrder))) {
    return fail(res, 'Coupon is invalid or unavailable', 422);
  }
  let discount = coupon.type === CouponType.PERCENTAGE ? subtotal * Number(coupon.value) / 100 : Number(coupon.value);
  if (coupon.maximumDiscount != null) discount = Math.min(discount, Number(coupon.maximumDiscount));
  return ok(res, { code: coupon.code, discount: Math.min(subtotal, Math.round(discount)), type: coupon.type, value: Number(coupon.value) });
});

const formatOrderResponse = (order: any, userId?: string) => {
  const statusMap: Record<string, 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled'> = {
    PENDING: 'Processing',
    CONFIRMED: 'Processing',
    PROCESSING: 'Processing',
    PACKED: 'Processing',
    SHIPPED: 'Shipped',
    DELIVERED: 'Delivered',
    CANCELLED: 'Cancelled',
    REFUNDED: 'Cancelled',
  };

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    date: order.createdAt,
    userId: userId || order.customerId || order.accountId || '',
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    customerPhone: order.customerPhone,
    shippingAddress: order.shippingAddress,
    deliveryMethod: order.deliveryMethod,
    paymentMethod: order.paymentMethod,
    items: (order.items || []).map((item: any) => ({
      productId: item.productId || '',
      productName: item.productName,
      productImage: item.productImage || '',
      price: Number(item.unitPrice),
      quantity: item.quantity,
      selectedSize: item.selectedSize || undefined,
      selectedColor: item.selectedColor || undefined,
      total: Number(item.totalPrice),
    })),
    subtotal: Number(order.subtotal),
    tax: Number(order.tax),
    shippingFee: Number(order.shipping),
    discount: Number(order.discount),
    couponCode: order.couponCode || undefined,
    total: Number(order.total),
    status: statusMap[order.status] || 'Processing',
    estimatedDelivery: order.estimatedDelivery?.toISOString().split('T')[0] || order.createdAt.toISOString().split('T')[0],
  };
};

// POST /api/orders/history - Secure against IDOR
publicRouter.post('/orders/history', optionalCustomer, async (req, res) => {
  // If authenticated as customer, only return orders placed from their account
  if (req.customer) {
    const orders = await prisma.order.findMany({
      where: accountOrdersWhere(req.customer),
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });
    return ok(res, orders.map((order) => formatOrderResponse(order, req.customer!.sub)));
  }

  // If not authenticated, reject access - clients must authenticate to access order history
  return fail(res, 'Authentication required to view order history. For individual orders, use order tracking.', 401);
});

// POST /api/orders/track - Guest order lookup by exact orderNumber and customerEmail
publicRouter.post('/orders/track', async (req, res) => {
  const orderNumber = String(req.body?.orderNumber || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (!orderNumber || !email || !email.includes('@')) {
    return fail(res, 'Both order number and customer email are required to track an order', 422);
  }

  const order = await prisma.order.findFirst({
    where: {
      orderNumber: { equals: orderNumber, mode: 'insensitive' },
      customerEmail: { equals: email, mode: 'insensitive' },
    },
    include: { items: true },
  });

  if (!order) {
    return fail(res, 'No matching order found with the provided details', 404);
  }

  return ok(res, formatOrderResponse(order));
});

// GET /api/orders/:id - Retrieve order with ownership verification
publicRouter.get('/orders/:id', optionalCustomer, async (req, res) => {
  const orderId = String(req.params.id);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!order) return fail(res, 'Order not found', 404);

  if (req.customer) {
    if (!isAccountOrder(order, req.customer)) {
      return fail(res, 'Access denied: You do not have permission to view this order', 403);
    }
  } else {
    return fail(res, 'Authentication required to view order details', 401);
  }

  return ok(res, formatOrderResponse(order));
});

// POST /api/orders - Checkout with Concurrency Safety, Inventory Locks & Idempotency
publicRouter.post('/orders', optionalCustomer, async (req, res) => {
  const parsed = orderInputSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid checkout information', 422, parsed.error.flatten());
  const input = parsed.data;

  const idempotencyKey = (
    (req.headers['x-idempotency-key'] as string) ||
    (req.body?.idempotencyKey as string) ||
    ''
  ).trim();

  // Idempotency check: Return existing order if key was already processed
  if (idempotencyKey) {
    const existing = await prisma.order.findUnique({
      where: { idempotencyKey },
      include: { items: true },
    });
    if (existing) {
      return ok(res, formatOrderResponse(existing), 'Existing order retrieved');
    }
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const quantities = new Map<string, number>();
      for (const item of input.items) quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);

      const products = await tx.product.findMany({
        where: { id: { in: [...quantities.keys()] }, status: ProductStatus.ACTIVE },
        include: productInclude,
      });
      if (products.length !== quantities.size) throw new Error('One or more products are unavailable');

      // Check stock availability
      for (const product of products) {
        const requested = quantities.get(product.id) || 0;
        const available = (product.inventory?.stockQuantity || 0) - (product.inventory?.reservedQuantity || 0);
        if (requested > available) throw new Error(`Only ${available} units of ${product.name} remain in stock`);
      }

      const subtotal = input.items.reduce((total, item) => {
        const product = products.find((candidate) => candidate.id === item.productId)!;
        return total + Number(product.price) * item.quantity;
      }, 0);

      // Try the Look bundle: priced here from the live look and live product prices, never from the client.
      let bundle = { sets: 0, base: 0, discount: 0 };
      if (input.lookId) {
        const live = await liveSnapshot(tx);
        const look = live
          ? publicView(live.payload as unknown as StorefrontPayload)
              .sections.filter((s) => s.type === 'RUNWAY_LOOKS')
              .flatMap((s) => s.looks)
              .find((l) => l.id === input.lookId)
          : undefined;
        if (!look) throw new Error('This look\'s bundle offer has ended. Your bag is still there; place the order again to pay the regular price.');
        bundle = lookBundleDiscount(
          { productIds: look.pins.map((p) => p.productId), discountType: look.discountType, discountValue: look.discountValue },
          input.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: Number(products.find((candidate) => candidate.id === item.productId)!.price),
          })),
        );
      }

      // A coupon applies to the rest of the order: everything except the bundled pieces.
      const couponBase = subtotal - bundle.base;
      let discount = 0;
      let coupon = null;
      if (input.couponCode) {
        coupon = await tx.coupon.findUnique({ where: { code: input.couponCode.trim().toUpperCase() } });
        const now = new Date();
        if (
          !coupon ||
          !coupon.active ||
          (coupon.startDate && coupon.startDate > now) ||
          (coupon.endDate && coupon.endDate < now) ||
          (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) ||
          (coupon.minimumOrder != null && subtotal < Number(coupon.minimumOrder))
        ) {
          throw new Error('Coupon is no longer valid or usage limit reached');
        }
        discount = coupon.type === CouponType.PERCENTAGE ? (couponBase * Number(coupon.value)) / 100 : Number(coupon.value);
        if (coupon.maximumDiscount != null) discount = Math.min(discount, Number(coupon.maximumDiscount));
        discount = Math.min(couponBase, Math.round(discount));
      }
      discount += bundle.discount;

      const settings = await tx.shippingSettings.upsert({ where: { id: 'default' }, update: {}, create: { id: 'default' } });
      const itemCount = input.items.reduce((sum, item) => sum + item.quantity, 0);
      const shipping = calculateShipping(settings, subtotal, itemCount, input.customer.deliveryRegion, input.deliveryMethod);
      const tax = Math.round(Math.max(0, subtotal - discount) * Number(settings.taxRate));
      const total = subtotal - discount + shipping + tax;

      // Associate the customer record for this email. A registered account's details are never
      // overwritten from checkout: anyone can type any email at checkout.
      const email = input.customer.email.toLowerCase();
      const registered = await tx.customer.findFirst({ where: { email, passwordHash: { not: null } } });
      const customer = registered ?? await tx.customer.upsert({
        where: { email },
        update: { name: input.customer.fullName, phone: input.customer.phone },
        create: { name: input.customer.fullName, email, phone: input.customer.phone, active: true },
      });

      const orderNumber = `AURA-${new Date().getFullYear()}-${String(Date.now()).slice(-8)}`;
      const estimated = new Date(Date.now() + (input.deliveryMethod === 'express' ? 2 : 4) * 86400000);

      const customerId = req.customer?.sub || customer.id;

      // Atomic conditional stock decrement at database level - NEVER negative inventory
      for (const product of products) {
        const quantity = quantities.get(product.id) || 0;
        const before = product.inventory?.stockQuantity || 0;
        const updateCount = await tx.$executeRaw`
          UPDATE "Inventory"
          SET "stockQuantity" = "stockQuantity" - ${quantity}
          WHERE "productId" = ${product.id} AND "stockQuantity" >= ${quantity}
        `;
        if (updateCount === 0) {
          throw new Error(`Insufficient stock available for ${product.name}`);
        }
        await tx.inventoryAdjustment.create({
          data: {
            productId: product.id,
            type: 'SALE',
            quantity: -quantity,
            before,
            after: before - quantity,
            reason: orderNumber,
          },
        });
      }

      // Atomic conditional coupon update - NEVER exceed usage limits under race conditions
      if (coupon) {
        const updateCount = await tx.$executeRaw`
          UPDATE "Coupon"
          SET "usedCount" = "usedCount" + 1
          WHERE "id" = ${coupon.id}
            AND "active" = true
            AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")
        `;
        if (updateCount === 0) {
          throw new Error('Coupon usage limit has been reached');
        }
      }

      const order = await tx.order.create({
        data: {
          orderNumber,
          idempotencyKey: idempotencyKey || null,
          customerId,
          // Only the signed-in session decides which account an order belongs to; the request body can't.
          accountId: req.customer?.sub,
          accountEmail: req.customer?.email,
          status: 'PENDING',
          paymentStatus: input.paymentMethod === 'cod' ? 'UNPAID' : 'PENDING',
          paymentMethod: input.paymentMethod,
          deliveryMethod: input.deliveryMethod,
          subtotal,
          discount,
          shipping,
          tax,
          total,
          shippingAddress: input.customer,
          customerName: input.customer.fullName,
          customerEmail: input.customer.email,
          customerPhone: input.customer.phone,
          couponCode: coupon?.code,
          notes: input.notes,
          estimatedDelivery: estimated,
          items: {
            create: input.items.map((item) => {
              const product = products.find((candidate) => candidate.id === item.productId)!;
              return {
                productId: product.id,
                productName: product.name,
                productSku: product.sku,
                productImage: product.images[0]?.url,
                selectedSize: item.selectedSize,
                selectedColor: item.selectedColor || Prisma.JsonNull,
                quantity: item.quantity,
                unitPrice: product.price,
                totalPrice: Number(product.price) * item.quantity,
              };
            }),
          },
        },
        include: { items: true },
      });

      return order;
    }, { maxWait: 10000, timeout: 30000 });

    return ok(res, formatOrderResponse(result), 'Order created successfully', 201);
  } catch (error) {
    // Handle concurrent duplicate submission with same idempotencyKey
    if (idempotencyKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.order.findUnique({
        where: { idempotencyKey },
        include: { items: true },
      });
      if (existing) {
        return ok(res, formatOrderResponse(existing), 'Existing order retrieved');
      }
    }
    const message = error instanceof Error ? error.message : 'Order could not be created';
    return fail(res, message, 409);
  }
});

// Reviews API
publicRouter.get('/products/:id/reviews', async (req, res) => {
  const reviews = await prisma.productReview.findMany({
    where: { productId: String(req.params.id) },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return ok(res, reviews);
});

publicRouter.post('/products/:id/reviews', requireCustomer, async (req, res) => {
  const reviewSchema = z.object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(5, 'Review comment must be at least 5 characters').max(1000),
  });

  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 'Invalid review submission', 422, parsed.error.flatten());
  const productId = String(req.params.id);
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) return fail(res, 'Product not found', 404);

  // Server-side Verified Buyer verification: check if customer has a fulfilled order for this product
  const pastOrder = await prisma.orderItem.findFirst({
    where: {
      productId: product.id,
      order: {
        OR: [
          { customerId: req.customer!.sub },
          { customerEmail: { equals: req.customer!.email, mode: 'insensitive' } },
        ],
        status: { in: ['DELIVERED', 'SHIPPED', 'CONFIRMED', 'PROCESSING'] },
      },
    },
  });
  const verifiedPurchase = Boolean(pastOrder);

  const customer = await prisma.customer.findUnique({ where: { id: req.customer!.sub } });
  const authorName = customer?.name || req.customer!.email.split('@')[0];

  const review = await prisma.productReview.create({
    data: {
      productId: product.id,
      customerId: req.customer!.sub,
      userName: authorName,
      rating: parsed.data.rating,
      comment: parsed.data.comment,
      verifiedPurchase,
    },
  });

  // Re-calculate aggregate rating
  const aggregates = await prisma.productReview.aggregate({
    where: { productId: product.id },
    _avg: { rating: true },
    _count: true,
  });

  await prisma.product.update({
    where: { id: product.id },
    data: {
      rating: aggregates._avg.rating || parsed.data.rating,
      reviewCount: aggregates._count,
    },
  });

  return ok(res, review, 'Review submitted successfully', 201);
});

