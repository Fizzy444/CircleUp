# Refresh-token rotation

After login, clients call `POST /api/v1/auth/refresh` with the current `refreshToken`. Core returns a new access token, new refresh token, access lifetime `expiresIn`, and `refreshExpiresIn` for the time remaining in the original session. The new refresh token immediately replaces the old token. An active account can renew its session until the existing 30-day expiry.

Core locks the user and session during rotation. The transaction records the consumed token's SHA-256 digest, replaces the current digest, and returns a newly signed access token. Submitting a consumed token, including a concurrent second request using the same token, revokes that session. Invalid, expired, revoked and inactive-account sessions return 401. Other sessions belonging to the same user are unaffected. Previously issued access JWTs expire naturally until protected-route authorization incorporates session revocation.

The web route `POST /api/refresh` reads the refresh token from its HTTP-only cookie and replaces both cookies on success. It clears the cookies on 401. The login page renews an existing session when revisited, and browser locks serialize renewal across supporting browser tabs. The mobile login screen restores its SecureStore session when opened or resumed and rotates an expired access token. Clients must avoid automatic retries of a consumed token if a network failure leaves the rotation result uncertain. Sign in again if the session cannot be recovered.

Apply the new Core migration with `pnpm --filter @circleup/core db:migrate` and regenerate the Core Prisma client using `pnpm --filter @circleup/core db:generate`. The migration adds the consumed token table and keeps existing sessions intact. Digests are retained with their session and removed by its existing cascade policy.

After building the workspace, run `node services/core/tests/login.integration.cjs`. It covers login, rotation, replay revocation, concurrent use, independent sessions, expiry and HTTP-only cookie replacement using synthetic local accounts. The original login integration remains backward compatible.
