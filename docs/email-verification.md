# Email verification

The feature starts with a pending Core account. Call `identity.v1.EmailVerificationService/RequestVerification` with its email address, or open `/verify-email` in the web app and request a link. The response is always an accepted gRPC response for a syntactically valid email, including an unknown or already active address. Core issues a random 256-bit token, persists its SHA-256 digest and 30-minute expiration, and sends the link via the Notifications gRPC service. Repeated requests within one minute are coalesced. A new token invalidates prior unused tokens.

The link opens a confirmation form. The link itself does not activate the account. Selecting Verify email sends `identity.v1.EmailVerificationService/VerifyEmail` with the token. Core atomically consumes the token and changes a pending account to `ACTIVE`. Expired, revoked, already-used and malformed tokens are rejected. The raw token is never persisted in the database or logged by these handlers.

Configure `NOTIFICATIONS_GRPC_ADDRESS` and `EMAIL_VERIFICATION_URL` in Core. Copy the Notifications environment template and set `SMTP_HOST`, `SMTP_FROM`, port, TLS and optional authentication credentials. Configure the web client's `NEXT_PUBLIC_GRPC_URL`. The SMTP service must be reachable, and the verification URL must be accessible to the email recipient. Use HTTPS outside local development. The service returns a generic response if delivery fails and invalidates that token so the user can request another link. Check the Notifications and Core logs for delivery failures without exposing tokens or addresses.

Start Core, Notifications and Gateway, apply Core's migrations, and start the web app. Email verification is accessible from any device using the web link. The sign-up branch is independently reviewed, so pending accounts can request verification explicitly until the two features are integrated. Production request throttling and authenticated service-to-service transport remain deployment requirements.

After `pnpm build`, run `node services/core/tests/email-verification.integration.cjs` against the local Core database. It starts temporary services and an isolated loopback SMTP receiver, checks delivery, token hashing, cooldown and activation, and removes its synthetic test account.

Once sign-up and email verification are both integrated into `develop`, run the same test with `--full-flow` to register a new account, request the verification email, confirm the account and sign in. This also checks that pending accounts cannot sign in before confirmation.
