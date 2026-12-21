# Login

`POST /api/v1/auth/login` accepts email and password. Core normalizes the email, verifies the salted scrypt password hash and requires an `ACTIVE` account. Invalid credentials and unavailable accounts return the same 401 response. Login creates a session with a random refresh token whose SHA-256 digest is stored in Core. Access tokens are HS256 JWTs with the documented `sub`, `iss`, `aud`, `iat`, `exp`, `jti` and `roles` claims. Access tokens expire after 15 minutes. Sessions expire after 30 days.

Configure `JWT_SECRET` using a randomly generated secret of at least 32 bytes, for example from `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep it in the service environment. Configure `JWT_ISSUER` and `JWT_AUDIENCE` consistently. The login endpoint remains unavailable until a secret is configured. Production deployments require HTTPS and login throttling.

The web login page is `/login`. Its server route uses `GATEWAY_API_URL` and stores tokens in HTTP-only, same-site cookies. Set `AUTH_COOKIE_SECURE=true` in HTTPS deployments; the local example uses `false` for HTTP development. The mobile login screen saves the session in Expo SecureStore. Native mobile interaction requires a compatible Expo build. Session renewal is described in [Refresh-token rotation](refresh-token.md). Logout and protected-route validation remain subsequent features.

After `pnpm build`, run `node services/core/tests/login.integration.cjs` against the migrated local Core database. The test creates synthetic active and pending accounts, checks JWT claims and the stored refresh hash, rejects incorrect credentials and pending accounts, verifies rotation and replay protection, and removes its fixtures.
