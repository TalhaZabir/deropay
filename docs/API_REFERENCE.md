# DeroPay REST API Reference (`/api/v1`)

Interactive OpenAPI / Swagger UI is served automatically by the backend at **`/api/docs`**.

## Global Headers
- `Authorization: Bearer <accessToken>` (required on all non-public endpoints)
- `Idempotency-Key: <unique-uuid-or-key>` (strongly recommended on all financial POST endpoints to guarantee at-most-once execution)

## Endpoint Modules
| Module | Prefix | Key Endpoints |
| :--- | :--- | :--- |
| **Health** | `/api/v1/health` | `GET /` (DB & API health status) |
| **Auth** | `/api/v1/auth` | `POST /register/request-otp`, `POST /register/verify`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /sessions`, `POST /sessions/:id/revoke`, `POST /devices/:id/trust`, `DELETE /devices/:id`, `POST /password/reset`, `POST /pin/change`, `POST /pin/reset`, `POST /biometric/enroll` |
| **Users** | `/api/v1/users` | `GET /me`, `PATCH /me`, `PATCH /me/preferences`, `PATCH /me/notification-preferences`, `POST /me/deactivate`, `GET /lookup` |
| **KYC** | `/api/v1/kyc` | `POST /submit`, `GET /status` |
| **Wallets** | `/api/v1/wallets` | `GET /`, `POST /` (new currency wallet), `GET /:walletId/statement` |
| **Transactions** | `/api/v1/transactions` | `GET /`, `GET /fee-preview`, `GET /:id`, `GET /:id/receipt.pdf` |
| **Transfers & Statements** | `/api/v1/transfers`, `/api/v1/statements` | `POST /send-money`, `POST /requests`, `GET /requests`, `POST /requests/:id/accept`, `POST /requests/:id/reject`, `GET /statements/export.csv` |
| **Agents & Cash-In/Out** | `/api/v1/agents`, `/api/v1/cash-in`, `/api/v1/cash-out` | `GET /agents/nearby`, `POST /agents/register`, `GET /agents/dashboard`, `POST /cash-in`, `POST /cash-out` |
| **Banks & Accounts** | `/api/v1/banks`, `/api/v1/bank-accounts` | `GET /banks`, `GET /bank-accounts`, `POST /bank-accounts`, `DELETE /bank-accounts/:id`, `POST /bank-accounts/:id/add-money`, `POST /bank-accounts/:id/transfer` |
| **Merchants, QR & Payments** | `/api/v1/merchants`, `/api/v1/qr`, `/api/v1/payments` | `GET /merchants`, `POST /merchants/register`, `GET /merchants/dashboard`, `PATCH /merchants/profile`, `POST /merchants/staff`, `POST /merchants/settlements`, `POST /qr/generate`, `POST /qr/validate`, `POST /payments/merchant` |
| **Recharges & Bills** | `/api/v1/recharges`, `/api/v1/bills` | `GET /recharges/operators`, `POST /recharges`, `GET /recharges/history`, `GET /bills/billers`, `GET /bills/fetch`, `POST /bills/pay`, `GET /bills/saved`, `POST /bills/saved`, `POST /bills/recurring`, `GET /bills/history` |
| **Beneficiaries** | `/api/v1/beneficiaries` | `GET /`, `POST /`, `DELETE /:id` |
| **Notifications** | `/api/v1/notifications` | `GET /`, `GET /stream` (SSE), `PATCH /:id/read`, `POST /read-all` |
| **Support, Refunds & Disputes** | `/api/v1/refunds`, `/api/v1/disputes`, `/api/v1/support` | `POST /refunds`, `GET /refunds`, `POST /refunds/:id/approve`, `POST /disputes`, `GET /disputes`, `POST /disputes/:id/resolve`, `GET /support/faqs`, `POST /support/tickets`, `GET /support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets/:id/reply` |
| **Admin** | `/api/v1/admin` | `GET /overview`, `GET /users`, `POST /users/:id/status`, `POST /wallets/:id/status`, `GET /kyc`, `POST /kyc/:id/review`, `GET /merchants`, `POST /merchants/:id/status`, `GET /settlements`, `POST /settlements/:id/settle`, `GET /agents`, `POST /agents/:id/status`, `POST /transactions/:id/reverse`, `GET /fees`, `POST /fees`, `GET /limits`, `POST /reconcile`, `GET /reconciliations`, `GET /fraud-alerts`, `POST /fraud-alerts/:id/status`, `GET /risk-rules`, `PATCH /risk-rules/:code`, `GET /audit-logs`, `GET /settings`, `PATCH /settings/:key` |
| **Analytics** | `/api/v1/analytics` | `GET /customer`, `GET /platform` |
