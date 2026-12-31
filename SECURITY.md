# Security Policy

## Reporting a Vulnerability

Please **do not** open public GitHub issues for security vulnerabilities.
Report security findings privately to the repository maintainers via GitHub Private Vulnerability Reporting (or `security@docsearch.health` once configured for production operations).

Include:
- Affected component/file and endpoint
- Reproduction steps or minimal proof-of-concept
- Potential impact (cross-tenant access, auth bypass, PHI exposure, etc.)

## Core Security Architecture

- **Database Isolation:** PostgreSQL 18 with `FORCE ROW LEVEL SECURITY` on tenant-scoped tables, least-privilege `docsearch_app` role (`NOSUPERUSER`, `NOBYPASSRLS`), and HMAC-verified transaction-local context (`core.verify_and_set_context`).
- **Authentication & Sessions:** HS256 JWT with strict issuer/audience/expiry validation, `scrypt` password hashing, `HttpOnly` cookie session support + double-submit CSRF (`docsearch_csrf_token` / `x-csrf-token`), origin-aware `secureFetch()` across all 4 web apps, and RFC 6238 TOTP MFA (`REQUIRE_ADMIN_MFA`).
- **Input Validation & Injection Defense:** Parameterized Drizzle SQL queries, Zod v4 validation (`parseWithSchema` / `SafeObjectBodySchema` rejecting non-objects, excessive depth/breadth, and `__proto__`/`constructor`/`prototype` keys) across all mutation-bearing API route files.
- **Rate Limiting & Abuse Protection:** Hospital NAT-safe distributed rate limiting backed by Redis (`docsearch:rl:`) when `REDIS_URL` is configured, dedicated webhook bucket (`600 req/min/IP`), and `skipOnError: true` failover.
- **Webhooks & External Integrations:** Constant-time HMAC/secret verification for Razorpay, Meta WhatsApp, Telegram, and ABDM callbacks (fail-closed in production when secrets are unset).
- **Headers & Build Hygiene:** Helmet + NGINX shared security headers (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 0`, `Referrer-Policy`, `Permissions-Policy`), zero `*.map` source maps in `dist/bundle`, and `0` production dependency vulnerabilities.

## Production Deployment Prerequisites

Never deploy with default or placeholder secrets. Before exposing any production environment:
1. Supply unique cryptographic values for `JWT_SECRET`, `ENCRYPTION_KEY`, `DATABASE_CONTEXT_SECRET`, `BACKUP_ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `FOUNDER_MASTER_KEY`, `FOUNDER_TOTP_SECRET`, and all enabled webhook secrets.
2. Enable `DATABASE_SSL=true`, `REQUIRE_REDIS_IN_PROD=true`, and `REQUIRE_ADMIN_MFA=true`.
3. Terminate TLS 1.2/1.3 at the edge/ingress (Cloudflare or NGINX Ingress with cert-manager).
4. Run `BACKUP_DATABASE_URL` with a read/backup role that bypasses RLS so tenant rows are never silently omitted from encrypted backups.
