import http from "k6/http";
import { check, sleep } from "k6";
import { Trend } from "k6/metrics";

const callConnectMs = new Trend("call_connect_ms");

export const options = {
  scenarios: {
    active_calls_500_rooms: {
      executor: "constant-vus",
      vus: 500,
      duration: "3m",
    },
  },
  thresholds: {
    call_connect_ms: ["p(95)<5000"],
    http_req_failed: ["rate<0.01"],
  },
};

const BASE_URL = __ENV.API_URL || "http://127.0.0.1:4000";
const TOKEN = __ENV.TEST_JWT;
const GROUP_IDS = (__ENV.TEST_GROUP_IDS || __ENV.TEST_GROUP_ID || "").split(",").filter(Boolean);

export default function () {
  const gid = GROUP_IDS[__VU % GROUP_IDS.length];
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${TOKEN}`,
  };
  const startedAt = Date.now();
  const res = http.post(`${BASE_URL}/groups/${gid}/calls`, JSON.stringify({}), { headers });
  callConnectMs.add(Date.now() - startedAt);
  check(res, {
    "call started or joined": (r) => r.status === 200,
    "livekit token returned": (r) => Boolean(r.json("token")),
  });
  const callId = res.json("call.id");
  sleep(2);
  if (callId) {
    http.post(`${BASE_URL}/groups/${gid}/calls/${callId}/leave`, null, { headers });
  }
}
