# AuraStore — Order State Machine & Fulfillment Life Cycle

## 1. Overview
The AuraStore order system enforces a deterministic, server-validated state machine. Orders cannot transition arbitrarily between states. Any illegal state mutation requested by a client or administrative user is rejected with HTTP 400 Bad Request.

---

## 2. Order States & Transition Matrix

```
       [ PENDING ] ────────┐
            │              │
            ▼              │
      [ CONFIRMED ] ───────┼────────► [ CANCELLED ]
            │              │          (Restores stock if not shipped)
            ▼              │
      [ PROCESSING ] ──────┘
            │
            ▼
        [ PACKED ]
            │
            ▼
       [ SHIPPED ] ─────────────────► [ REFUNDED ]
            │                         (Stock return requires physical inspection)
            ▼
      [ DELIVERED ]
```

### 2.1 Permitted Transitions Table

| Current State | Permitted Next States | Business Invariants & Trigger Conditions |
|---|---|---|
| `PENDING` | `CONFIRMED`, `PROCESSING`, `CANCELLED` | Customer checkout created; awaiting gateway confirmation or COD review. |
| `CONFIRMED` | `PROCESSING`, `CANCELLED` | Order payment verified or COD confirmed by operations team. |
| `PROCESSING` | `PACKED`, `CANCELLED` | Warehouse pick list active. Order cannot be cancelled once packing begins. |
| `PACKED` | `SHIPPED`, `CANCELLED` | Items packaged and labeled; ready for dispatch. |
| `SHIPPED` | `DELIVERED`, `REFUNDED` | Handed over to courier partner (Pathao / Steadfast / Paperfly). |
| `DELIVERED` | `REFUNDED` | Customer received parcel. Terminal forward state. |
| `CANCELLED` | None (Terminal) | Terminal state. No further transitions permitted. |
| `REFUNDED` | None (Terminal) | Terminal state. Financial refund executed. |

---

## 3. Exceptional Transitions & Rejections

- **No Backwards Travel**: A `DELIVERED` order cannot revert to `PROCESSING`, `PACKED`, or `PENDING`.
- **No Un-Cancelling**: A `CANCELLED` order cannot be revived to `CONFIRMED` or `PROCESSING`.
- **Payment Status Restrictions**:
  - `UNPAID` → `PENDING` → `PAID` → `REFUNDED`
  - A `REFUNDED` order cannot revert to `PAID`.
  - Client cannot submit `paymentStatus = PAID`. Payment status must originate from gateway webhooks or administrator verification.

---

## 4. Inventory Reservation & Restoration Rules

### 4.1 Deduction at Checkout
- Occurs inside a PostgreSQL atomic transaction (`prisma.$transaction`).
- Uses atomic conditional decrement:
  ```sql
  UPDATE "Inventory"
  SET "stockQuantity" = "stockQuantity" - $quantity
  WHERE "productId" = $productId AND "stockQuantity" >= $quantity;
  ```
- If any item in the order has insufficient available stock, the entire transaction rolls back and returns HTTP 409 Conflict.

### 4.2 Restoration on Cancellation
- **Fulfillment States Eligible for Auto-Restoration**:
  - Orders cancelled while in `PENDING`, `CONFIRMED`, or `PROCESSING` state.
  - Because items have not left the distribution center, inventory is restored to PostgreSQL atomically.
- **Orders in `SHIPPED` or `DELIVERED`**:
  - Cannot auto-restore stock upon cancellation or refund.
  - Returns from couriers or customers must undergo manual physical QA/inspection before manual restock.
- **Double Restoration Prevention**:
  - Status transition checks `previousOrder.status !== 'CANCELLED'`.
  - Inventory restoration query runs strictly within the status transition transaction. Once marked `CANCELLED`, subsequent requests are rejected.

---

## 5. Idempotency Invariants
- Checkout requests require an `x-idempotency-key` header (or payload `idempotencyKey`).
- Scoped to `accountId` / `accountEmail`.
- If an identical checkout request with the same key is submitted concurrently or in a retry storm, the existing order is returned without duplicating stock deductions, payments, or records.
- If the same key is submitted with a different payload, the server rejects the request with HTTP 422 Unprocessable Entity.
