# Ali Mohsen Maruf — Portfolio

Portfolio with a public question inbox at `/ask` and a private review panel at `/admin`. The site is served by the Node app in `app.js`; submissions are stored in MariaDB through Prisma.

## Plesk setup

1. Create a MariaDB database and database user in Plesk.
2. In the domain's **Node.js** settings, set the application root to this project directory, the document root to the same directory, and the startup file to `app.js`.
3. Set `DATABASE_URL` to the MariaDB connection string from Plesk, for example `mysql://user:password@127.0.0.1:3306/database`. URL-encode special characters in the password. Set `ADMIN_SESSION_SECRET` to a long random value (for example, generate one with `openssl rand -hex 32`). Keep both values in Plesk environment variables and out of source control.
4. Run `npm install`, then `npx prisma migrate deploy` from the application root. Restart the app in Plesk.

Plesk's Node.js support runs the configured startup file and provides custom environment variables; see [Plesk Node.js support](https://docs.plesk.com/en/customer-documentation/website-management/web-applications/nodejs-support/). Prisma's `mysql` connector supports MariaDB; see [Prisma's MySQL and MariaDB connector docs](https://www.prisma.io/docs/orm/v6/overview/databases/mysql).

Admin password format is the weekday plus Dhaka local time, such as `monday10.20am`. It is accepted within five minutes either side of the stated time. A successful login creates an HttpOnly, Secure, SameSite=Strict session cookie valid for two hours. The requested time-based password is predictable, so host-level access restrictions or stronger authentication are advisable if the panel needs stronger protection.

The Prisma schema and initial migration are in `prisma/`. `/api/questions` serves the public question list and submissions; admin requests use the same endpoint with the signed session cookie.
