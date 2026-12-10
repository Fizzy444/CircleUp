import ws from "k6/ws";
import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Rate } from "k6/metrics";

const locationAckLatency = new Trend("location_update_ack_ms");
const wsFailureRate = new Rate("ws_connection_failures");

export const options = {
  scenarios: {
    ws_location_fanout: {
      executor: "ramping-vus",
      startVUs: 100,
      stages: [
        { duration: "1m", target: 1000 },
        { duration: "2m", target: 5000 },
        { duration: "3m", target: 5000 },
        { duration: "1m", target: 0 },
      ],
    },
  },
  thresholds: {
    location_update_ack_ms: ["p(95)<3000"],
    ws_connection_failures: ["rate<0.01"],
  },
};

const BASE_URL = __ENV.API_URL || "http://127.0.0.1:4000";
const WS_URL = BASE_URL.replace(/^http/, "ws") + "/events";
const TOKEN = __ENV.TEST_JWT;
const GROUP_ID = __ENV.TEST_GROUP_ID;

export default function () {
  const startRes = http.post(
    `${BASE_URL}/groups/${GROUP_ID}/location`,
    JSON.stringify({ kind: "live", lat: 37.7749, lng: -122.4194, durationSec: 900 }),
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TOKEN}`,
      },
    },
  );
  check(startRes, { "location share started": (r) => r.status === 200 });
  const shareId = startRes.json("id");

  const res = ws.connect(`${WS_URL}?token=${encodeURIComponent(TOKEN)}`, {}, (socket) => {
    let sentAt = 0;
    socket.on("open", () => {
      socket.setInterval(() => {
        sentAt = Date.now();
        socket.send(
          JSON.stringify({
            type: "location:update",
            gid: GROUP_ID,
            shareId,
            kind: "live",
            lat: 37.7749 + (Math.random() - 0.5) * 0.002,
            lng: -122.4194 + (Math.random() - 0.5) * 0.002,
          }),
        );
      }, 5000);
    });
    socket.on("message", (raw) => {
      const msg = JSON.parse(raw);
      if (msg.type === "location:update:ack" && sentAt > 0) {
        locationAckLatency.add(Date.now() - sentAt);
      }
    });
    socket.setTimeout(() => socket.close(), 30000);
  });

  wsFailureRate.add(res && res.status !== 101);
  sleep(1);
}
