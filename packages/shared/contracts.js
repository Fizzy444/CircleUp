const string = { type: "string" },
  bool = { type: "boolean" };
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const credentials = { contact: string, password: string };
const scopedRule = {
  scope: { type: "string", enum: ["global", "region", "org"] },
  target: string,
  key: string,
};
const refresh = object({ refreshToken: string });
const endpoints = [
  ["GET", "/health", "Check API health"],
  ["GET", "/ready", "Check database and Redis readiness"],
  ["GET", "/metrics", "Read Prometheus metrics"],
  [
    "POST",
    "/auth/register",
    "Register an account",
    object({
      ...credentials,
      name: string,
      dob: { type: "string", format: "date" },
    }),
  ],
  ["POST", "/auth/login", "Sign in", object(credentials)],
  ["POST", "/auth/send-otp", "Request an email verification code", object({ email: string, purpose: string }, ["email"])],
  ["POST", "/auth/resend-otp", "Replace an email verification code", object({ email: string, purpose: string }, ["email"])],
  ["POST", "/auth/verify-otp", "Verify an email and start a session", object({ email: string, otp: { type: "string", pattern: "^[0-9]{6}$" } })],
  ["POST", "/auth/change-email", "Change an unverified email address", object({ email: string, newEmail: string })],
  ["POST", "/auth/refresh", "Rotate a refresh token", refresh],
  ["POST", "/auth/logout", "Revoke a refresh token", refresh],
  ["GET", "/me", "Read the signed-in account"],
  ["GET", "/bootstrap", "Read initial signed-in workspace state"],
  [
    "PATCH",
    "/me",
    "Update profile details",
    object(
      {
        name: string,
        bio: string,
        statusText: string,
        avatarColor: string,
        clearAvatar: bool,
      },
      [],
    ),
  ],
  [
    "POST",
    "/me/password",
    "Change account password",
    object({ currentPassword: string, newPassword: string }),
  ],
  ["PUT", "/me/avatar", "Upload a profile icon"],
  ["DELETE", "/me/avatar", "Remove profile icon"],
  ["GET", "/users/:id/avatar", "Read a user's profile icon"],
  ["GET", "/rules", "Read effective account rules"],
  ["POST", "/me/verification", "Request a contact verification code"],
  [
    "POST",
    "/me/verification/confirm",
    "Verify a contact",
    object({ code: string }),
  ],
  [
    "POST",
    "/me/push-token",
    "Register a device push notification token",
    object({
      platform: { type: "string", enum: ["fcm", "apns", "expo", "web"] },
      token: string,
    }),
  ],
  ["GET", "/groups", "List memberships"],
  ["POST", "/groups", "Create a forming group", object({ name: string })],
  ["GET", "/groups/:id", "Read group members and effective policy"],
  [
    "POST",
    "/groups/:id/invites",
    "Issue a single-use invitation",
    object({ contact: string }, []),
  ],
  ["GET", "/invites/:token", "Preview a single-use invitation"],
  ["POST", "/invites/:token/:decision", "Accept or decline an invitation"],
  [
    "POST",
    "/groups/:id/transfer",
    "Transfer group ownership",
    object({ uid: string }),
  ],
  ["DELETE", "/groups/:id/members/:uid", "Remove a member or leave a group"],
  ["POST", "/groups/:id/reports", "Report a group", object({ reason: string })],
  ["GET", "/groups/:id/locations", "Read active group location shares"],
  [
    "POST",
    "/groups/:id/location",
    "Start or update location sharing",
    object(
      {
        shareId: string,
        kind: { type: "string", enum: ["live", "pin"] },
        lat: { type: "number" },
        lng: { type: "number" },
        durationSec: { type: "integer" },
      },
      ["kind", "lat", "lng"],
    ),
  ],
  [
    "POST",
    "/groups/:id/location/stop",
    "Stop active location sharing",
    object({ shareId: string }, []),
  ],
  ["GET", "/groups/:id/photos", "List group photos and storage quota"],
  [
    "POST",
    "/groups/:id/photos/presign",
    "Reserve quota and generate an upload URL",
    object({
      filename: string,
      contentType: string,
      sizeBytes: { type: "integer" },
    }),
  ],
  ["PUT", "/groups/:id/photos/upload/:id", "Upload staged photo bytes"],
  [
    "POST",
    "/groups/:id/photos/confirm",
    "Verify uploaded image and generate thumbnail",
    object({ reservationId: string }),
  ],
  ["GET", "/groups/:id/photos/:pid/thumb", "Read photo thumbnail"],
  ["GET", "/groups/:id/photos/:pid/download", "Download original photo"],
  ["DELETE", "/groups/:id/photos/:pid", "Delete a group photo"],
  ["GET", "/groups/:id/expenses", "List group expenses and simplified debts"],
  [
    "POST",
    "/groups/:id/expenses",
    "Record a group expense",
    object(
      {
        title: string,
        currency: string,
        totalCents: { anyOf: [{ type: "integer" }, string] },
        splitType: { type: "string", enum: ["equal", "exact", "percent"] },
        payerId: string,
        idempotencyKey: string,
        participants: {
          type: "array",
          items: object(
            {
              uid: string,
              amountCents: { anyOf: [{ type: "integer" }, string] },
              bps: { type: "integer" },
            },
            ["uid"],
          ),
        },
      },
      ["title", "currency", "totalCents", "splitType", "participants"],
    ),
  ],
  [
    "POST",
    "/groups/:id/settlements",
    "Record a debt settlement",
    object(
      {
        fromUserId: string,
        toUserId: string,
        currency: string,
        amountCents: { anyOf: [{ type: "integer" }, string] },
        idempotencyKey: string,
      },
      ["fromUserId", "toUserId", "currency", "amountCents"],
    ),
  ],
  ["GET", "/groups/:id/events", "List group events and RSVPs"],
  [
    "POST",
    "/groups/:id/events",
    "Create a group event",
    object(
      {
        title: string,
        startsAt: string,
        locationText: string,
        lat: { type: "number" },
        lng: { type: "number" },
        reminderMinutes: { type: "integer" },
      },
      ["title", "startsAt", "locationText"],
    ),
  ],
  [
    "PUT",
    "/groups/:id/events/:eid",
    "Update a group event",
    object(
      {
        title: string,
        startsAt: string,
        locationText: string,
        lat: { type: "number" },
        lng: { type: "number" },
        reminderMinutes: { type: "integer" },
      },
      ["title", "startsAt", "locationText"],
    ),
  ],
  ["DELETE", "/groups/:id/events/:eid", "Cancel a group event"],
  [
    "POST",
    "/groups/:id/events/:eid/rsvp",
    "Set event RSVP status",
    object({ status: { type: "string", enum: ["yes", "maybe", "no"] } }),
  ],
  ["GET", "/groups/:id/calls", "List group call sessions"],
  [
    "POST",
    "/groups/:id/calls",
    "Start a group or event call",
    object({ eventId: string }, []),
  ],
  ["GET", "/groups/:id/calls/:cid", "Read current call session status"],
  ["POST", "/groups/:id/calls/:cid/join", "Join an active group call"],
  ["POST", "/groups/:id/calls/:cid/decline", "Decline a ringing group call"],
  ["POST", "/groups/:id/calls/:cid/leave", "Leave an active group call"],
  ["POST", "/groups/:id/calls/:cid/end", "End an active group call"],
  ["GET", "/groups/:id/messages", "List group chat messages"],
  [
    "POST",
    "/groups/:id/messages",
    "Send a chat message to the group",
    object({ body: string, replyTo: string, photoIds: { type: "array", items: string, maxItems: 4 } }, ["body"]),
  ],
  ["PATCH", "/groups/:id/messages/:mid", "Edit your group chat message", object({ body: string })],
  ["DELETE", "/groups/:id/messages/:mid", "Delete a chat message"],
  ["PUT", "/groups/:id/messages/:mid/reaction", "Add or remove your group chat reaction", object({ emoji: string, selected: bool })],
  ["GET", "/friends", "List friends and pending friend requests"],
  [
    "POST",
    "/friends/requests",
    "Send a friend request by contact or user ID",
    object({ contact: string, uid: string }, []),
  ],
  ["POST", "/friends/requests/:id/accept", "Accept a friend request"],
  ["POST", "/friends/requests/:id/decline", "Decline a friend request"],
  ["DELETE", "/friends/requests/:id", "Cancel an outgoing friend request"],
  ["DELETE", "/friends/:uid", "Remove a friend"],
  ["GET", "/dms", "List direct message conversations"],
  ["POST", "/dms", "Open or create a direct message conversation", object({ uid: string })],
  ["GET", "/dms/:id", "Read a direct message conversation and its messages"],
  ["GET", "/dms/:id/messages", "List messages in a direct message conversation"],
  [
    "POST",
    "/dms/:id/messages",
    "Send a direct message",
    object({ body: string, replyTo: string }, ["body"]),
  ],
  ["PATCH", "/dms/:id/messages/:mid", "Edit your direct message", object({ body: string })],
  ["DELETE", "/dms/:id/messages/:mid", "Delete a direct message"],
  ["PUT", "/dms/:id/messages/:mid/reaction", "Add or remove your direct message reaction", object({ emoji: string, selected: bool })],
  ["GET", "/dms/calls/current", "Read your current direct call"],
  ["POST", "/dms/:id/call", "Start a direct call", object({ kind: { type: "string", enum: ["voice", "video"] } })],
  ["POST", "/dms/:id/call/:cid/answer", "Answer a direct call"],
  ["POST", "/dms/:id/call/:cid/end", "Decline, cancel, or end a direct call"],
  ["GET", "/admin/overview", "Read scoped administration records"],
  [
    "PUT",
    "/admin/rules",
    "Create or update a rule override",
    object({ ...scopedRule, value: { anyOf: [bool, { type: "integer" }] } }, [
      "scope",
      "key",
      "value",
    ]),
  ],
  [
    "DELETE",
    "/admin/rules",
    "Remove a rule override",
    object(scopedRule, ["scope", "key"]),
  ],
  ["POST", "/admin/users/:id/suspend", "Suspend an account"],
  [
    "POST",
    "/admin/groups/:id/lock",
    "Lock or unlock a group",
    object({ locked: bool }),
  ],
  ["DELETE", "/admin/groups/:id", "Delete a group"],
  ["POST", "/admin/reports/:id/resolve", "Resolve a report"],
];
export const requestBodies = new Map();
const paths = {};
for (const [method, route, summary, body] of endpoints) {
  if (body) requestBodies.set(method + " " + route, body);
  const path = String(route).replace(/:(\w+)/g, "{$1}");
  const operation = {
    summary,
    parameters: Array.from(path.matchAll(/\{(\w+)\}/g), (m) => ({
      in: "path",
      name: m[1],
      required: true,
      schema: string,
    })),
    responses: {
      200: { description: "Operation succeeded" },
      default: {
        description: "Request failed",
        content: {
          "application/json": { schema: object({ message: string }) },
        },
      },
    },
    security:
      (String(route).startsWith("/auth/") && !["/auth/send-otp", "/auth/resend-otp", "/auth/verify-otp", "/auth/change-email"].includes(String(route))) ||
      route === "/health" ||
      route === "/ready" ||
      route === "/metrics" ||
      route === "/invites/:token"
        ? []
        : [{ bearer: [] }],
  };
  if (body)
    operation["requestBody"] = {
      required: true,
      content: { "application/json": { schema: body } },
    };
  (paths[path] ??= {})[String(method).toLowerCase()] = operation;
}
export const openapi = {
  openapi: "3.1.0",
  info: { title: "CircleUp Week 1", version: "1.0.0" },
  paths,
  components: {
    securitySchemes: {
      bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
  },
};
