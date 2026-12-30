const express = require("express");
const { createApiResponse } = require("@smo/shared");
const { asyncHandler } = require("../../middleware/async-handler");
const { getPrismaClient } = require("../../lib/prisma");
const { decrypt } = require("../../lib/encryption");
const { billingGuard } = require("../../middleware/billing-guard");
const { publicMenuCache } = require("../../lib/cache");
const { createOrder } = require("../orders/order-service");
const { verifyCheckoutPayment, handleRazorpayWebhook } = require("../payments/payment-service");
const { rateLimit } = require("../../lib/rate-limit");
const { createWaiterCall, getTableCallStatus, cancelWaiterCall } = require("../waiter-calls/waiter-call-service");
const { createHttpError } = require("../../middleware/error-handler");
const { publicNotificationRouter } = require("../notifications/notification-routes");

const router = express.Router();

// 4-digit PINs are guessable, so cap attempts per client and per table
const pinAttemptLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyFn: (req) => `${req.ip}:${req.params.storeId}:${req.params.tableNumber}`,
  message: "Too many PIN attempts. Please ask your waiter for help."
});
const orderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyFn: (req) => `${req.ip}:${req.params.storeId}`,
  message: "Too many orders from this device. Please wait a minute."
});

// The site's contact form: a few per visitor, and a ceiling for everyone together so nobody can flood the inbox
const visitorIp = (req) => String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
const leadLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 5, keyFn: visitorIp, message: "Too many requests. Please try again in a few minutes." });
const leadCeiling = rateLimit({ windowMs: 60 * 60 * 1000, max: 100, keyFn: () => "all", message: "We can't take requests right now. Please email us." });

function readTableToken(req) {
  return req.headers['x-table-session-token'] || req.query.sessionToken || req.query.clientToken || null;
}

router.use("/notifications", publicNotificationRouter);

// ---------------------------------------------------------
// Marketing site
// ---------------------------------------------------------
// GET /api/public/plans  (the plans on sale, exactly as the admin panel has them)
router.get("/plans", asyncHandler(async (_req, res) => {
  const { getPlans } = require("../billing/subscription-service");
  const plans = (await getPlans()).map(({ id, name, price, currency, maxStores, interval, description, features }) => (
    { id, name, price, currency, maxStores, interval, description, features }
  ));
  res.set("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=600");
  res.json(createApiResponse(plans));
}));

// POST /api/public/leads  { restaurant, name, phone, email?, city, stores, message?, website? }
router.post("/leads", leadLimiter, leadCeiling, asyncHandler(async (req, res) => {
  // People never see the "website" field; bots fill it in. Answer as usual, send nothing.
  if (req.body?.website) return res.status(201).json(createApiResponse({ received: true }));
  res.status(201).json(createApiResponse(await require("../leads/leads-service").submitLead(req.body)));
}));

// ---------------------------------------------------------
// Slug Resolution (Unprotected by billing guard so customers can see basic info)
// ---------------------------------------------------------
router.get("/resolve/:brandSlug", asyncHandler(async (req, res) => {
  const prisma = getPrismaClient();
  const tenant = await prisma.tenant.findUnique({
    where: { slug: req.params.brandSlug },
    select: { id: true, name: true, slug: true, logo: true, brandColor: true, description: true, status: true,
      stores: {
        where: { status: 'ACTIVE' },
        select: { id: true, name: true, slug: true, address: true, banner: true }
      }
    }
  });

  if (!tenant) return res.status(404).json(createApiResponse(null, "Brand not found"));
  res.set("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
  res.json(createApiResponse(tenant));
}));

// GET /api/public/brands/:brandSlug/logo
// The brand's own logo served from our API, so printable QR cards can include it even when the
// image host (e.g. Pinterest) doesn't allow other sites to use it. Only ever fetches the URL saved
// on that brand, never one from the request.
const brandLogoCache = new Map(); // logo URL -> { at, type, body } (a new logo is fetched fresh)
const BRAND_LOGO_TTL_MS = 10 * 60 * 1000;
const BRAND_LOGO_MAX_BYTES = 2 * 1024 * 1024;
router.get("/brands/:brandSlug/logo", asyncHandler(async (req, res) => {
  const slug = String(req.params.brandSlug || '').toLowerCase();
  const tenant = await getPrismaClient().tenant.findUnique({ where: { slug }, select: { logo: true } });
  const logoUrl = tenant?.logo?.trim();
  if (!logoUrl || !/^https?:\/\//i.test(logoUrl)) throw createHttpError(404, "This brand has no logo");

  let entry = brandLogoCache.get(logoUrl);
  if (!entry || Date.now() - entry.at > BRAND_LOGO_TTL_MS) {
    let upstream;
    try {
      upstream = await fetch(logoUrl, { signal: AbortSignal.timeout(5000), redirect: 'follow' });
    } catch {
      throw createHttpError(404, "The brand logo couldn't be loaded");
    }
    const type = upstream.headers.get('content-type') || '';
    const declared = Number(upstream.headers.get('content-length') || 0);
    if (!upstream.ok || !type.startsWith('image/') || declared > BRAND_LOGO_MAX_BYTES) {
      throw createHttpError(404, "The brand logo couldn't be loaded");
    }
    const body = Buffer.from(await upstream.arrayBuffer());
    if (body.length > BRAND_LOGO_MAX_BYTES) throw createHttpError(404, "The brand logo is too large");
    entry = { at: Date.now(), type, body };
    brandLogoCache.set(logoUrl, entry);
  }
  res.set('Content-Type', entry.type);
  res.set('Cache-Control', 'public, max-age=3600');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(entry.body);
}));

// GET /api/public/venues/:slug — a mall / food court page: one card per counter
router.get("/venues/:slug", asyncHandler(async (req, res) => {
  const { getPublicVenue } = require("../venues/venue-service");
  res.set("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
  res.json(createApiResponse(await getPublicVenue(req.params.slug)));
}));

router.get("/resolve/:brandSlug/:storeSlug", asyncHandler(async (req, res) => {
  const prisma = getPrismaClient();
  const store = await prisma.store.findFirst({
    where: {
      slug: req.params.storeSlug,
      tenant: { slug: req.params.brandSlug }
    },
    include: {
      tenant: {
        select: { id: true, name: true, slug: true, logo: true, brandColor: true, status: true, offlineUpiId: true,
          paymentGateways: {
            where: { provider: 'RAZORPAY', isActive: true },
            select: { merchantId: true, apiKey: true }
          }
        }
      },
      tables: {
        where: { isActive: true },
        select: { tableNumber: true, area: true }
      },
      venue: { select: { name: true, slug: true, isActive: true } }
    }
  });

  if (!store) return res.status(404).json(createApiResponse(null, "Store not found"));
  // Suspended or disabled stores show "not taking orders" instead of their menu
  if (store.status !== "ACTIVE") {
    return res.status(403).json(createApiResponse(null, `${store.name} isn't taking orders right now. Please ask the staff.`));
  }

  const onlineInPlan = await require("../billing/entitlements-service").storeHasFeature(store.id, "ONLINE_PAYMENTS");
  const razorpayGateway = onlineInPlan ? store.tenant.paymentGateways?.[0] : null;
  const responseData = {
    ...store,
    // How guests can pay upfront: online (Razorpay), UPI to the store's own ID (staff confirm),
    // or at the counter (counter stores that allow it)
    paymentOptions: {
      online: !!razorpayGateway,
      upi: Boolean(store.offlineUpiId || store.tenant.offlineUpiId),
      payAtCounter: store.serviceMode === 'COUNTER' && store.payAtCounter
    },
    razorpayConfigured: !!razorpayGateway,
    razorpayKeyId: razorpayGateway?.apiKey ? decrypt(razorpayGateway.apiKey) : null
  };
  delete responseData.tenant.paymentGateways; // Clean up response
  delete responseData.tenant.offlineUpiId;

  res.set("Cache-Control", "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
  res.json(createApiResponse(responseData));
}));

// ---------------------------------------------------------
// SaaS Kill Switch: Protects ALL public Store interactions
// (If rent isn't paid, QR menus go offline)
// ---------------------------------------------------------
router.all("/stores/:storeId/*", billingGuard);

// GET /api/public/stores/:storeId/menu
router.get("/stores/:storeId/menu", asyncHandler(async (req, res) => {
  const { storeId } = req.params;
  await require("../inventory/advanced-inventory-service").postDueStandingDeliveries(storeId).catch(() => {});

  // A special menu (New Year, happy hour) goes on top of the normal one, as sold at this moment
  const send = async (menu) => {
    const { categories, info } = await require("../menu/special-menu-service").menuNow(storeId, menu);
    // Guests see the usual price only when the special one is lower
    for (const dish of categories.flatMap(c => c.items)) if (dish.normalPrice < dish.price) delete dish.normalPrice;
    // Never kept past the moment the menu changes
    const soon = info.nextChangeInMs != null && info.nextChangeInMs < 180000;
    res.set("Cache-Control", soon ? "no-store" : "public, max-age=30, s-maxage=60, stale-while-revalidate=120");
    res.json(createApiResponse(categories, info));
  };

  const cachedMenu = publicMenuCache.get(storeId);
  if (cachedMenu) return send(cachedMenu);

  const prisma = getPrismaClient();

  // Retrieve categories and items where BOTH isManuallyDisabled and isSystemDisabled are false.
  // The POS-only "open" dish (custom dishes) and its category never appear to guests.
  const { SYSTEM_OPEN_ITEM_NAME, SYSTEM_OPEN_CATEGORY_NAME } = require("../menu/system-items");
  const categories = await prisma.menuCategory.findMany({
    where: { storeId, name: { not: SYSTEM_OPEN_CATEGORY_NAME } },
    orderBy: { sortOrder: 'asc' },
    include: {
      items: {
        where: {
          isManuallyDisabled: false,
          isSystemDisabled: false,
          name: { not: SYSTEM_OPEN_ITEM_NAME }
        },
        include: {
          modifierGroups: {
            include: {
              options: true
            }
          }
        }
      }
    }
  });

  // Filter out categories that end up with no items after filtering; dishes carry their
  // average rating when the store shows ratings and enough guests have rated them
  const { decorateMenuRatings } = require("../reviews/review-service");
  const populatedCategories = await decorateMenuRatings(storeId, categories.filter(category => category.items.length > 0));

  publicMenuCache.set(storeId, populatedCategories);
  await send(populatedCategories);
}));

// POST /api/public/stores/:storeId/orders
router.post("/stores/:storeId/orders", orderLimiter, asyncHandler(async (req, res) => {
  const prisma = getPrismaClient();
  let tableId = req.body.tableId;
  // Counter stores (malls, food courts) take takeaway orders without a table
  const mode = await prisma.store.findUnique({ where: { id: req.params.storeId }, select: { serviceMode: true } });
  const isCounter = mode?.serviceMode === 'COUNTER';

  if (!isCounter && !tableId && req.body.tableNumber) {
    const table = await prisma.table.findUnique({
      where: { 
        storeId_tableNumber: { 
          storeId: req.params.storeId, 
          tableNumber: parseInt(req.body.tableNumber) 
        } 
      }
    });
    if (table) {
      tableId = table.id;
    }
  }

  if (!isCounter && !tableId) {
    throw createHttpError(400, "Invalid or missing table number. Please re-scan your table QR code.");
  }

  // Attempt to decode Authorization header for pre-paid authenticated orders
  let actor = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      const token = authHeader.split(' ')[1];
      const decoded = verifyJwt(token);
      if (decoded && decoded.sub) {
        actor = await prisma.user.findUnique({ where: { id: decoded.sub } });
      }
    } catch (err) {
      console.error("Failed to decode optional public auth token:", err.message);
    }
  }

  const payload = { ...req.body, tableId };
  const result = await createOrder(req.params.storeId, actor, 'QR_MENU', payload);
  res.status(201).json(createApiResponse(result));
}));

// GET /api/public/stores/:storeId/orders/me
router.get("/stores/:storeId/orders/me", asyncHandler(async (req, res) => {
  let actor = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      const token = authHeader.split(' ')[1];
      const decoded = verifyJwt(token);
      if (decoded && decoded.sub) {
        const prisma = getPrismaClient();
        actor = await prisma.user.findUnique({ where: { id: decoded.sub } });
      }
    } catch (err) {}
  }
  
  const sessionId = req.query.sessionId;
  
  if ((!actor || actor.role !== 'CUSTOMER') && !sessionId) {
    return res.status(401).json(createApiResponse(null, "Unauthorized"));
  }
  
  const prisma = getPrismaClient();
  const whereClause = {
    storeId: req.params.storeId,
    OR: [
      { status: { in: ['PENDING_VERIFICATION', 'PROCESSING', 'READY', 'SERVED'] } },
      // Waiting for the guest's UPI payment to be confirmed, or for them to pay at the counter
      { status: 'PENDING_PAYMENT', guestPayMethod: { in: ['UPI', 'COUNTER'] } }
    ]
  };
  
  if (actor) {
    whereClause.customerId = actor.id;
  } else {
    whereClause.sessionId = sessionId;
  }
  
  const orders = await prisma.order.findMany({
    where: whereClause,
    orderBy: { createdAt: 'desc' }
  });

  // UPI orders: where the guest's payment stands (and what to pay with if they haven't yet)
  const upiOrderIds = orders.filter(o => o.guestPayMethod === 'UPI').map(o => o.id);
  if (upiOrderIds.length > 0) {
    const { guestUpiView, resolveOfflineUpi, loadStore } = require("../payments/payment-service");
    const [payments, store] = await Promise.all([
      prisma.payment.findMany({ where: { orderId: { in: upiOrderIds }, fromGuest: true }, orderBy: { createdAt: 'asc' } }),
      loadStore(prisma, req.params.storeId)
    ]);
    const upi = resolveOfflineUpi(store);
    const latest = new Map(payments.map(p => [p.orderId, p]));
    for (const o of orders) {
      if (latest.has(o.id)) o.guestUpi = guestUpiView(latest.get(o.id), upi, o);
    }
  }

  res.json(createApiResponse(orders));
}));

// POST /api/public/stores/:storeId/orders/:orderId/upi-paid  { sessionId?, reference? }
// The guest says they paid by UPI (optionally with the 12-digit reference); a cashier confirms it
router.post("/stores/:storeId/orders/:orderId/upi-paid", orderLimiter, asyncHandler(async (req, res) => {
  let customerId = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      customerId = verifyJwt(authHeader.split(' ')[1])?.sub || null;
    } catch { /* guest without an account */ }
  }
  const { claimGuestUpiPayment } = require("../payments/payment-service");
  const result = await claimGuestUpiPayment(req.params.storeId, req.params.orderId, { sessionId: req.body?.sessionId, customerId }, req.body || {});
  res.json(createApiResponse(result));
}));

// GET /api/public/customer/stream
router.get("/customer/stream", (req, res) => {
  const token = req.query.token;
  const sessionId = req.query.sessionId;
  
  if (!token && !sessionId) {
    return res.status(401).json(createApiResponse(null, "Missing token or sessionId"));
  }
  
  const { subscribeToCustomer } = require("../orders/sse-service");
  
  if (token) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      const decoded = verifyJwt(token);
      if (!decoded || !decoded.sub) {
        return res.status(401).json(createApiResponse(null, "Invalid token"));
      }
      subscribeToCustomer(decoded.sub, req, res);
    } catch (err) {
      return res.status(401).json(createApiResponse(null, "Invalid token"));
    }
  } else if (sessionId) {
    subscribeToCustomer(sessionId, req, res);
  }
});

// POST /api/public/stores/:storeId/orders/:id/verify-payment
router.post("/stores/:storeId/orders/:id/verify-payment", asyncHandler(async (req, res) => {
  // The server checks the Razorpay signature / order status itself; nothing from the client is trusted
  const result = await verifyCheckoutPayment(req.params.storeId, req.params.id, req.body || {});
  res.json(createApiResponse(result));
}));

// GET /api/public/stores/:storeId/orders/:id
router.get("/stores/:storeId/orders/:id", asyncHandler(async (req, res) => {
  // We can fetch order details publicly if they know the ID, but no sensitive data is returned
  const { getOrderById } = require("../orders/order-service");
  const result = await getOrderById(req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

// POST /api/public/stores/:storeId/calls
router.post("/stores/:storeId/calls", asyncHandler(async (req, res) => {
  const result = await createWaiterCall(req.params.storeId, req.body);
  res.status(201).json(createApiResponse(result));
}));

// GET /api/public/stores/:storeId/tables/:tableNum/calls/status
router.get("/stores/:storeId/tables/:tableNum/calls/status", asyncHandler(async (req, res) => {
  const result = await getTableCallStatus(req.params.storeId, req.params.tableNum);
  res.json(createApiResponse(result));
}));

// POST /api/public/stores/:storeId/calls/:id/cancel
router.post("/stores/:storeId/calls/:id/cancel", asyncHandler(async (req, res) => {
  const result = await cancelWaiterCall(req.params.storeId, req.params.id);
  res.json(createApiResponse(result));
}));

/**
 * Who is asking, for guest-only routes: the signed-in customer if there is one, otherwise the
 * browser session the menu app sends. Either is enough to find that guest's own orders.
 */
async function guestFrom(req) {
  const sessionId = String(req.query.sessionId || req.body?.sessionId || "").slice(0, 100) || null;
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      const decoded = verifyJwt(header.split(" ")[1]);
      const user = decoded?.sub ? await getPrismaClient().user.findUnique({ where: { id: decoded.sub }, select: { id: true, name: true, role: true } }) : null;
      if (user?.role === "CUSTOMER") return { customerId: user.id, name: user.name, sessionId };
    } catch (err) { /* not signed in: fall back to the session */ }
  }
  return { customerId: null, sessionId };
}

// GET /api/public/reviews/bill/:token  (the page behind the QR on a printed bill)
router.get("/reviews/bill/:token", asyncHandler(async (req, res) => {
  const { getBillReview } = require("../reviews/review-service");
  res.json(createApiResponse(await getBillReview(req.params.token)));
}));

// POST /api/public/reviews/bill/:token  { rating, comment?, items? }
router.post("/reviews/bill/:token", orderLimiter, asyncHandler(async (req, res) => {
  const { submitBillReview } = require("../reviews/review-service");
  res.status(201).json(createApiResponse(await submitBillReview(req.params.token, req.body)));
}));

// GET /api/public/stores/:storeId/reviews/pending  (is there a served order of mine to rate?)
router.get("/stores/:storeId/reviews/pending", asyncHandler(async (req, res) => {
  const { getPendingReview } = require("../reviews/review-service");
  res.json(createApiResponse(await getPendingReview(req.params.storeId, await guestFrom(req))));
}));

// POST /api/public/stores/:storeId/reviews  { rating, comment?, items?: [{ menuItemId, rating }] }
router.post("/stores/:storeId/reviews", orderLimiter, asyncHandler(async (req, res) => {
  const { submitReview } = require("../reviews/review-service");
  const guest = await guestFrom(req);
  if (!guest.customerId && !guest.sessionId) return res.status(401).json(createApiResponse(null, "Unauthorized"));
  res.status(201).json(createApiResponse(await submitReview(req.params.storeId, guest, req.body)));
}));

// Guessing codes one by one is the risk here, so keep tries per device low
const promoCheckLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  keyFn: (req) => `${req.ip}:${req.params.storeId}:promo`,
  message: "Too many promo code tries. Please wait a minute."
});
const promoListLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyFn: (req) => `${req.ip}:${req.params.storeId}:promos`,
  message: "Too many requests. Please wait a minute."
});

// GET /api/public/stores/:storeId/promos
// Offers shown in the guest cart: only codes the manager marked "Show to guests" that are on and
// not expired. Secret codes still work when typed. Empty when the plan has no promo codes.
router.get("/stores/:storeId/promos", promoListLimiter, asyncHandler(async (req, res) => {
  const { getGuestPromoCodes } = require("../stores/promo-service");
  res.set("Cache-Control", "public, max-age=30");
  res.json(createApiResponse(await getGuestPromoCodes(req.params.storeId)));
}));

// POST /api/public/stores/:storeId/validate-promo
router.post("/stores/:storeId/validate-promo", promoCheckLimiter, asyncHandler(async (req, res) => {
  const prisma = getPrismaClient();
  const { code, subTotal } = req.body || {};
  if (!code || typeof code !== "string") return res.status(400).json(createApiResponse(null, "Promo code is required"));
  
  const promo = await prisma.promoCode.findUnique({
     where: { storeId_code: { storeId: req.params.storeId, code: code.trim().toUpperCase() } }
  });
  
  if (!promo || !promo.isActive || (promo.validUntil && promo.validUntil < new Date())) {
     return res.status(400).json(createApiResponse(null, "Invalid or expired promo code"));
  }
  if (subTotal < promo.minOrderValue) {
     return res.status(400).json(createApiResponse(null, `Minimum order value is ₹${promo.minOrderValue}`));
  }
  
  res.json(createApiResponse({
    id: promo.id,
    code: promo.code,
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    maxDiscount: promo.maxDiscount,
    minOrderValue: promo.minOrderValue
  }));
}));

// GET /api/public/stores/:storeId/tables/:tableNumber/session
router.get("/stores/:storeId/tables/:tableNumber/session", asyncHandler(async (req, res) => {
  const { getTableSessionStatus } = require("../orders/order-service");
  const result = await getTableSessionStatus(req.params.storeId, req.params.tableNumber, readTableToken(req));
  res.json(createApiResponse(result));
}));

// POST /api/public/stores/:storeId/tables/:tableNumber/join-session
router.post("/stores/:storeId/tables/:tableNumber/join-session", pinAttemptLimiter, asyncHandler(async (req, res) => {
  const { joinTableSession } = require("../orders/order-service");
  const { pin } = req.body || {};
  const result = await joinTableSession(req.params.storeId, req.params.tableNumber, pin);
  res.json(createApiResponse(result));
}));

// GET /api/public/stores/:storeId/sessions/:sessionId/bill
router.get("/stores/:storeId/sessions/:sessionId/bill", asyncHandler(async (req, res) => {
  const token = readTableToken(req);
  const session = await getPrismaClient().tableSession.findUnique({
    where: { id: req.params.sessionId },
    select: { storeId: true, sessionToken: true }
  });
  // Only guests holding this table's session token may see the bill (it includes the PIN)
  if (!session || session.storeId !== req.params.storeId || !token || token !== session.sessionToken) {
    throw createHttpError(404, "Table session not found");
  }
  const { getTableSessionBill } = require("../orders/order-service");
  const result = await getTableSessionBill(req.params.storeId, req.params.sessionId, { includePin: true });
  // Guests see how the bill was paid, not whose dues account or the cash handed over
  result.payments = (result.payments || []).map(p => ({ channel: p.channel, amount: p.amount, paidAt: p.paidAt }));
  res.json(createApiResponse(result));
}));

// POST /api/public/webhooks/razorpay/:tenantId
router.post("/webhooks/razorpay/:tenantId", asyncHandler(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  if (!signature) throw createHttpError(400, "Missing signature");
  // Signature must be checked against the exact bytes Razorpay sent (captured in app.js)
  const result = await handleRazorpayWebhook(req.params.tenantId, req.rawBody, signature);
  res.json(createApiResponse(result));
}));

// GET /api/public/stores/:storeId/wallet/me
router.get("/stores/:storeId/wallet/me", asyncHandler(async (req, res) => {
  const { getCustomerWallet, getStoreLoyaltySettings } = require("../loyalty/loyalty-service");
  
  let customerId = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      const token = authHeader.split(' ')[1];
      const decoded = verifyJwt(token);
      if (decoded && decoded.sub) {
        customerId = decoded.sub;
      }
    } catch (err) {}
  }

  if (!customerId) {
    // Return store loyalty rules even for unauthenticated users so UI can show promotions/benefits
    const { settings } = await getStoreLoyaltySettings(req.params.storeId);
    return res.json(createApiResponse({
      wallet: null,
      settings,
      isAuthenticated: false
    }));
  }

  const walletData = await getCustomerWallet(customerId, req.params.storeId);
  res.json(createApiResponse({
    ...walletData,
    isAuthenticated: true
  }));
}));

// POST /api/public/stores/:storeId/wallet/preview-redemption
router.post("/stores/:storeId/wallet/preview-redemption", asyncHandler(async (req, res) => {
  const { previewWalletRedemption } = require("../loyalty/loyalty-service");
  const { subTotal, requestedCredits } = req.body;

  let customerId = null;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const { verifyJwt } = require("../../lib/jwt");
      const token = authHeader.split(' ')[1];
      const decoded = verifyJwt(token);
      if (decoded && decoded.sub) {
        customerId = decoded.sub;
      }
    } catch (err) {}
  }

  if (!customerId) {
    return res.status(401).json(createApiResponse(null, "Please log in to redeem wallet credits"));
  }

  const preview = await previewWalletRedemption(customerId, req.params.storeId, Number(subTotal) || 0, Number(requestedCredits) || 0);
  res.json(createApiResponse(preview));
}));

module.exports = router;
