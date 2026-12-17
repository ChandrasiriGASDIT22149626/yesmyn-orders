# YESMYN – Professional Clothing Order Management System

A production-ready Clothing Order Management System built specifically for **YESMYN** (Sri Lanka) using **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **MongoDB Atlas (Mongoose ODM)**, **Edge-Verified JWT Session Auth + RBAC**, **Recharts**, **SheetJS (`xlsx`)**, and **React Hook Form + Zod**.

---

## Core Capabilities

- **Multi-Channel Order Intake**: Fast manual entry for WhatsApp, Facebook, Instagram, and Phone orders plus a secure authenticated Website Order Webhook (`POST /api/webhooks/website-orders`) with HMAC-SHA256 / Bearer verification and `(order_source, external_order_id)` idempotency.
- **Sequential Server-Side Order Numbers**: Atomic MongoDB `counters` sequence generating concurrency-safe `YES-000001` IDs.
- **Customer Directory & Multi-Address Lookup**: Normalizes Sri Lankan mobile & landline numbers (`0771234567`, `+94771234567`), prevents duplicate customer records, and auto-populates saved addresses on phone lookup.
- **One-Click Quick Copy Details**: Structured copy block (`COPY DETAILS`) plus individual copy buttons for Phone, Address, Order Number, and Product Code across desktop and mobile.
- **Strict Workflow & Audit Trail**: `NEW → CONFIRMED → PROCESSING → READY TO DISPATCH → DISPATCHED → DELIVERED` plus `RETURNED`, `CANCELLED`, `ON_HOLD`, and `DELIVERY_FAILED` stored in `order_status_history` and `staff_activity_logs`, with authorized status restoration.
- **Independent Payment Management**: Separate Payment Method (`COD`, `Bank Transfer`, `Cash`, `Other`) and Payment Status (`Paid`, `Unpaid`, `Partially Paid`, `Verification Pending`, `Refunded`), automatic grand total / balance / COD calculation, and full `payment_transactions` ledger. Marking an order Delivered never marks it Paid automatically.
- **Multi-Courier Management & Excel Dispatch**: Database-driven courier companies (`courier_companies`), duplicate-export protection warning, professionally formatted `YESMYN_Courier_YYYY-MM-DD.xlsx` manifests (title, metadata, column widths, AutoFilter, frozen header row), Daily Dispatch Summary report, and explicit dispatch confirmation.
- **Supervisor Dashboard & Excel Reports**: `Asia/Colombo` date filters, 10 real-time KPI cards, 7 Recharts charts, Staff Activity & Performance metrics, and 10 downloadable Excel report types.
- **Server-Side RBAC & Edge Auth**: Enforced in Next.js Middleware, Server Components, and API Route Handlers for `admin`, `supervisor`, `order_staff`, `dispatch_staff`, and `delivery_manager`.

---

## 1. Local Setup

### Prerequisites
- Node.js 20+
- MongoDB Atlas (free M0 cluster) or local MongoDB Community Server

### Install Dependencies
```bash
npm install
```

### Configure Environment Variables
Copy `.env.example` to `.env.local` and configure:
- `MONGODB_URI` – Your MongoDB Atlas connection string (or `mongodb://127.0.0.1:27017/yesmyn`)
- `MONGODB_DB` – Database name (`yesmyn`)
- `AUTH_SECRET` – Long random secret for signing HTTP-only JWT session cookies
- `WEBSITE_WEBHOOK_SECRET` – Long random secret string for authenticating `POST /api/webhooks/website-orders`
- `NEXT_PUBLIC_APP_URL` – `http://localhost:3000` locally or your production Vercel URL

> **MongoDB Atlas Network Access:** Ensure your current IP address (or `0.0.0.0/0` for Vercel deployments) is allowed in **Atlas → Security → Network Access**.

---

## 2. First-Time Admin Setup & Running Locally

```bash
npm run dev
```

1. Open **`http://localhost:3000`** in your browser.
2. You will automatically be taken to **`/setup`** while no staff accounts exist yet.
3. Verify MongoDB shows **Connected**, then fill out the **Create Initial YESMYN Admin Account** form.
4. Once created, `/setup` locks permanently and you are signed in to **`/dashboard`**.
5. Add courier companies under **Couriers** (`/couriers`) and staff accounts under **Staff Management** (`/staff`).

---

## 3. Website Order Webhook Integration

Endpoint: `POST /api/webhooks/website-orders`

Authentication (either method):
- Header `x-yesmyn-signature`: HMAC-SHA256 hex digest of the raw JSON body signed with `WEBSITE_WEBHOOK_SECRET`
- Header `x-api-key: <WEBSITE_WEBHOOK_SECRET>` or `Authorization: Bearer <WEBSITE_WEBHOOK_SECRET>`

Duplicate imports sharing the same `(order_source, external_order_id)` are logged to `website_order_imports` as `duplicate` and return HTTP `200` without creating duplicate orders.

---

## 4. Verification Commands

```bash
npm run typecheck
npm run test
npm run lint
npm run build
```

---

## 5. Vercel Deployment

1. Never commit `.env.local` or `atlas-credentials.env` (both are ignored by `.gitignore`).
2. Push this repository to GitHub / GitLab / Bitbucket and import in **Vercel** (`Framework Preset: Next.js`).
3. Configure all Production Environment Variables in Vercel Project Settings:
   - `MONGODB_URI`
   - `MONGODB_DB`
   - `AUTH_SECRET`
   - `WEBSITE_WEBHOOK_SECRET`
   - `NEXT_PUBLIC_APP_URL` (e.g. `https://orders.yesmyn.lk`)
4. In MongoDB Atlas **Network Access**, allow `0.0.0.0/0` so Vercel serverless functions can connect.
5. Deploy! `vercel.json` pins deployment region to `sin1` (Singapore) for optimal low latency from Sri Lanka to MongoDB Atlas.
