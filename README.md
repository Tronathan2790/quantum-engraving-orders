# Quantum Engraving Order Tracker

Workshop bench for Quantum Engraving in Mildura, VIC. Messenger Monitor posts confirmed Facebook orders here. Jason watches the bench on his phone, engraves the job, and marks it completed with a pickup note. That fires a webhook so the bot can tell the customer when to collect.

## Run locally

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://127.0.0.1:43123](http://127.0.0.1:43123) and sign in with `DASHBOARD_PASSWORD`.

```bash
npm test
npm run build
```

Local orders are stored in `data/orders.db` (SQLite, via Node's built-in `node:sqlite`). Set `DATABASE_URL` to a Postgres connection string, including Neon, when you deploy. The filesystem on Vercel does not keep a SQLite file.

## Environment

| Variable | Purpose |
| --- | --- |
| `DASHBOARD_PASSWORD` | Workshop login. If unset, the login screen shows a warning and accepts the development password `quantum-dev`. |
| `ORDERS_API_KEY` | Bearer token for `/api/orders`. If unset, API-key requests return 503. The dashboard session still works. |
| `SESSION_SECRET` | HMAC key for the session cookie. If unset, a development key is used and the bench shows a warning. |
| `ORDER_COMPLETED_WEBHOOK_URL` | Where to `POST` when an order becomes `completed`. If unset, the order still completes and `webhookStatus` is `not_configured`. |
| `ORDER_COMPLETED_WEBHOOK_SECRET` | Signs the raw JSON body. Sent as `X-Webhook-Signature: t=<unix>,v1=<hmac-sha256>` and also as `X-Webhook-Secret`. |
| `DATABASE_URL` | `postgres://` or `postgresql://` for Postgres/Neon. `file:./data/orders.db` forces SQLite. Omit it locally. |
| `SQLITE_PATH` | Optional SQLite file. Wins over `DATABASE_URL`. `:memory:` is used by the tests. |

`priceAud` is the job total in Australian dollars, not a unit price.

## Dashboard

- **Pending Orders**, **Completed Today** (Australia/Sydney), and **Total Revenue (AUD)** for jobs marked Paid Upfront.
- Tabs: Active (pending and in progress), Completed, All. The list refreshes every few seconds.
- Each active job has a pickup message (default “Ready for Mildura pickup today”) and **Mark Completed**.
- Completed jobs show **Customer notified** or **Webhook failed**, with **Retry Notification** after a failure.
- **+ New Order** adds a walk-in.

## Orders API

Every `/api/orders` route requires either:

```
Authorization: Bearer <ORDERS_API_KEY>
```

or the dashboard session cookie.

### Create

`POST /api/orders`

```bash
curl -X POST http://127.0.0.1:43123/api/orders \
  -H "Authorization: Bearer $ORDERS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "customerName": "Amelia Brooks",
    "customerPsid": "1234567890",
    "messengerThreadId": "t_123",
    "itemSku": "PT-BRASS",
    "itemName": "Brass pet tag",
    "quantity": 1,
    "engravingText": "Milo & Luna",
    "notes": "Heart on the back",
    "priceAud": 24,
    "paymentStatus": "paid_upfront"
  }'
```

`paymentStatus` is `paid_upfront` or `pending_payment`. The response is the order, including `orderNumber` such as `QE-1001`. New orders start as `pending`.

### List

`GET /api/orders`

`GET /api/orders?status=pending|in_progress|completed`

```json
{ "orders": [] }
```

### Update

`PATCH /api/orders/:id`

```json
{ "status": "completed", "pickupNote": "Ready for pickup today after 3pm" }
```

You can also send `paymentStatus` and `notes`. Moving `status` to `completed` sends the webhook once. A later edit does not send it again.

### Retry

`POST /api/orders/:id/retry`

Sends the completion webhook again for an order that is already completed.

## Completion webhook

`POST` JSON to `ORDER_COMPLETED_WEBHOOK_URL`:

```json
{
  "event": "order.completed",
  "order": {
    "id": "uuid",
    "orderNumber": "QE-1001",
    "customerName": "Amelia Brooks",
    "customerPsid": "1234567890",
    "messengerThreadId": "t_123",
    "itemName": "Brass pet tag",
    "itemSku": "PT-BRASS",
    "quantity": 1,
    "engravingText": "Milo & Luna",
    "priceAud": 24,
    "pickupNote": "Ready for pickup today after 3pm",
    "completedAt": "2026-12-01T03:15:00.000Z"
  }
}
```

When `ORDER_COMPLETED_WEBHOOK_SECRET` is set, the exact raw body is signed Stripe-style. `t` is the unix timestamp in seconds, and `v1` is hex HMAC-SHA256 of `${t}.${rawBody}` using that secret:

```
X-Webhook-Signature: t=1733011200,v1=<hex>
X-Webhook-Secret: <ORDER_COMPLETED_WEBHOOK_SECRET>
```

`X-Webhook-Signature` is the header to verify. `X-Webhook-Secret` is still sent for older bot checks.

The order stores `webhookStatus` (`sent`, `failed`, or `not_configured`) and `webhookError`.
