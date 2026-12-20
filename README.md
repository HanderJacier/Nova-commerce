# Nova Commerce

Nova Commerce is a full-stack commerce demo built with **Next.js 16**, **React 19**, **Laravel 12**, **Sanctum**, and **MySQL or SQLite**. It demonstrates a customer storefront and a role-protected product administration workflow.

## Features

- Product catalog with category/search/price/stock filters, API-backed sorting and pagination, persistent favorites, and product detail view
- Authenticated cart with inventory-aware quantity controls
- Checkout with transactional stock checks and order snapshots
- Order confirmation email after checkout (configure SMTP to deliver outside local development)
- Customer order history and cancellation of pending orders with stock restoration
- Admin product CRUD, active/inactive visibility, low-stock summary, search, and pagination
- Admin order queue with customer/order search, status filters, revenue summary, and validated fulfillment transitions
- Server-enforced admin authorization and customer-owned order access
- Backend feature tests for checkout, inventory, order ownership, cancellation, and admin permissions

## First-time setup (Windows PowerShell)

Run these setup commands once:

```powershell
cd D:\Project\nova-commerce\backend
composer install
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path database\database.sqlite)) { New-Item -ItemType File database\database.sqlite }
php artisan key:generate
php artisan migrate --seed
```

The example environment uses SQLite. To use MySQL instead, set `DB_CONNECTION=mysql` and configure `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD` in `backend\.env` before running migrations. Keep an existing `.env` and `APP_KEY`; do not regenerate the key on an already configured project.

Install frontend packages:

```powershell
npm --prefix D:\Project\nova-commerce\frontend install
```

## Run both servers with one command

From the project root in PowerShell:

```powershell
cd D:\Project\nova-commerce
.\run.bat
```

The script starts Laravel at `http://127.0.0.1:8000` and Next.js at `http://127.0.0.1:3000` in the same terminal. Press **Ctrl+C** to stop both. The first run may download `concurrently` through `npx`. Open `http://localhost:3000` in your browser. The frontend uses `http://127.0.0.1:8000/api` by default; override it with `NEXT_PUBLIC_API_URL` in `frontend\.env.local` if needed.

## Order email

After checkout, the API sends an order confirmation email using the Laravel mail settings in `backend\.env`. The example configuration uses `MAIL_MAILER=log`, which writes messages to the Laravel log for local development instead of delivering them. Set `MAIL_MAILER=smtp` and configure the `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, and `MAIL_FROM_*` values for a real mail provider. Transport failures are recorded in the Laravel log; they do not undo an order that was already placed.

## Admin access

Set a unique admin email and a password of at least 16 characters in `backend\.env`:

```dotenv
NOVA_ADMIN_EMAIL=admin@example.test
NOVA_ADMIN_PASSWORD=replace-with-a-unique-16-character-password
```

Then provision the account with `php artisan db:seed` and sign in through the storefront. The **Quản trị** link opens `/admin`. The API independently checks the authenticated user's admin role; hiding the link is not used as authorization.

## Tests

From `backend`:

```powershell
php artisan test
```

The configured test suite uses in-memory SQLite, so the PHP CLI must have `pdo_sqlite` enabled.

## Project layout

- `frontend/app` — storefront and admin interface
- `backend/app/Http/Controllers` — REST API controllers
- `backend/routes/api.php` — API routes
- `backend/database/migrations` — relational schema
- `backend/tests/Feature` — API and commerce-flow tests
