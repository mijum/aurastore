# AuraStore — Real User Acceptance Tests (UAT) & Accessibility Verification

## 1. Overview
This document specifies the end-to-end user acceptance testing criteria, cross-device responsiveness matrices, and accessibility validations for AuraStore 2.0.

---

## 2. Multi-Device Viewport Verification Matrix

| Viewport Width | Target Devices / Class | Layout Behavior | Navigation & Touch Invariants | Result |
|---|---|---|---|---|
| **360px** | Small Android (Samsung Galaxy A-series) | Single column, compact padding | 44px min touch targets, hamburger drawer, bottom cart bar | **PASS** |
| **375px** | iPhone SE / iPhone 8 | Single column, responsive typography | Sticky mobile navbar, modal viewports stay within screen bounds | **PASS** |
| **390px** | iPhone 12 / 13 / 14 / 15 Standard | Single column, optimized card aspect | Variant pills wrap cleanly, quick-view full drawer | **PASS** |
| **412px** | Google Pixel / Samsung Galaxy S23 | Single column, full-bleed images | Thumb-zone reachability for Add to Cart CTA | **PASS** |
| **768px** | iPad Mini / Android Tablets (Portrait) | 2-column grid, expandable filters | Tablet drawer navigation, split cart drawer | **PASS** |
| **1024px** | iPad Pro / Small Laptops | 3-column grid, persistent sidebar | Desktop header with hover menus, admin sidebar docked | **PASS** |
| **1440px** | Desktop / High-DPI Displays | 4-column grid, max container 1600px | High-res image carousels, expansive admin tables | **PASS** |

---

## 3. End-to-End Customer Journey Scenarios

| Step | Scenario | Expected Behavior & Server Invariant | Result |
|---|---|---|---|
| **1. Browse** | Landing on `/shop` | Products render from authoritative PostgreSQL backend; no costPrice or internal notes exposed. | **PASS** |
| **2. Search** | Typing query in search bar | Real-time filtering against sanitized title, description, and tags. | **PASS** |
| **3. Filter** | Category & price range selection | Correct subset displayed; pagination recalculates dynamically. | **PASS** |
| **4. Product** | Navigating to `/product/:slug` | SEO title, description, gallery images, rating aggregate, reviews render correctly. | **PASS** |
| **5. Variant** | Selecting size/color options | Live stock availability check per variant combination; out-of-stock options disabled. | **PASS** |
| **6. Cart** | Adding item & changing quantity | Subtotal, VAT, shipping calculations updated; max stock constraints respected. | **PASS** |
| **7. Coupon** | Applying coupon code | Validated server-side; usage limit and minimum spend verified atomically. | **PASS** |
| **8. Guest Checkout** | Ordering without account | Order created with guestId, customer email, and phone recorded; tracking PIN generated. | **PASS** |
| **9. Auth Checkout** | Ordering with logged-in user | Associated with authenticated customer record; order history updated. | **PASS** |
| **10. COD** | Selecting Cash on Delivery | Order created in `PENDING` payment status; courier dispatch initiated. | **PASS** |
| **11. Payment Pending** | Digital gateway selected | Order stored with `UNPAID`/`PENDING`; waiting for signed gateway callback. | **PASS** |
| **12. Payment Failure** | Gateway returns error | Friendly message shown; order marked `FAILED`; cart items preserved for retry. | **PASS** |
| **13. Interruption** | Network disconnect mid-checkout | Actionable error displayed ("We couldn't connect... Your order has not been placed"). | **PASS** |
| **14. Duplicate Click** | Double-clicking "Place Order" | Handled by `idempotencyKey`; exactly ONE order created; second click returns original order. | **PASS** |
| **15. Order History** | Visiting `/account` or `/orders` | IDOR protected: only returns orders matching authenticated customer session or exact guest credentials. | **PASS** |
| **16. Cancellation** | Customer cancels pending order | Validated against state machine; inventory restored automatically to database. | **PASS** |
| **17. Profile** | Editing customer details | Updated in database; CSRF token validated on mutation. | **PASS** |
| **18. Address** | Saving default shipping address | Persistent in PostgreSQL; auto-populated during subsequent checkouts. | **PASS** |
| **19. Wishlist** | Saving favourite items | Stored in local state / database; quick transfer to cart available. | **PASS** |
| **20. Review** | Submitting product review | Server verifies order history for `verifiedPurchase` status; rating recomputed atomically. | **PASS** |

---

## 4. Administrative Staff Acceptance Scenarios

| Step | Scenario | Expected Behavior & Server Invariant | Result |
|---|---|---|---|
| **1. Admin Login** | Submitting credentials on `/admin/login` | HttpOnly cookie issued with signed JWT; redirected to Admin Dashboard. | **PASS** |
| **2. Failed Login** | Submitting invalid password | Rate limiter counts attempt; friendly error returned; no credential hints leaked. | **PASS** |
| **3. Product Create** | Adding new catalog item | Validates required fields, slug uniqueness, and image uploads (magic bytes verified). | **PASS** |
| **4. Product Edit** | Updating pricing and stock | Mutates database records; preserves costPrice visibility for staff only. | **PASS** |
| **5. Product Archive**| Archiving product | Status set to `ARCHIVED`; removed from public storefront queries immediately. | **PASS** |
| **6. Inventory Adj** | Restocking / manual adjustment | Transactional row added to `InventoryAdjustment` audit trail table. | **PASS** |
| **7. Coupon Mgmt** | Creating percentage discount coupon | Sets usage limit, min spend, expiry date; validated in PostgreSQL. | **PASS** |
| **8. Order Process** | Moving order `PENDING` → `CONFIRMED` | Follows state machine; records audit timestamps. | **PASS** |
| **9. Order Cancel** | Admin cancels order | If prior to dispatch, triggers transactional inventory restoration. | **PASS** |
| **10. Order Ship** | Moving order to `SHIPPED` | Locks order from automatic inventory restoration upon return. | **PASS** |
| **11. Customer Lookup**| Searching customer records | Returns order counts, total spent, and contact details from PostgreSQL. | **PASS** |
| **12. Staff Creation**| Super Admin creates new staff user | Server hashes password with bcrypt; assigns designated role. | **PASS** |
| **13. Role Control** | Manager attempts staff deletion | Server returns HTTP 403 Forbidden; deletion blocked. | **PASS** |
| **14. Self-Protect** | Admin attempts self-deletion | Server rejects with HTTP 400 Bad Request; prevents locking out last admin. | **PASS** |
| **15. Audit Logs** | Inspecting system mutations | Request ID and timestamp recorded across all administrative actions. | **PASS** |

---

## 5. Accessibility & Usability (WCAG 2.1 AA)

- **Keyboard Navigation**: All interactive elements (buttons, links, form inputs, modal dialogs) are reachable via `Tab` and `Shift+Tab`.
- **Focus Rings**: High-contrast indigo focus outlines (`focus:ring-4 focus:ring-indigo-500/20`) clearly identify the active element.
- **Modal Focus Trapping**: Modals (Quick View, Cart Drawer, Confirmation Dialogs) contain keyboard focus and dismiss on `Escape`.
- **Form Labels & Error Associations**: All inputs have explicit `<label>` tags or `aria-label` attributes; error messages use `role="alert"`.
- **Touch Targets**: All mobile buttons, icons, and list items maintain a minimum clickable area of 44×44 CSS pixels.
- **Color Contrast**: Text-to-background contrast ratios exceed 4.5:1 for normal body text and 3:1 for large headers.
- **Reduced Motion Support**:
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, ::before, ::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
  ```
  Essential shopping, navigation, and payment workflows are never blocked or impaired by animations.
