# AuraStore — Payment Security & Gateway Architecture

## 1. Core Principles & Invariants

1. **Frontend State is Never Authoritative**: The client browser is never permitted to set `paymentStatus = PAID`. Any client payload attempting to dictate payment status is discarded or rejected.
2. **No Success on Browser Return**: Redirecting to `/payment/success` or `/checkout/success` does NOT mark an order as paid. Payment confirmation requires server-to-server gateway verification or signed IPN/webhook.
3. **Zero Fake Completion**: In production mode, simulated gateway completion is strictly disabled. If merchant gateway keys are not supplied, orders remain in `PENDING` payment status.

---

## 2. Gateway Integration Status

| Gateway / Method | Architecture Status | Verification Mechanism | Classification |
|---|---|---|---|
| **Cash on Delivery (COD)** | `IMPLEMENTED` | Server-side risk evaluation; marked `UNPAID` on creation, `PAID` only upon courier reconciliation. | `IMPLEMENTED` |
| **SSLCommerz (Card / MFS)** | `EXTERNAL DEPENDENCY` | Server-side IPN validation with `val_id` verification API call (`SSLCOMMERZ_VALIDATION_URL`). | `EXTERNAL DEPENDENCY` |
| **bKash Direct Checkout** | `EXTERNAL DEPENDENCY` | Server-side execute payment API call with signed app secret and query payment. | `EXTERNAL DEPENDENCY` |
| **Nagad / ShurjoPay** | `NOT IMPLEMENTED` | Dedicated merchant gateway contracts required. | `NOT IMPLEMENTED` |

---

## 3. Server-Side Webhook & IPN Verification Protocol

When an external gateway posts an IPN (Instant Payment Notification) to `/api/payments/webhook`:

1. **Signature Authentication**: The gateway request signature (HMAC-SHA256 or SSLCommerz hash verify) is validated using the merchant secret.
2. **Transaction Identity**: The `val_id` or `trxID` is checked against the database to prevent duplicate processing.
3. **Order & Amount Verification**:
   - Matches gateway `tran_id` to database `Order.orderNumber`.
   - Compares gateway `currency` with `Order.currency` (`BDT`).
   - Compares gateway `amount` with `Order.total` down to the exact 2-decimal precision.
   - If amounts mismatch by even 0.01 BDT, the transaction is flagged for fraud and marked `FAILED`.
4. **Idempotency & Replay Protection**:
   - Gateway webhook deliveries are processed inside a database transaction.
   - If the order is already marked `PAID`, subsequent webhook deliveries return HTTP 200 OK without re-executing business logic.

---

## 4. Cash on Delivery (COD) Risk Indicators

Rather than arbitrarily banning customers on shared mobile NAT networks, the system tracks operational risk indicators:

- **Rapid Multiple Unpaid Orders**: A customer account or phone number with >3 active pending/unpaid COD orders.
- **Historical Return / Cancellation Rate**: Accounts with >40% delivery refusal/return rate flagged for operational review.
- **High-Value COD Threshold**: Orders exceeding 25,000 BDT require telephone confirmation before warehouse packing.
- **Phone Validation**: Standard Bangladesh 11-digit regex (`^(?:\\+?8801|01)[3-9]\\d{8}$`) required on checkout.

---

## 5. Production Configuration Requirements

To enable live digital payments in production, the following environment variables must be securely configured:

```env
# SSLCommerz Production Credentials
SSLCOMMERZ_STORE_ID="your_live_store_id"
SSLCOMMERZ_STORE_PASSWORD="your_live_store_password"
SSLCOMMERZ_IS_SANDBOX="false"

# bKash Merchant Credentials
BKASH_APP_KEY="your_app_key"
BKASH_APP_SECRET="your_app_secret"
BKASH_USERNAME="your_merchant_username"
BKASH_PASSWORD="your_merchant_password"
BKASH_IS_SANDBOX="false"
```
If these credentials are omitted, digital gateway payment endpoints fail closed and instruct the customer to select Cash on Delivery or retry when gateways are connected.
