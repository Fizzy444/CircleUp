import http from "k6/http";
import { check } from "k6";
import { Trend } from "k6/metrics";

const inviteAcceptMs = new Trend("invite_accept_ms");
const upload10MbMs = new Trend("upload_10mb_ms");

export const options = {
  vus: 20,
  iterations: 40,
  thresholds: {
    invite_accept_ms: ["p(95)<2000"],
    upload_10mb_ms: ["p(95)<5000"],
    http_req_failed: ["rate<0.01"],
  },
};

const BASE_URL = __ENV.API_URL || "http://127.0.0.1:4000";
const OWNER_TOKEN = __ENV.OWNER_JWT;
const GUEST_TOKEN = __ENV.GUEST_JWT;
const GROUP_ID = __ENV.TEST_GROUP_ID;
const SAMPLE_PNG = open("./sample-10mb.png", "b");

export default function () {
  const ownerHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${OWNER_TOKEN}`,
  };
  const inviteRes = http.post(
    `${BASE_URL}/groups/${GROUP_ID}/invites`,
    JSON.stringify({}),
    { headers: ownerHeaders },
  );
  if (inviteRes.status === 200) {
    const token = inviteRes.json("token");
    const t0 = Date.now();
    const acceptRes = http.post(
      `${BASE_URL}/invites/${token}/accept`,
      null,
      { headers: { Authorization: `Bearer ${GUEST_TOKEN}` } },
    );
    inviteAcceptMs.add(Date.now() - t0);
    check(acceptRes, { "invite accepted or already member": (r) => r.status === 200 });
  }

  const tUpload = Date.now();
  const presign = http.post(
    `${BASE_URL}/groups/${GROUP_ID}/photos/presign`,
    JSON.stringify({
      filename: "load-10mb.png",
      contentType: "image/png",
      sizeBytes: SAMPLE_PNG.byteLength,
    }),
    { headers: ownerHeaders },
  );
  if (presign.status === 200) {
    const url = presign.json("uploadUrl");
    const fullUrl = url.startsWith("/") ? BASE_URL + url : url;
    http.put(fullUrl, SAMPLE_PNG, {
      headers: {
        "Content-Type": "image/png",
        ...(url.startsWith("/") ? { Authorization: `Bearer ${OWNER_TOKEN}` } : {}),
      },
    });
    const confirm = http.post(
      `${BASE_URL}/groups/${GROUP_ID}/photos/confirm`,
      JSON.stringify({ reservationId: presign.json("reservationId") }),
      { headers: ownerHeaders },
    );
    upload10MbMs.add(Date.now() - tUpload);
    check(confirm, { "photo confirmed": (r) => r.status === 200 });
  }
}
