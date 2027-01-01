# Housing & Roommate Platform — Backend API

A production-ready REST + realtime (Socket.IO) backend for a housing and roommate marketplace. Users can find and list properties, apply to become owners, book rentals, pay via Stripe, chat in realtime, leave reviews, favorite listings, file reports, and receive notifications. Admins moderate everything through a dedicated API and audit log.

**Stack:** Node.js · TypeScript · Express 5 · Prisma 7 (PostgreSQL) · Redis · Socket.IO · Stripe · Cloudinary · Nodemailer · Zod · Multer

---

## Table of Contents

- [Features](#features)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment Variables](#environment-variables)
  - [Database Setup](#database-setup)
  - [Seed Data](#seed-data)
  - [Run the Server](#run-the-server)
- [API Basics](#api-basics)
  - [Base URL](#base-url)
  - [Response Format](#response-format)
  - [Authentication](#authentication)
  - [Roles & Permissions](#roles--permissions)
  - [Rate Limiting & CSRF](#rate-limiting--csrf)
  - [Pagination, Sorting & Filters](#pagination-sorting--filters)
  - [File Uploads](#file-uploads)
  - [Error Format](#error-format)
- [API Endpoints](#api-endpoints)
  - [Health](#health)
  - [Auth](#auth)
  - [Users](#users)
  - [Profiles](#profiles)
  - [Owner Applications](#owner-applications)
  - [Properties](#properties)
  - [Favorites](#favorites)
  - [Bookings](#bookings)
  - [Payments](#payments)
  - [Reviews](#reviews)
  - [Conversations](#conversations)
  - [Notifications](#notifications)
  - [Reports](#reports)
  - [Admin](#admin)
- [Enums & Status Values](#enums--status-values)
- [Realtime Chat (Socket.IO)](#realtime-chat-socketio)
- [Stripe Webhook](#stripe-webhook)
- [Postman Collection](#postman-collection)
- [Scripts](#scripts)
- [Domain Workflows](#domain-workflows)

---

## Features

- **Auth & Accounts** — email/password registration with OTP email verification, Google login, JWT access + refresh tokens (also set as httpOnly cookies), forgot/reset/change password, token revocation on password change.
- **Owner Applications** — seekers apply to become owners with uploaded verification documents; admins approve/reject; approval upgrades the user's role to `OWNER`.
- **Listings** — owners create draft listings (with images), submit for admin review, pause/resume/archive, and admins publish/reject.
- **Search & Discovery** — public listing search with many filters (city, type, rent range, amenities, bedrooms, etc.), favorites, and ratings.
- **Bookings** — seekers send booking requests, owners approve/reject, seeker/owner/admin can cancel, owners mark complete; pending requests auto-expire.
- **Payments** — Stripe Checkout for booking/rent/deposit/platform-fee payments, platform fee calculation, owner payouts via Stripe Connect, refunds, Stripe webhook processing, admin cancellation.
- **Reviews** — reviews tied to completed bookings, admin moderation, owner responses, property rating summaries.
- **Realtime Chat** — REST conversations/messages plus Socket.IO live delivery with typing indicators, read receipts, presence, idempotent sends (`clientMessageId`), and Redis adapter for horizontal scaling.
- **Notifications** — system-generated notifications for bookings, payments, messages, reviews, listings, etc. with unread counts.
- **Reports** — users report users/properties/bookings; admins assign, resolve, or dismiss.
- **Admin** — dashboard overview analytics, audit logs for every admin action.
- **Security & Ops** — Zod request validation, rate limiting, origin-based CSRF protection for cookie auth, role-based authorization, health checks, graceful shutdown, cron cleanup jobs.

---

## Project Structure

```text
.
├── prisma/
│   └── schema/                 # Prisma schema split by domain
│       ├── schema.prisma       # datasource + generator
│       ├── enums.prisma        # all enums
│       ├── user.prisma
│       ├── userProfile.prisma
│       ├── ownerApplication.prisma
│       ├── property.prisma
│       ├── marketplace.prisma  # Booking, Favorite, Review, Conversation, Message, Report, Notification
│       ├── payments.prisma     # Payment, Refund, StripeWebhookEvent
│       └── auditLog.prisma
├── src/
│   ├── server.ts               # bootstrap: DB, Redis, cron, Socket.IO, graceful shutdown
│   ├── app.ts                  # Express app, middleware, route mounting
│   ├── generated/prisma/       # generated Prisma client
│   └── app/
│       ├── config/             # env config
│       ├── lib/                # prisma, redis, socket, stripe, cloudinary, multer, nodemailer, cron, google auth
│       ├── middleware/         # checkAuth, validateRequest, csrfProtection, rateLimiter, error handlers
│       ├── module/             # feature modules (route/controller/service/validation/utils)
│       ├── templates/          # EJS email templates
│       └── utils/              # jwt, otp, pagination, query filters, seed, helpers
├── project.md                  # Realtime (Socket.IO) chat protocol notes
├── postman_collection.json     # Ready-to-import Postman collection (all endpoints)
├── prisma.config.ts
├── tsup.config.ts
└── package.json
```

Every module under `src/app/module/<name>/` follows the same pattern:

| File | Purpose |
| --- | --- |
| `*.route.ts` | Express router with auth/validation middleware |
| `*.controller.ts` | HTTP layer (reads request, calls service, sends response) |
| `*.service.ts` | Business logic + database access |
| `*.validation.ts` | Zod schemas |
| `*.interface.ts` | TypeScript types |
| `*.utils.ts` | Module helpers (pagination, includes, notifications, etc.) |

---

## Getting Started

### Prerequisites

- **Node.js 20+** (or Bun)
- **PostgreSQL** database
- **Redis** (required for OTP flows and recommended for Socket.IO multi-instance; optional in development)
- **Stripe** account + Stripe CLI (for payments and local webhook forwarding)
- **Cloudinary** account (for image/document uploads)
- **SMTP** credentials (for emails; in development OTPs are also printed to the console when SMTP fails)

### Installation

```bash
# install dependencies
npm install

# copy env file and fill in your values
copy .env.example .env      # Windows
# cp .env.example .env      # macOS / Linux
```

### Environment Variables

Copy `.env.example` to `.env` and configure:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development`, `production`, or `test` |
| `PORT` | No | `5000` | HTTP + Socket.IO server port |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string |
| `FRONTEND_URL` | Yes | — | Allowed CORS/CSRF origin for the frontend |
| `BACKEND_URL` | No | — | Allowed origin for the backend URL |
| `JWT_ACCESS_SECRET` | Yes | — | Secret for access tokens |
| `JWT_REFRESH_SECRET` | Yes | — | Secret for refresh tokens |
| `JWT_ACCESS_EXPIRES_IN` | Yes | `1d` | Access token lifetime |
| `JWT_REFRESH_EXPIRES_IN` | Yes | `7d` | Refresh token lifetime |
| `BCRYPT_SALT_ROUNDS` | No | `10` | Password hash cost |
| `TRUST_PROXY` | No | prod: `1`, dev: `false` | Express `trust proxy` setting |
| `SOCKET_IO_ENABLED` | No | `true` | Kill-switch for Socket.IO (`false` keeps REST chat working) |
| `SOCKET_MESSAGE_RATE_LIMIT_MAX` | No | `60` | Max socket messages per user per minute |
| `PLATFORM_FEE_PERCENT` | No | `5` | Platform fee % charged on payments |
| `RATE_LIMIT_WINDOW_MS` | No | `900000` | Global rate limit window (15 min) |
| `RATE_LIMIT_MAX` | No | `300` | Global requests per window per IP |
| `AUTH_RATE_LIMIT_MAX` | No | `20` | Auth requests per window per IP |
| `UPLOAD_MAX_FILE_SIZE_MB` | No | `5` | Max upload size per file |
| `UPLOAD_MAX_FILES` | No | `20` | Max files per request |
| `GOOGLE_CLIENT_ID` | No | — | Google OAuth client ID |
| `TESTER_ADMIN_*`, `TESTER_OWNER_*`, `TESTER_SEEKER_*` | For seed | — | Name/email/password/phone used by `npm run seed` |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_USER` / `REDIS_PASSWORD` | Prod: Yes | — | Redis connection (OTP storage, Socket.IO adapter) |
| `SMTP_USER` / `SMTP_PASSWORD` / `EMAIL_SENDER` | No | — | Email delivery |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Yes (uploads) | — | Cloudinary credentials |
| `STRIPE_SECRET_KEY` | Yes (payments) | — | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Yes (webhooks) | — | Stripe webhook signing secret |
| `STRIPE_SUCCESS_URL` / `STRIPE_CANCEL_URL` | Yes (payments) | — | Checkout redirect URLs |

### Database Setup

```bash
# generate the Prisma client
npx prisma generate

# push the schema to your database (first-time setup)
npx prisma db push

# or, if using migrations
npx prisma migrate dev
```

### Seed Data

```bash
npm run seed
```

Creates 20 records per model (users, profiles, properties, images, applications, documents, bookings, favorites, reviews, conversations, messages, reports, notifications, payments, refunds, webhook events, audit logs) with fixed UUIDs. Seeded user credentials come from `TESTER_ADMIN_*`, `TESTER_OWNER_*`, `TESTER_SEEKER_*` env vars; if unset, emails default to `seeker-01@seed.local` (ADMIN), `seeker-02@seed.local` (OWNER), `seeker-03@seed.local` (SEEKER) and password defaults to `SeedPassword123!`.

### Run the Server

```bash
# development (auto-reload)
npm run dev

# production build + start
npm run build
npm run start
```

The API is served at `http://localhost:5000` and Socket.IO on the same port at `/socket.io/`.

---

## API Basics

### Base URL

```text
http://localhost:5000
```

All REST endpoints are under `/api/v1`. Health/root endpoints are at `/` and `/health`.

### Response Format

Every REST response uses one envelope:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Human readable message",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 42,
    "totalPages": 5
  }
}
```

`meta` is only present on paginated list endpoints. For single resources or actions, `data` is `null` or the resource.

### Authentication

- Send the access token as a header: `Authorization: Bearer <accessToken>`.
- Alternatively, browser clients receive httpOnly cookies `accessToken` and `refreshToken` on login/verify/refresh. Cookie-authenticated state-changing requests must include a trusted `Origin` header (CSRF protection).
- Tokens are returned by `POST /auth/login`, `POST /auth/verify-email`, `POST /auth/google`, and `POST /auth/refresh-token` in `data.tokens`:
  ```json
  {
    "user": { "id": "...", "email": "...", "role": "SEEKER" },
    "tokens": { "accessToken": "...", "refreshToken": "..." }
  }
  ```
- Access tokens are invalidated if the account is deleted/blocked or the password is changed/reset.
- Use `POST /auth/refresh-token` with the `refreshToken` in the request body or cookie to get fresh tokens.
- **Public endpoints** that accept optional auth (`GET /properties/:id`, `GET /properties`, review GETs) use the token if present, otherwise behave anonymously.

### Roles & Permissions

| Role | Description |
| --- | --- |
| `SEEKER` | Default role at registration. Can browse, favorite, book, chat, review, pay, report, and apply to become an owner. |
| `OWNER` | Can manage listings, respond to bookings, receive payments, respond to reviews, refund. Obtained via owner application approval. |
| `ADMIN` | Moderation and management of all entities, dashboard, audit logs. |

Route access rules are shown per endpoint in the tables below. `Auth` column: `Public` = no token, `Optional` = token used if present, `SEEKER` / `OWNER` / `ADMIN` = required roles, `Any auth` = any logged-in user.

### Rate Limiting & CSRF

- **Global rate limit:** `RATE_LIMIT_MAX` (default 300) requests per `RATE_LIMIT_WINDOW_MS` (15 min) per IP. Exceeding returns `429`.
- **Auth rate limit:** `AUTH_RATE_LIMIT_MAX` (default 20) unsuccessful requests per window per IP on auth routes (`register`, `verify-email`, `resend-otp`, `login`, `google`, `refresh-token`, `forgot-password`, `reset-password`).
- **OTP cooldown:** 60 seconds between OTP resend requests; OTPs expire in 10 minutes.
- **CSRF:** requests authenticated by cookies (no `Authorization` header) with unsafe HTTP methods must come from an allowed origin (`FRONTEND_URL` / `BACKEND_URL` or same origin). Bearer-token clients are exempt. The Stripe webhook is exempt (signature verified).

### Pagination, Sorting & Filters

Paginated list endpoints accept:

| Query | Description |
| --- | --- |
| `page` | Page number, default `1` |
| `limit` | Page size, default `10`, max `100` |
| `sortBy` | Field to sort by (varies per endpoint; unknown values fall back to default) |
| `sortOrder` | `asc` or `desc` |
| `searchTerm` | Text search (supported on most admin/`my` lists) |

Invalid enum/UUID/number/date/boolean filter values return `400`.

### File Uploads

All file uploads use `multipart/form-data` (memory storage → Cloudinary).

- **Images** (avatar, property photos): `image/jpeg`, `image/png`, `image/webp`.
- **Documents** (owner application): `application/pdf`, `application/msword`, `.docx`, `image/jpeg`, `image/png`, `image/webp`.
- Max file size: `UPLOAD_MAX_FILE_SIZE_MB` (default **5 MB**). Max files per request: `UPLOAD_MAX_FILES` (default **20**).
- **Property create** (`POST /properties`) accepts either:
  - `multipart/form-data` with a `data` field containing the listing JSON as a **string**, plus `images` files (max 10), or
  - plain `application/json` body (no images; upload them afterwards via `POST /properties/:id/images`).
- **Owner application** (`POST /owner-applications/apply`) accepts either:
  - `multipart/form-data` with a `data` field containing JSON, plus document files under field names `GOVERNMENT_ID`, `PROOF_OF_OWNERSHIP`, `AUTHORIZATION_LETTER`, `OTHER` (max 5 each), or
  - plain `application/json` body (no documents; add later via documents endpoint).

### Error Format

```json
{
  "success": false,
  "statusCode": 400,
  "name": "AppError",
  "message": "Validation message",
  "error": {},
  "stack": "..."
}
```

`error` and `stack` are only included in `development`. Common status codes: `400` validation/bad request, `401` unauthenticated/expired token, `403` forbidden/blocked account/untrusted origin, `404` not found, `409` conflict/duplicate, `429` rate limited, `500` server error.

---

## API Endpoints

### Health

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | API root message |
| `GET` | `/health` | Public | Uptime, timestamp, environment, DB status, realtime connections |

---

### Auth

Base path: `/api/v1/auth`

| Method | Endpoint | Auth | Body / Notes |
| --- | --- | --- | --- |
| `POST` | `/register` | Public | `{ firstName, middleName?, lastName?, email, password, phone? }`. Creates a `SEEKER` account and emails a 6-digit OTP. Password 8–72 chars. |
| `POST` | `/verify-email` | Public | `{ email, otp }`. Verifies email, logs in, sets cookies, returns `{ user, tokens }`. |
| `POST` | `/resend-otp` | Public | `{ email }`. Resend verification OTP (60s cooldown). |
| `POST` | `/login` | Public | `{ email, password }`. Returns `{ user, tokens }` and sets auth cookies. |
| `POST` | `/google` | Public | `{ idToken }`. Google sign-in/sign-up. Returns `{ user, tokens }`. |
| `POST` | `/refresh-token` | Public (refresh token) | Reads `refreshToken` from cookie (or body `{ refreshToken }`). Returns new `{ user, tokens }`. |
| `POST` | `/logout` | Public | Clears auth cookies. |
| `POST` | `/forgot-password` | Public | `{ email }`. Sends reset OTP (generic message to prevent account enumeration). |
| `POST` | `/reset-password` | Public | `{ email, otp, newPassword }`. Resets password (revokes old tokens). |
| `POST` | `/change-password` | Any auth | `{ currentPassword, newPassword }`. Revokes previously issued tokens. |
| `GET` | `/me` | Any auth | Current authenticated user (safe fields). |

---

### Users

Base path: `/api/v1/users`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `GET` | `/admin/all` | ADMIN | Paginated list of all accounts. Filters: `role`, `status`, `searchTerm`, `page`, `limit`. |
| `PATCH` | `/me` | Any auth | Update own account: `{ firstName?, middleName?, lastName?, phone? }` (at least one field). `null` clears nullable fields. |
| `POST` | `/me/profile-image` | Any auth | Multipart `image` file (JPEG/PNG/WEBP). Uploads avatar. |
| `DELETE` | `/me/profile-image` | Any auth | Remove own avatar. |
| `GET` | `/:id` | Any auth (self) / ADMIN | View account details. |
| `PATCH` | `/:id/role` | ADMIN | `{ role }` (`SEEKER` \| `OWNER` \| `ADMIN`). Audited; notifies target user. |
| `PATCH` | `/:id/status` | ADMIN | `{ status }` (`ACTIVE` \| `BLOCKED`). Audited; notifies target user. |

---

### Profiles

Base path: `/api/v1/profiles` — roommate profile fields (separate from account fields).

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `GET` | `/me` | Any auth | Own profile (auto-created at registration). |
| `PUT` | `/me` | Any auth | Upsert own profile. All fields optional/nullable: `bio`, `gender`, `occupation`, `university`, `hasPets`, `isSmoker`, `preferredPropertyType`, `preferredCity`, `budgetMin`, `budgetMax`, `moveInDate`, `languages[]`. |
| `DELETE` | `/me` | Any auth | Delete own profile. |
| `GET` | `/admin/all` | ADMIN | Paginated profiles. Filters: `preferredCity`, `gender`, `preferredPropertyType`, `hasPets`, `isSmoker`, `searchTerm`, `page`, `limit`. |
| `GET` | `/:userId` | Any auth | View another user's profile. |
| `DELETE` | `/:userId` | ADMIN | Delete a user's profile (audited). |

---

### Owner Applications

Base path: `/api/v1/owner-applications`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `POST` | `/apply` | SEEKER (verified email) | Submit application. JSON `{ businessName?, message? }`, optionally with multipart documents (`GOVERNMENT_ID`, `PROOF_OF_OWNERSHIP`, `AUTHORIZATION_LETTER`, `OTHER`) + `data` JSON string field. Only one active application allowed. |
| `GET` | `/my` | SEEKER, OWNER | Own applications (`page`, `limit`). |
| `GET` | `/` | ADMIN | All applications. Filters: `status` (`PENDING`/`APPROVED`/`REJECTED`/`WITHDRAWN`), `searchTerm`, `page`, `limit`. |
| `GET` | `/:id` | Applicant or ADMIN | Application details with documents. |
| `PATCH` | `/:id/review` | ADMIN | `{ status: "APPROVED" \| "REJECTED", rejectionReason? }` (`rejectionReason` required when rejecting). Approval upgrades applicant role to `OWNER` and sends welcome email. |
| `DELETE` | `/:id` | SEEKER, OWNER | Withdraw a `PENDING` application. |
| `POST` | `/:id/documents` | SEEKER, OWNER | Multipart `files` (max 5 per request) + `type` (`GOVERNMENT_ID` \| `PROOF_OF_OWNERSHIP` \| `AUTHORIZATION_LETTER` \| `OTHER`, default `OTHER`). |
| `GET` | `/:id/documents/:documentId/file` | Applicant or ADMIN | Stream/preview a document (add `?download=1` to force download). |
| `DELETE` | `/:id/documents/:documentId` | SEEKER, OWNER | Remove a document. |

---

### Properties

Base path: `/api/v1/properties`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Published listings only. Filters: `searchTerm`, `city`, `propertyType`, `furnishing`, `rentalPeriod`, `currency`, `bedrooms`, `maxOccupants`, `minRent`, `maxRent`, `availableFrom`, `amenities` (comma-separated), `page`, `limit`, `sortBy`, `sortOrder`. |
| `GET` | `/my` | OWNER | Own listings. Filters: `status` (`ListingStatus`), `page`, `limit`. |
| `GET` | `/admin/all` | ADMIN | All listings. Filters: `status`, `searchTerm`, `page`, `limit`. |
| `POST` | `/` | OWNER | Create listing (starts as `DRAFT`). JSON or multipart (`data` JSON string + `images` up to 10). Required: `title`, `description`, `propertyType`, `addressLine`, `city`, `countryCode` (2-letter), `rentAmount`. Optional: `furnishing`, `region`, `postalCode`, `latitude`, `longitude`, `bedrooms` (default 1), `bathrooms` (default 1), `maxOccupants` (default 1), `currency` (default `USD`), `rentalPeriod` (default `MONTHLY`), `securityDeposit`, `minimumStay`, `availableFrom`, `houseRules`, `amenities[]`. |
| `GET` | `/:id` | Optional | Published listing public; non-published only owner/admin. |
| `PATCH` | `/:id` | OWNER | Update listing (only `DRAFT`, `REJECTED`, or `PAUSED`). Same fields as create, all optional. |
| `DELETE` | `/:id` | OWNER | Delete `DRAFT` listing; others are archived. |
| `POST` | `/:id/submit-for-review` | OWNER | Move `DRAFT`/`REJECTED` to `PENDING_REVIEW` (requires ≥1 image). |
| `POST` | `/:id/pause` | OWNER | Hide a `PUBLISHED` listing (`PAUSED`). |
| `POST` | `/:id/resume` | OWNER | Make a `PAUSED` listing live again. |
| `POST` | `/:id/archive` | OWNER | Permanently archive listing (not `RENTED`). |
| `PATCH` | `/:id/review` | ADMIN | `{ status: "PUBLISHED" \| "REJECTED", rejectionReason? }` (`rejectionReason` required on reject). |
| `POST` | `/:id/images` | OWNER | Multipart `images` files (up to 10) + optional `altText`. |
| `PATCH` | `/:id/images/:imageId` | OWNER | `{ altText?, isPrimary?, sortOrder? }` (at least one field). |
| `DELETE` | `/:id/images/:imageId` | OWNER | Remove an image. |

---

### Favorites

Base path: `/api/v1/favorites`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `POST` | `/` | SEEKER, OWNER | `{ propertyId }`. Favorite a published property (duplicate returns `409`). |
| `GET` | `/my` | SEEKER, OWNER | Own favorites. Filters: `searchTerm`, `propertyId`, `propertyType`, `status`, `city`, `page`, `limit`. |
| `GET` | `/my/check/:propertyId` | SEEKER, OWNER | Check if a property is favorited (heart icon). |
| `GET` | `/admin/all` | ADMIN | All favorites. Filters: `userId`, `propertyId`, `propertyType`, `status`, `city`, `searchTerm`, `page`, `limit`. |
| `GET` | `/:id` | Favorite owner or ADMIN | Favorite details. |
| `DELETE` | `/:id` | SEEKER, OWNER | Remove favorite by favorite id. |
| `DELETE` | `/property/:propertyId` | SEEKER, OWNER | Remove own favorite by property id (heart toggle). |

---

### Bookings

Base path: `/api/v1/bookings`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `POST` | `/` | SEEKER, OWNER | `{ propertyId, moveInDate, moveOutDate?, occupants?, message? }`. `moveInDate` cannot be in the past; `moveOutDate` must be after move-in. Cannot book own property. |
| `GET` | `/my` | SEEKER, OWNER | Bookings made by the logged-in user. Filters: `status`, `searchTerm`, `propertyId`, `moveInFrom`, `moveInTo`, `page`, `limit`. |
| `GET` | `/incoming` | OWNER | Booking requests received by the owner. Same filters as `/my`. |
| `GET` | `/admin/all` | ADMIN | All bookings. Filters: `status`, `seekerId`, `ownerId`, `propertyId`, `searchTerm`, `moveInFrom`, `moveInTo`, `page`, `limit`. |
| `GET` | `/:id` | Booking parties or ADMIN | Booking details. |
| `PATCH` | `/:id/respond` | OWNER | `{ status: "APPROVED" \| "REJECTED" }`. Approval marks property `RENTED`. |
| `POST` | `/:id/cancel` | SEEKER, OWNER, ADMIN | `{ cancellationReason? }`. Only `PENDING`/`APPROVED` bookings. Admin cancellations audited. |
| `POST` | `/:id/complete` | OWNER | Mark booking complete after the stay ends. |

---

### Payments

Base path: `/api/v1/payments`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `POST` | `/checkout` | SEEKER, OWNER | Create Stripe Checkout session. `{ purpose: "BOOKING" \| "RENT" \| "SECURITY_DEPOSIT" \| "PLATFORM_FEE", bookingId?, ownerId?, amount?, currency?, idempotencyKey? }`. `bookingId` required unless `PLATFORM_FEE`; standalone `PLATFORM_FEE` requires `ownerId`, `amount`, `currency`. Returns payment + `checkoutUrl`/`sessionId`. |
| `GET` | `/my` | SEEKER, OWNER | Payments made by the logged-in user. Filters: `status`, `purpose`, `currency`, `amountMin`, `amountMax`, `createdFrom`, `createdTo`, `searchTerm`, `page`, `limit`. |
| `GET` | `/received` | OWNER | Payments received by the logged-in owner. Same filters. |
| `GET` | `/admin/all` | ADMIN | All payments. Filters: `status`, `purpose`, `bookingId`, `payerId`, `ownerId`, `currency`, `amountMin`, `amountMax`, `createdFrom`, `createdTo`, `searchTerm`, `page`, `limit`. |
| `GET` | `/:id` | Payer, payee owner, or ADMIN | Payment details with refunds. |
| `POST` | `/:id/refund` | OWNER, ADMIN | `{ amount?, reason? }`. Full or partial refund of a successful payment. |
| `POST` | `/:id/admin-cancel` | ADMIN | Cancel an unpaid (`PENDING`/`PROCESSING`) checkout (audited). |
| `POST` | `/webhook` | Stripe signature | Stripe webhook endpoint. Registered with `express.raw()` before JSON parsing; verified via `Stripe-Signature` header. Do not call manually; use Stripe CLI or dashboard. |

**Stripe webhook local testing:**

```bash
npm run stripe:webhook
```

This runs `stripe listen --forward-to localhost:5000/api/v1/payments/webhook` for events:
`checkout.session.completed`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`, `refund.created`, `refund.updated`, `charge.refund.updated`.

---

### Reviews

Base path: `/api/v1/reviews`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `GET` | `/my` | SEEKER, OWNER | Own reviews (all statuses). Filters: `status`, `propertyId`, `bookingId`, `ratingMin`, `ratingMax`, `searchTerm`, `page`, `limit`. |
| `GET` | `/admin/all` | ADMIN | All reviews. Filters: `status`, `propertyId`, `bookingId`, `authorId`, `ratingMin`, `ratingMax`, `searchTerm`, `page`, `limit`. |
| `GET` | `/property/:propertyId/summary` | Optional | Rating summary for a property (average, counts). Non-published property summary restricted to owner/admin. |
| `GET` | `/property/:propertyId` | Optional | Published reviews for a property (`page`, `limit`, `sortBy`, `sortOrder`, `ratingMin`, `ratingMax`, `searchTerm`). |
| `GET` | `/` | Optional | Public feed of published reviews. Filters: `propertyId`, `ratingMin`, `ratingMax`, `searchTerm`, `page`, `limit`. |
| `POST` | `/` | SEEKER, OWNER | `{ bookingId, rating (1–5), comment? }`. Booking must be `COMPLETED`; starts as `PENDING` moderation. |
| `GET` | `/:id` | Optional | Published review public; unpublished only author/owner/admin. |
| `PATCH` | `/:id` | SEEKER, OWNER | Edit own review (only while `PENDING`): `{ rating?, comment? }`. |
| `DELETE` | `/:id` | SEEKER, OWNER | Delete own review (only while `PENDING`). |
| `PATCH` | `/:id/respond` | OWNER | `{ ownerResponse }`. Property owner responds to a published review. |
| `PATCH` | `/:id/moderate` | ADMIN | `{ status: "PUBLISHED" \| "HIDDEN" }`. |

---

### Conversations

Base path: `/api/v1/conversations` — REST chat (Socket.IO realtime uses the same data; see [Realtime Chat](#realtime-chat-socketio)).

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `POST` | `/` | SEEKER, OWNER | `{ propertyId, bookingId?, message?, clientMessageId? }`. Opens or returns existing conversation; optional first message. |
| `GET` | `/my/unread-count` | Any auth | Total unread messages for the logged-in user. |
| `GET` | `/my` | Any auth | Own inbox. Filters: `as=SEEKER\|OWNER`, `unread=true\|false`, `searchTerm`, `page`, `limit`. |
| `GET` | `/admin/all` | ADMIN | All conversations. Filters: `searchTerm`, `seekerId`, `ownerId`, `propertyId`, `page`, `limit`. |
| `GET` | `/:id` | Participant or ADMIN | Conversation details (participants, property, booking, last message, unread count). |
| `POST` | `/:id/messages` | SEEKER, OWNER (participant) | `{ body, clientMessageId? }`. Body 1–5000 chars. Supports idempotent retries via UUID `clientMessageId`. |
| `GET` | `/:id/messages` | Participant or ADMIN | Message history. Filters: `searchTerm`, `senderId`, `isRead=true\|false`, `page`, `limit`, `sortBy`, `sortOrder`. |
| `PATCH` | `/:id/read` | Participant (or ADMIN) | Mark all messages from the other party as read (idempotent). |
| `DELETE` | `/:id/messages/:messageId` | SEEKER, OWNER (sender) | Sender deletes own message. |

---

### Notifications

Base path: `/api/v1/notifications` — system-generated; there is no client create endpoint.

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `GET` | `/my/unread-count` | Any auth | Unread notification count for badge. |
| `GET` | `/my` | Any auth | Own notifications. Filters: `type`, `isRead=true\|false`, `searchTerm`, `createdFrom`, `createdTo`, `page`, `limit`. |
| `PATCH` | `/my/read-all` | Any auth | Mark all own unread notifications as read. |
| `GET` | `/admin/all` | ADMIN | All notifications. Filters: `userId`, `type`, `isRead`, `searchTerm`, `page`, `limit`. |
| `GET` | `/:id` | Owner or ADMIN | Notification details. |
| `PATCH` | `/:id/read` | Owner | Mark one notification as read (idempotent). |
| `DELETE` | `/:id` | Owner | Dismiss/delete own notification. |

---

### Reports

Base path: `/api/v1/reports`

| Method | Endpoint | Auth | Body / Query / Notes |
| --- | --- | --- | --- |
| `POST` | `/` | Any auth | `{ reason, details?, reportedUserId?, propertyId?, bookingId? }`. At least one target required. Notifies admins. |
| `GET` | `/my` | Any auth | Own filed reports. Filters: `status`, `propertyId`, `bookingId`, `searchTerm`, `page`, `limit`. |
| `GET` | `/admin/all` | ADMIN | All reports. Filters: `status`, `propertyId`, `bookingId`, `reporterId`, `reportedUserId`, `assigneeId`, `searchTerm`, `page`, `limit`. |
| `GET` | `/:id` | Reporter, reported user, assignee, or ADMIN | Report details. |
| `PATCH` | `/:id/assign` | ADMIN | `{ assigneeId }`. Assign to an admin (`OPEN` → `UNDER_REVIEW`). |
| `PATCH` | `/:id/status` | ADMIN | `{ status: "UNDER_REVIEW" \| "RESOLVED" \| "DISMISSED", resolution? }` (`resolution` required when resolving). |
| `DELETE` | `/:id` | Reporter (open) / ADMIN | Reporter withdraws open report; admin can delete any. |

---

### Admin

Base path: `/api/v1/admin` — all routes require `ADMIN` role.

| Method | Endpoint | Query / Notes |
| --- | --- | --- |
| `GET` | `/dashboard/overview` | `?days=30` (1–90). Entity counts, revenue totals, last-30-days metrics, needs-attention queues, daily trend series, recent activity lists. |
| `GET` | `/audit-logs` | Paginated admin audit logs. Filters: `targetType` (`AdminAuditType`), `actorId`, `targetId`, `action`, `ipAddress`, `searchTerm`, `createdFrom`, `createdTo`, `page`, `limit`. |
| `GET` | `/audit-logs/:id` | Audit log details. |

Audit logs are written automatically by admin actions across modules (user status/role, property review, booking cancel, payment cancel, refund, review moderation, report updates, owner application review, etc.). There is no create endpoint.

---

## Enums & Status Values

| Enum | Values |
| --- | --- |
| `Role` | `SEEKER`, `OWNER`, `ADMIN` |
| `UserStatus` | `ACTIVE`, `BLOCKED`, `DELETED` |
| `Gender` | `MALE`, `FEMALE`, `OTHER`, `PREFER_NOT_TO_SAY` |
| `AuthProvider` | `GOOGLE`, `CREDENTIAL` |
| `OwnerApplicationStatus` | `PENDING`, `APPROVED`, `REJECTED`, `WITHDRAWN` |
| `OwnerDocumentType` | `GOVERNMENT_ID`, `PROOF_OF_OWNERSHIP`, `AUTHORIZATION_LETTER`, `OTHER` |
| `ListingStatus` | `DRAFT`, `PENDING_REVIEW`, `PUBLISHED`, `REJECTED`, `PAUSED`, `RENTED`, `ARCHIVED` |
| `PropertyType` | `APARTMENT`, `HOUSE`, `ROOM`, `STUDIO`, `SHARED_ROOM`, `OTHER` |
| `FurnishingStatus` | `FURNISHED`, `SEMI_FURNISHED`, `UNFURNISHED` |
| `RentalPeriod` | `DAILY`, `WEEKLY`, `MONTHLY` |
| `BookingStatus` | `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `EXPIRED`, `COMPLETED` |
| `PaymentPurpose` | `BOOKING`, `RENT`, `SECURITY_DEPOSIT`, `PLATFORM_FEE` |
| `PaymentStatus` | `PENDING`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `PARTIALLY_REFUNDED`, `REFUNDED` |
| `PaymentProvider` | `STRIPE` |
| `RefundStatus` | `PENDING`, `SUCCEEDED`, `FAILED`, `CANCELLED` |
| `ReviewStatus` | `PENDING`, `PUBLISHED`, `HIDDEN` |
| `ReportStatus` | `OPEN`, `UNDER_REVIEW`, `RESOLVED`, `DISMISSED` |
| `NotificationType` | `OWNER_APPLICATION`, `LISTING`, `BOOKING`, `PAYMENT`, `REFUND`, `MESSAGE`, `REVIEW`, `SYSTEM` |
| `AdminAuditType` | `USER`, `USER_PROFILE`, `OWNER_APPLICATION`, `PROPERTY`, `BOOKING`, `PAYMENT`, `REFUND`, `REVIEW`, `REPORT` |

---

## Realtime Chat (Socket.IO)

Socket.IO runs on the same HTTP server/port at the default `/socket.io/` path. Every message is persisted via the conversation service first; sockets are only the delivery transport, so REST and socket clients can be mixed freely.

- **Auth:** pass the access token via `io(url, { auth: { token } })`, `Authorization: Bearer` header, or `accessToken` cookie.
- **Client → server:** `conversation:join`, `conversation:leave`, `message:send`, `message:read`, `typing:start`, `typing:stop` (optional ack callbacks).
- **Server → client:** `message:new`, `message:read`, `message:deleted`, `typing:start`, `typing:stop`, `presence:sync`, `presence:update`.
- **Idempotent sends:** send a UUID `clientMessageId`; retries with the same id return the already-saved message instead of duplicating.
- **Scaling:** when Redis is connected, `@socket.io/redis-adapter` broadcasts across replicas automatically. Without Redis, run a single instance only.
- **Env:** `SOCKET_IO_ENABLED` (default `true`), `SOCKET_MESSAGE_RATE_LIMIT_MAX` (default `60` messages/user/minute).

Full protocol, payloads, frontend example, and Nginx/proxy notes: see [`project.md`](./project.md).

---

## Stripe Webhook

The webhook route `POST /api/v1/payments/webhook` is mounted **before** `express.json()` with `express.raw({ type: "application/json" })` so Stripe signature verification uses the raw request body. It is intentionally not behind `auth()` or `csrfProtection` — Stripe signs requests with `Stripe-Signature`.

Local development:

```bash
stripe login
npm run stripe:webhook
```

Set `STRIPE_WEBHOOK_SECRET` to the signing secret printed by the Stripe CLI (or your dashboard webhook secret in production). Processed event IDs are stored in `stripe_webhook_events` for idempotency.

---

## Postman Collection

Import [`postman_collection.json`](./postman_collection.json) into Postman (File → Import) or use the Postman CLI/newman.

**What's included:**

- All **112 requests** organized into folders: Health, Auth, Users, Profiles, Owner Applications, Properties, Favorites, Bookings, Payments, Reviews, Conversations, Notifications, Reports, Admin.
- Collection variables for `baseUrl` (default `http://localhost:5000`), role tokens, credentials, and resource IDs.
- Login requests for **Seeker**, **Owner**, and **Admin** automatically save tokens into collection variables (`seekerToken`, `ownerToken`, `adminToken`, `refreshToken`) via test scripts.
- Create requests (property, booking, review, favorite, report, conversation, message, payment, owner application) automatically save the created resource `id` into the matching collection variable.
- Request bodies, query parameter examples, and descriptions with auth role requirements.

**Quick start:**

1. Start the API (`npm run dev`) and optionally seed the database (`npm run seed`).
2. Import `postman_collection.json`.
3. Update collection variables:
   - `seekerEmail`, `seekerPassword`, `ownerEmail`, `ownerPassword`, `adminEmail`, `adminPassword` — match your `.env` seed credentials if you seeded, or register/verify a new user.
   - `baseUrl` if not running on `http://localhost:5000`.
   - Resource ID variables (`propertyId`, `bookingId`, etc.) default to seeded UUIDs if you ran `npm run seed`; otherwise run the relevant create requests to populate them.
4. Run **Auth → Login (Seeker)**, **Login (Owner)**, and **Login (Admin)** first so role tokens are captured.

> **Note:** OTP-based endpoints (`verify-email`, `reset-password`) need the 6-digit OTP from the email (or from the server console in development when SMTP is unavailable).

---

## Scripts

| Script | Command | Description |
| --- | --- | --- |
| `dev` | `tsx watch src/server.ts` | Run in development with auto-reload |
| `build` | `tsup` | Bundle to `dist/` |
| `start` | `node dist/server.js` | Run built server |
| `seed` | `tsx src/app/utils/seed.ts` | Seed demo data (20 records per model) |
| `stripe:webhook` | `stripe listen --forward-to ...` | Forward Stripe events locally |
| `format:check` / `format:fix` | Biome format | Check / auto-fix formatting |
| `lint:check` / `lint:fix` | Biome lint | Check / auto-fix lint issues |

---

## Domain Workflows

1. **Seeker → Owner:** register → verify email OTP → (optional) fill profile → `POST /owner-applications/apply` with documents → admin `PATCH /owner-applications/:id/review` with `APPROVED` → role becomes `OWNER`.
2. **Listing lifecycle:** owner `POST /properties` (DRAFT) → upload images → `POST /properties/:id/submit-for-review` (PENDING_REVIEW) → admin `PATCH /properties/:id/review` (PUBLISHED or REJECTED) → owner can pause/resume/archive.
3. **Booking lifecycle:** seeker `POST /bookings` (PENDING) → owner `PATCH /bookings/:id/respond` (APPROVED/REJECTED; approval marks property RENTED) → payment checkout → owner `POST /bookings/:id/complete` (COMPLETED) → seeker `POST /reviews` (PENDING) → admin `PATCH /reviews/:id/moderate` (PUBLISHED/HIDDEN).
4. **Payment lifecycle:** `POST /payments/checkout` creates Stripe Checkout session → user pays on hosted page → Stripe webhook updates payment to `SUCCEEDED` and records payout → owner/admin can refund via `POST /payments/:id/refund`.
5. **Chat:** seeker `POST /conversations` with `propertyId` → participants exchange messages over REST and/or Socket.IO → unread counts, read receipts, typing, and presence events keep both sides in sync.
6. **Moderation:** users file reports; admins assign (`PATCH /reports/:id/assign`) and update status (`PATCH /reports/:id/status`), with audit trail in `/admin/audit-logs`.

**Automated jobs (in-process `node-cron`):**
- Every 10 minutes: delete unverified owner applications older than 1 hour.
- Every hour: mark `PENDING` bookings as `EXPIRED` once their move-in date has passed.

**Production notes:**
- Redis is required in production (startup fails without it) for OTP storage and Socket.IO cross-replica broadcasting.
- `stripe_webhook_events` provides webhook idempotency.
- Graceful shutdown disconnects sockets, closes HTTP, disconnects Prisma and Redis on `SIGINT`/`SIGTERM`.
