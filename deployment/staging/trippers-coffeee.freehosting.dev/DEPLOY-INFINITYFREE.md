# Trippers Coffee — InfinityFree deployment

This folder contains the application files for the InfinityFree `htdocs` web root.

## 1. Create the MySQL database

In the InfinityFree Control Panel, create a MySQL database and user. Copy the exact database host, database name, username, and password from the panel. InfinityFree names usually include an account prefix; do not use the local XAMPP values.

In phpMyAdmin, select the new database and import `database/trippers_coffee_db.sql`. This is the database export supplied with the project and includes its current data. Keep the `database/` folder in place; the root `.htaccess` blocks web access to it.

## 2. Set the database credentials

Copy `.env.example` to `.env` in this folder and fill in:

- `TRIPPERS_DB_HOST`: MySQL hostname from the hosting panel
- `TRIPPERS_DB_NAME`: full prefixed database name
- `TRIPPERS_DB_USER`: full prefixed database username
- `TRIPPERS_DB_PASSWORD`: database password
- `TRIPPERS_DB_PORT`: leave as `3306` unless the panel specifies another port

The `.env` file is denied by `.htaccess`. Never share or publish it.

## 3. Upload and configure the site

Choose PHP 8.1 or newer in the hosting control panel and make sure PDO MySQL is enabled. Upload the **contents of this folder** into the domain's `htdocs` directory, preserving the directories and `.htaccess` file. If you upload this folder itself instead, the site will be under a subfolder URL.

Keep `uploads/` writable by PHP so product and profile images can be saved. Do not remove its `.htaccess` file.

## 4. Sign in

Open the domain. The root page opens `/auth/customer-login.html`, the shared sign-in for customers and administrators. Use an administrator account already present in the imported database; successful administrator sign-in opens the dashboard. The project’s `backend/scripts/create_admin.php` is CLI-only; if no working administrator account is in the export, create one from a trusted PHP CLI environment after configuring `.env`, or contact the project maintainer for account recovery. Do not expose that CLI script as a public web installer.

Password recovery sends a one-hour reset link over external SMTP. Add `TRIPPERS_SMTP_HOST`, `TRIPPERS_SMTP_PORT=587`, `TRIPPERS_SMTP_USER`, `TRIPPERS_SMTP_PASSWORD`, and `TRIPPERS_MAIL_FROM` to the private `.env` file. InfinityFree restricts PHP `mail()`; use an external SMTP provider. For Gmail, use an app password. The public page will show an administrator contact message until SMTP is configured.

The public storefront is at `/website/`. Google sign-in and PayMongo payments remain optional and need their own provider credentials and callback configuration.

## Included files

- Application PHP, HTML, CSS, JavaScript, images, and upload folders
- The project `.htaccess` with private backend/database paths blocked
- The supplied current database export at `database/trippers_coffee_db.sql`
- SQL migration files under `database/migrations/`

Documentation and local development files are not needed in `htdocs` and are not included.
