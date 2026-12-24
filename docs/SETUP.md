# Setup

## Requirements

- Node.js 20 or newer
- PostgreSQL 13 or newer
- SMTP credentials if email sign-in is enabled

## Run locally

1. Copy `.env.example` to `.env`.
2. Create a PostgreSQL database named `login_interface`.
3. Set `DATABASE_URL` and a random `SESSION_SECRET` with at least 32 characters.
4. Run `npm install`.
5. Run `npm run check` and `npm test`.
6. Start the app with `npm run dev`.

The schema and PostgreSQL-backed session table are created automatically on startup.

## OAuth callback URLs

Register the exact callback URL for each provider you enable:

- Google: `https://YOUR-DOMAIN/api/auth/google/callback`
- GitHub: `https://YOUR-DOMAIN/api/auth/github/callback`
- Discord: `https://YOUR-DOMAIN/api/auth/discord/callback`
- Microsoft: `https://YOUR-DOMAIN/api/auth/microsoft/callback`
- LinkedIn: `https://YOUR-DOMAIN/api/auth/linkedin/callback`

For local development, replace the domain with `http://localhost:3000`.

Set both the matching `*_CLIENT_ID` and `*_CLIENT_SECRET` values in `.env`. A provider is shown only when both are present. The configured `APP_URL` must be the exact origin (scheme + host + optional port), with no path or trailing slash.

## Email sign-in

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`. The app sends short-lived six-digit codes. Codes are stored as keyed digests, expire automatically, and have a limited number of verification attempts.

## Production notes

- Use HTTPS and set `NODE_ENV=production`.
- Use a high-entropy `SESSION_SECRET`; never commit `.env`.
- Set `TRUST_PROXY=1` only when the app is behind a trusted reverse proxy that sets forwarding headers.
- Set `DATABASE_SSL=true` when your PostgreSQL provider requires TLS with certificate verification.
- The included request limiter uses process memory. Use a shared rate-limit store before running multiple app replicas.
- Keep provider secrets on the server. Never place OAuth secrets in frontend code.
- Configure real Terms and Privacy Policy pages before opening the service to the public.

## Docker

After creating and filling in `.env`, run:

```sh
docker compose up --build
```

The compose stack starts PostgreSQL and the web app. The app listens on port 3000.


## Administrator access

Set `ADMIN_EMAILS` to a comma-separated list of email addresses that should receive administrator access, for example:

```env
ADMIN_EMAILS=owner@example.com
```

The address must sign in using a provider that returns a verified email or use email OTP. The application promotes matching accounts to the administrator role when their session is loaded. Administrators can view the latest 200 accounts at `/admin` and assign or remove the administrator role for other accounts. Addresses listed in `ADMIN_EMAILS` are protected from demotion in the dashboard.

Role changes require the signed-in session's CSRF token and a same-origin request. Keep `ADMIN_EMAILS` restricted to trusted operators.
