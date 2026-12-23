# CircleUp group activity

The Next.js and Expo clients share the screens in this package. Each application supplies its own controls, transport, file picker and confirmation dialogs. Open Group activity after signing in. Preview creates a disposable group in memory. Photo uploads, calls, repayments and remote lookups require a live session.

## Development

Run these commands at the repository root before launching an individual client.

```sh
pnpm install --frozen-lockfile
pnpm --filter @circleup/generated build
pnpm --filter @circleup/circles build
node --test packages/circles/tests/activity.test.cjs
```

Run the gateway with the group activity routes. Set NEXT_PUBLIC_GRPC_URL or EXPO_PUBLIC_GRPC_URL to its gRPC-Web origin. For Android devices use an address reachable from the device. Rebuild Expo after adding the picker plugin.

Review with two accounts in an active group. Check equal, exact and percentage splits, confirm repayments as the recipient, then refresh balances. For photos, configure a private bucket with signed PUT and GET access, allow the web origin in bucket CORS and run the media worker dependencies. Verify admin cover selection and deletion. For events, check RSVP, cancellation and the call handoff. Open a poll on a second device by ID and check vote totals before closing. Poll results refresh every four seconds while open.

The current contracts have no list-polls or list-albums RPC. Polls opened on this screen, album names created here and RSVP button highlights are session-local. Album IDs are also discovered from photo listings. The expense view uses INR. A missing balance response displays as unavailable.
