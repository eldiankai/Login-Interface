<div align="center">

  <img src="public/brand-mark.svg" width="88" height="88" alt="Login Interface key logo">

  # Login Interface

  **A self-hosted authentication starter with multiple sign-in options.**

  <p>
    <a href="https://github.com/eldiankai/Login-Interface"><img src="https://img.shields.io/badge/status-in%20development-2563eb?style=flat-square" alt="In development"></a>
    <img src="https://img.shields.io/badge/Node.js-20%2B-2563eb?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 20+">
    <img src="https://img.shields.io/badge/PostgreSQL-13%2B-2563eb?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 13+">
    <img src="https://img.shields.io/badge/license-AGPL--3.0-2563eb?style=flat-square" alt="AGPL 3.0">
  </p>

  <p>
    Google · GitHub · Discord · Microsoft · LinkedIn · Email code
  </p>

</div>

---

## 🔐 About

Login Interface is a self-hosted authentication application built around a simple idea: let people choose how they want to sign in, while keeping identity, sessions, and provider credentials under the control of the application owner.

It includes a responsive sign-in experience, OAuth provider integrations, passwordless email verification codes, account linking, PostgreSQL-backed sessions, and an administrator area for basic user and session management.

The project is designed as a foundation that can be configured and extended for a website or application. It is not a hosted identity service: you supply the database, OAuth applications, email delivery, and deployment environment.

## ✨ Features

### Sign-in options

| Method | What it does | Configuration |
| --- | --- | --- |
| Google | OAuth sign-in using OpenID Connect | Google client ID and secret |
| GitHub | OAuth sign-in with verified primary email lookup | GitHub client ID and secret |
| Discord | OAuth sign-in with identity and email scopes | Discord client ID and secret |
| Microsoft | Microsoft identity sign-in | Microsoft client ID and secret |
| LinkedIn | OpenID Connect sign-in | LinkedIn client ID and secret |
| Email | Six-digit, passwordless verification code | SMTP settings |

Only providers with both client credentials configured are shown on the sign-in page. Email sign-in appears when SMTP is configured.

### Accounts and sessions

- Account page with profile and connected sign-in methods.
- Connect additional OAuth providers to an existing signed-in account.
- Disconnect a provider when another valid sign-in method remains.
- PostgreSQL-backed session storage.
- HTTP-only, same-site session cookie with secure mode in production.
- Seven-day rolling session lifetime.

### Administrator tools

- Administrator access bootstrapped through `ADMIN_EMAILS`.
- Admin dashboard at `/admin`.
- View the latest 200 registered accounts.
- Assign or remove the `admin` role.
- See active session counts.
- Revoke sessions for a selected account. When revoking your own sessions, the current administrator session is retained.

### Security foundations

- OAuth state validation and PKCE (S256).
- Session regeneration after successful sign-in.
- CSRF token validation for protected requests.
- Same-origin checks on state-changing requests.
- Rate limits on authentication and email-code requests.
- Short-lived email codes, attempt limits, keyed HMAC digests, and timing-safe comparison.
- Helmet security headers and a restrictive Content Security Policy.
- Server-side provider secrets; no OAuth client secrets in browser code.
- PostgreSQL-backed users, provider accounts, email codes, and sessions.

> Security controls are a foundation, not a security certification. Review the deployment, proxy, database, email provider, and operational settings before exposing an instance publicly.

## 🧰 Stack

- **Runtime:** Node.js 20+
- **Server:** Express 4
- **Database:** PostgreSQL 13+
- **Sessions:** express-session with connect-pg-simple
- **OAuth:** Provider authorization-code flows with PKCE
- **Email:** Nodemailer over SMTP
- **Security:** Helmet, express-rate-limit, CSRF and origin validation
- **Deployment:** Docker and Docker Compose

## 🚀 Quick start

### Requirements

- Node.js 20 or newer
- PostgreSQL 13 or newer
- OAuth application credentials for each provider you want to enable
- SMTP credentials if you want email sign-in

### 1. Get the source

```bash
git clone https://github.com/eldiankai/Login-Interface.git
cd Login-Interface
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example file:

```bash
cp .env.example .env
```

Set at least these values:

```env
NODE_ENV=development
PORT=3000
APP_URL=http://localhost:3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/login_interface
SESSION_SECRET=replace-with-a-random-secret-of-at-least-32-characters
```

Generate a strong session secret instead of using the example value:

```bash
openssl rand -base64 48
```

Add the generated value to `SESSION_SECRET`.

### 4. Create the database

Create a PostgreSQL database named `login_interface`, or update `DATABASE_URL` to point to an existing database.

The application applies its SQL schema and creates the PostgreSQL session table when it starts. The database user needs permission to create and alter the required tables and indexes.

### 5. Start the application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Useful commands:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start with Node watch mode |
| `npm start` | Start the production server |
| `npm run check` | Run JavaScript syntax checks |
| `npm test` | Run the Node.js test suite |

## 🔑 OAuth provider setup

Create an OAuth application in each provider's developer console. Set its callback URL to the exact URL below and add the matching client ID and secret to `.env`.

| Provider | Callback URL |
| --- | --- |
| Google | `https://YOUR-DOMAIN/api/auth/google/callback` |
| GitHub | `https://YOUR-DOMAIN/api/auth/github/callback` |
| Discord | `https://YOUR-DOMAIN/api/auth/discord/callback` |
| Microsoft | `https://YOUR-DOMAIN/api/auth/microsoft/callback` |
| LinkedIn | `https://YOUR-DOMAIN/api/auth/linkedin/callback` |

For local development, replace `https://YOUR-DOMAIN` with `http://localhost:3000`.

Example environment configuration:

```env
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=

DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=

MICROSOFT_CLIENT_ID=
MICROSOFT_CLIENT_SECRET=

LINKEDIN_CLIENT_ID=
LINKEDIN_CLIENT_SECRET=
```

Keep the provider scopes and callback URLs consistent with the OAuth application settings. A provider is automatically hidden until both of its credentials are present.

## ✉️ Email sign-in setup

Email sign-in uses a six-digit one-time code. Configure an SMTP account:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
EMAIL_FROM=Login Interface <no-reply@example.com>
OTP_TTL_MINUTES=10
```

Use the SMTP host, port, TLS mode, username, and password supplied by your email provider. Do not commit real SMTP credentials.

The email method is enabled only when `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are set.

## 🛡️ Administrator setup

Add one or more trusted, verified email addresses to the environment:

```env
ADMIN_EMAILS=you@example.com,another-admin@example.com
```

Sign in using an identity that provides a verified matching email address, or use email sign-in. The account is promoted to the administrator role when its session is loaded.

Open:

```text
https://YOUR-DOMAIN/admin
```

Configured administrator emails are protected from demotion through the dashboard. Keep this list limited to trusted operators.

## 🐳 Docker deployment

The repository includes a Dockerfile and Docker Compose configuration for the application and PostgreSQL.

1. Copy `.env.example` to `.env`.
2. Set a strong `POSTGRES_PASSWORD` and `SESSION_SECRET`.
3. Set `APP_URL` to the public origin when deploying.
4. Add the OAuth and SMTP credentials you intend to use.
5. Start the stack:

```bash
docker compose up --build -d
```

The application listens on port `3000`. PostgreSQL data is stored in the named `login_data` volume.

For production, terminate HTTPS at a trusted reverse proxy. If the app is behind a proxy that sets forwarding headers, configure `TRUST_PROXY=1` only for that trusted deployment topology.

## ⚙️ Environment reference

| Variable | Required | Description |
| --- | --- | --- |
| `APP_URL` | Yes | Exact application origin; no path or trailing slash |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `SESSION_SECRET` | Yes | Random secret, at least 32 characters |
| `NODE_ENV` | Recommended | Use `production` for production |
| `PORT` | No | HTTP port; defaults to `3000` |
| `TRUST_PROXY` | No | Set to `1` only behind a trusted proxy |
| `DATABASE_SSL` | No | Set to `true` when PostgreSQL requires verified TLS |
| `ADMIN_EMAILS` | No | Comma-separated administrator email addresses |
| `*_CLIENT_ID` | Per provider | OAuth client ID |
| `*_CLIENT_SECRET` | Per provider | OAuth client secret |
| `SMTP_HOST` | For email | SMTP server hostname |
| `SMTP_PORT` | For email | SMTP server port; defaults to `587` |
| `SMTP_SECURE` | No | Set to `true` for implicit TLS |
| `SMTP_USER` | For email | SMTP username |
| `SMTP_PASS` | For email | SMTP password |
| `EMAIL_FROM` | No | Sender address; defaults to SMTP username |
| `OTP_TTL_MINUTES` | No | Email code lifetime; defaults to `10` |

See [`.env.example`](.env.example) for the complete template.

## 🧭 Application routes

### Pages

| Path | Description |
| --- | --- |
| `/` | Sign-in page |
| `/account` | Signed-in account and connected providers |
| `/admin` | Administrator dashboard |
| `/health` | Basic health response |

### API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/csrf` | Issue/read the session CSRF token |
| `GET` | `/api/me` | Current signed-in user |
| `GET` | `/api/providers` | Enabled sign-in providers |
| `GET` | `/api/auth/:provider` | Start OAuth sign-in or account linking |
| `GET` | `/api/auth/:provider/callback` | Complete OAuth sign-in |
| `POST` | `/api/email/request` | Send a one-time email code |
| `POST` | `/api/email/verify` | Verify the email code |
| `GET` | `/api/accounts` | List connected providers |
| `DELETE` | `/api/accounts/:provider` | Disconnect a provider |
| `POST` | `/api/logout` | End the current session |
| `GET` | `/api/admin/users` | List users (admin only) |
| `PATCH` | `/api/admin/users/:id/role` | Change a user's role (admin only) |
| `DELETE` | `/api/admin/users/:id/sessions` | Revoke a user's sessions (admin only) |

Protected write requests require the session CSRF token and a same-origin request.

## 🗂️ Project structure

```text
.
├── db/
│   └── schema.sql          # Users, accounts, email codes and role schema
├── docs/
│   └── SETUP.md            # Additional setup and deployment notes
├── public/
│   ├── index.html          # Sign-in interface
│   ├── styles.css          # Sign-in styles
│   ├── app.js              # Sign-in interactions
│   ├── account.html        # Account page
│   ├── account.css
│   ├── account.js
│   ├── admin.html          # Admin dashboard
│   ├── admin.css
│   ├── admin.js
│   └── brand-mark.svg      # Generated blue lock logo
├── src/
│   ├── auth.js             # OAuth, email and account APIs
│   ├── email.js            # SMTP delivery
│   ├── providers.js        # OAuth provider definitions
│   └── security.js         # Tokens, PKCE, CSRF and origin checks
├── tests/
│   └── security.test.js    # Security helper tests
├── .env.example
├── Dockerfile
├── docker-compose.yml
├── package.json
└── server.js               # Express application entry point
```

## 🔒 Production checklist

Before making an instance public:

- [ ] Use HTTPS and set `NODE_ENV=production`.
- [ ] Replace all example passwords and secrets.
- [ ] Use a unique, high-entropy `SESSION_SECRET`.
- [ ] Register exact production OAuth callback URLs.
- [ ] Configure SMTP and verify delivery and domain authentication.
- [ ] Restrict `ADMIN_EMAILS` to trusted addresses.
- [ ] Back up PostgreSQL and test a restore.
- [ ] Restrict database network access and use TLS where required.
- [ ] Set `TRUST_PROXY=1` only when the proxy configuration is trusted.
- [ ] Use a shared rate-limit store before running multiple app replicas; the included limiter is process-local.
- [ ] Add and publish your own Terms of Service and Privacy Policy.
- [ ] Review logs, alerts, retention, and incident response for your deployment.

## ⚠️ Current scope

This repository provides authentication and basic administrator controls. It does not currently include:

- Passkeys or WebAuthn.
- Two-factor authentication.
- A full audit-log or login-history interface.
- User self-service account deletion.
- Multi-tenant organization management.
- A hosted identity API or managed authentication service.

OAuth and SMTP integrations require real credentials and must be tested in the target environment. The presence of an integration in the code does not mean it has been configured or verified for your deployment.

## 📄 License

This project is distributed under the **GNU Affero General Public License v3.0**. See [LICENSE](LICENSE) for the full terms.

---

<div align="center">

  **Login should feel simple. Identity should stay in your hands.**

  <sub>Built for projects that need control over their own sign-in experience.</sub>

</div>
