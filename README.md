# CircleUp · Week 1

The member app runs on port 3000, the admin portal on 3001 and the Fastify API on 4000. The Expo app uses the same API.

## Start locally

Install Node 22.13+ and pnpm 10.33.0. From the repository root run `pnpm install --frozen-lockfile`, configure email delivery as described below, then run `pnpm dev`. Open http://localhost:3000, register with an email address and a password of at least 12 characters, verify the email, create a group and choose **Invite someone**. Open the link in a different browser profile to join as a second member.

## Email verification

Copy `.env.example` to `.env` at the repository root. Set `GMAIL_USER` to the Google mailbox that sends CircleUp email. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN` to the OAuth client and refresh token for that mailbox. `GOOGLE_REDIRECT_URI` defaults to `https://developers.google.com/oauthplayground` and `EMAIL_FROM_NAME` defaults to `CircleUp`. The API loads the root `.env` for `pnpm dev` and `pnpm --filter api start` and checks required credentials at startup. Both web and mobile use the same API, so only the sender account authorizes Gmail access.

### Authorize the sender

1. In Google Cloud, enable Gmail API, configure the OAuth consent screen, and create a **Web application** OAuth client. Add the exact Playground URL above to its authorized redirect URIs. For an external app in Testing, add the sender account as a test user.
2. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground), open Settings, enable **Use your own OAuth credentials**, and enter your client ID and secret. Authorize `https://www.googleapis.com/auth/gmail.send` as the sender mailbox, then exchange the authorization code for a refresh token. Save the refresh token to the server's `GOOGLE_REFRESH_TOKEN`.
3. External apps in Testing receive Gmail-scope refresh tokens that expire after seven days. For ongoing use, change the publishing status to **In production**, meet any applicable Google verification requirements, and authorize the mailbox again to issue a fresh token. If Google returns `invalid_grant`, reauthorize the same mailbox with your client, replace the refresh token, and restart the API. [Google OAuth refresh token rules](https://developers.google.com/identity/protocols/oauth2#expiration)

For production, set `NODE_ENV=production`, serve the API over HTTPS, and supply Gmail credentials, `JWT_SECRET`, and a private `OTP_SECRET` of at least 32 characters through your server's secret configuration. Use the same `OTP_SECRET` across API instances. Allow outbound HTTPS on port 443 to `oauth2.googleapis.com` and `gmail.googleapis.com`. If the API is behind a reverse proxy, configure `TRUST_PROXY` with only the proxy's IPs or CIDRs and have that proxy set the client IP forwarding headers.

Registration and sign-in return a verification-only bearer token for an unverified email. The browser and mobile app keep that token and the code entry in memory. Send, resend, verify, and change-email requests use that bearer token. A successful code check creates the standard access and refresh tokens. Existing email accounts retain their data and complete verification the next time they sign in.

Codes expire after five minutes by default. Resending requires a one-minute wait, and a code accepts at most five attempts. The API also applies hourly IP and email limits. A failed send leaves a previous valid code usable and the user can retry within the rate limits. Redis stores temporary challenges when `REDIS_URL` is set. Otherwise the database stores them and periodically removes expired records. The API applies the additive database migration during startup.

### Limits and testing

`EMAIL_DAILY_SEND_LIMIT` defaults to 200 attempts per sender per UTC day across API instances. `EMAIL_RECIPIENT_DAILY_LIMIT` defaults to 10 attempts per recipient per sender per UTC day. These application limits count attempted sends conservatively and operate alongside OTP rate limits. Google's mailbox sending limits are separate from its Gmail API request quotas. Mail sent from other apps using the same mailbox also counts toward Google's limits. A Gmail response accepting a message means it was submitted to Gmail. Monitor `circleup_email_requests_total` by `outcome` at `/metrics` for acceptance, rate limiting, authentication errors, and other failures. [Gmail API error handling](https://developers.google.com/workspace/gmail/api/guides/handle-errors)

`pnpm test` uses mocked delivery. `node apps/api/test/browser.mjs` exercises the web flow with mocked delivery after the production web and admin builds. `node apps/api/test/services.mjs` exercises shared PostgreSQL and Redis across API instances when Docker is running.

To intentionally send a real development test message, configure `.env` and run `pnpm --filter api email:test recipient@example.com`, using a mailbox you control. If using the embedded database, stop the local API before running this command so it can open the same database and apply the same daily budget.

The default API runs embedded Postgres (PGlite) in `apps/api/.data/db`. Use one API process in this mode. Stop it before running the account CLI, then restart it. To promote an existing account, run `pnpm --filter api admin promote person@example.com`. Sign in at http://localhost:3001. Use `assign CONTACT REGION ORG` followed by `promote-region CONTACT` or `promote-org CONTACT` for a restricted administrator. Public registration never grants an admin role. New accounts inherit the server's REGISTRATION_REGION and REGISTRATION_ORG values.

## Postgres and Redis

Set POSTGRES_PASSWORD in the terminal and run `docker compose -f infra/docker-compose.yml up -d postgres redis`. Configure DATABASE_URL for that database, REDIS_URL (locally redis://127.0.0.1:6379), and a random JWT_SECRET shared across API nodes. Restart the API with those variables. The schema initializes at startup. Every rule mutation commits an audit/outbox row. Workers publish invalidations to Redis and WebSocket subscribers refresh on change and reconnect. Mutating group operations always use the database policy. Embedded mode broadcasts through the single local API process.

## Invitations and contact ownership

A link is single-use, expires after seven days and can be accepted or declined. Owners can enter a recipient's email and share the generated link through their device. Addressed invitations require a matching verified email account. The application stores the claimed date of birth and checks age on registration, creation and joining.

## Mobile

Set EXPO_PUBLIC_API_URL to the API address reachable by the device and HOST to 0.0.0.0 on the development API for LAN access. Use HTTPS on shared networks. With a configured Android SDK or a Mac with Xcode, create a dev client using `pnpm --filter mobile exec expo run:android` or `expo run:ios` from the mobile workspace. Run `pnpm mobile` for subsequent Metro sessions. Open `circleup://join/TOKEN` in the installed app. An HTTPS invite also displays an **Open in CircleUp mobile** link in the owner's invite dialog. Mobile persists refresh credentials in platform secure storage.

## Week 1 acceptance

The running API serves its endpoint contract at `/openapi.json`. The WebSocket endpoint `/events` sends `{"type":"rule_updated","version":"<revision>"}`. Clients fetch their authorized group or admin view when they receive the event and when the socket reconnects. To exercise real Postgres and Redis across two API nodes, run `node apps/api/test/services.mjs` with Docker running. The check creates and removes its own Compose project.

| Flow | Decision and evidence |
| --- | --- |
| Authentication | Birthday checked in UTC. Registration defaults to ages 13–120. Access token lasts 15 minutes, refresh token rotates and expires after 30 days. Suspension revokes refresh sessions and blocks authenticated requests. |
| Group lifecycle | Creation starts with one owner. A group stays forming below the configured minimum (default two). Default maximum is 50. Lowering a maximum preserves existing members and blocks new admissions. Only the owner invites, removes members and transfers ownership. Transfer before leaving. |
| Concurrent acceptance | Two prospective members race for the last seat. Group row locking admits one and returns a conflict for the other. A repeated successful acceptance returns the original status. |
| Rule changes | Global defaults, region overrides, then organization overrides. An org or region administrator manages their assigned scope. See the typed defaults in packages/shared/rules.js. |
| Moderation | A member reports a group. An authorized administrator resolves the report, locks or deletes a group, or suspends an account. |
| Verification | Run `pnpm lint`, `pnpm typecheck` (shared JS contracts), `pnpm test` (real API handlers and embedded database), and `pnpm build` (Next production builds). After building, stop local servers and run `node apps/api/test/browser.mjs` with Edge installed. Set BROWSER_CHANNEL=chrome for Chrome. The browser test uses temporary accounts and an in-memory database on port 4000. Run `pnpm --filter mobile exec expo export --platform android --platform ios --output-dir .expo/export` to check Metro bundles. |

