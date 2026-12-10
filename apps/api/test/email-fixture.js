import assert from "node:assert/strict";

export function mockEmailOtp() {
  const codes = new Map();
  return {
    codes,
    deliver: async ({ email, code }) => {
      codes.set(email, code);
    },
  };
}

export async function verifyIssued(app, pending, fixture) {
  const response = await app.inject({
    method: "POST",
    url: "/auth/verify-otp",
    headers: { authorization: `Bearer ${pending.verificationToken}` },
    payload: { email: pending.email, otp: fixture.codes.get(pending.email) },
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}
