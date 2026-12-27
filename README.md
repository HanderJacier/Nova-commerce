# Nova Commerce

Nova Commerce is a full-stack commerce demo built with **Next.js 16**, **React 19**, **Laravel 12**, **Sanctum**, and **MySQL or SQLite**. It demonstrates a customer storefront and a role-protected product administration workflow.

## Features

- Product catalog with category/search/price/stock filters, API-backed sorting and pagination, persistent favorites, and product detail view
- Authenticated cart with inventory-aware quantity controls
- Checkout with transactional stock checks and order snapshots
- Admin-managed fixed and percentage promotion codes with minimum cart value, activation dates, and redemption limits
- Order confirmation email after checkout (configure SMTP to deliver outside local development)
- Customer order history, shareable order URLs that require sign-in, and a timestamped status timeline
- Cancellation of pending orders with stock restoration
- Admin product CRUD, active/inactive visibility, low-stock summary, search, and pagination
- Admin inventory adjustments and a per-product audit trail with starting quantity, ending quantity, actor, and linked order
- Admin order queue with customer/order search, status filters, revenue summary, and validated fulfillment transitions
- Admin sales reports with a Vietnam-local date filter, daily revenue, order status counts, best sellers, and CSV export
- Server-enforced admin authorization and customer-owned order access
- Backend feature tests for checkout, inventory, order ownership, cancellation, and admin permissions

## First-time setup (Windows PowerShell)

From the repository root, use PHP 8.2 or newer with `pdo_sqlite`, Composer, and Node.js 24. Run these setup commands for a fresh checkout.

```powershell
Push-Location backend
composer install
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path database\database.sqlite)) { New-Item -ItemType File database\database.sqlite }
php artisan key:generate
php artisan migrate --seed
Pop-Location
```

The example environment uses SQLite. To use MySQL instead, set `DB_CONNECTION=mysql` and configure `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD` in `backend\.env` before running migrations. Keep an existing `.env` and `APP_KEY`; do not regenerate the key on an already configured project.

Install frontend packages:

```powershell
npm --prefix frontend ci
```

## Run both servers with one command

From the project root in PowerShell:

```powershell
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

GitHub Actions runs the backend tests and the frontend lint and production build on pushes and pull requests.

## Demo the order lifecycle

1. Open the storefront, browse `/products`, and buy a product from its detail page. Checkout opens the tracking page for the new order.
2. Sign in as an admin in another browser profile. Under **Quản trị → Đơn hàng**, move the order to **Đã xác nhận**. Open the order number to inspect its recorded history.
3. Refresh the customer's tracking page to see the new event. Under **Quản trị → Sản phẩm → Tồn kho**, check the movement recorded at checkout and adjust the inventory with a reason.
4. Place another order and cancel it while it is pending. Its detail page records the cancellation and the inventory history shows the restored stock.

Existing installations should run `php artisan migrate` in `backend`. The new tables record events from the upgrade onward. Seeding adds missing sample products without resetting stock on existing products.

## Demo a promotion

In **Quản trị → Ưu đãi**, create a code such as `NOVA10` for 10% off, with a minimum cart value of 500.000₫ and a limit of two orders. Apply it in the shipping step of checkout to preview the total. The API checks eligibility again when the order is placed. A quote leaves the redemption count unchanged, and the final order and confirmation email preserve the applied code and discount.

Free shipping uses the subtotal before discounts. A successful checkout consumes one redemption, including when the order is later cancelled. Existing orders keep their discount when an admin edits or disables the code.

## Read the sales report

Open **Quản trị → Báo cáo** for the latest 14 days by default. Choose a date range of up to 90 days or download its daily totals as CSV. Dates use Vietnam time and group by the day the order was placed. Revenue includes only orders whose current status is delivered and reflects discounts and shipping. Best sellers are ranked by units delivered, with item subtotals before order-level discounts.

## Project layout

- `frontend/app` — storefront and admin interface
- `backend/app/Http/Controllers` — REST API controllers
- `backend/routes/api.php` — API routes
- `backend/database/migrations` — relational schema
- `backend/tests/Feature` — API and commerce-flow tests
