import { one } from "./db.js";

const HISTOGRAM_BUCKETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];

export function createMetrics({ db, liveHub, emailOutcomes = () => [] }) {
  const requestCounts = new Map();
  const durationBuckets = new Map();
  let durationSum = 0;
  let durationCount = 0;
  const bucketCounts = new Array(HISTOGRAM_BUCKETS.length).fill(0);

  function observeRequest(method, route, statusCode, seconds) {
    const label = `${method}|${route}|${statusCode}`;
    requestCounts.set(label, (requestCounts.get(label) || 0) + 1);
    durationSum += seconds;
    durationCount += 1;
    for (let i = 0; i < HISTOGRAM_BUCKETS.length; i++) {
      if (seconds <= HISTOGRAM_BUCKETS[i]) {
        bucketCounts[i] += 1;
      }
    }
    const routeStats = durationBuckets.get(route) || { sum: 0, count: 0 };
    routeStats.sum += seconds;
    routeStats.count += 1;
    durationBuckets.set(route, routeStats);
  }

  async function render() {
    let activeCalls = 0;
    let activeShares = 0;
    let publishedPhotosBytes = 0;
    let dbUp = 1;
    try {
      const counts = await one(
        db,
        `SELECT
           (SELECT count(*)::int FROM call_sessions WHERE ended_at IS NULL AND expires_at > now()) AS calls,
           (SELECT count(*)::int FROM location_shares WHERE stopped_at IS NULL AND expires_at > now()) AS shares,
           (SELECT COALESCE(SUM(storage_used_bytes), 0)::text FROM groups) AS storage`,
      );
      activeCalls = counts.calls;
      activeShares = counts.shares;
      publishedPhotosBytes = Number(counts.storage || 0);
    } catch {
      dbUp = 0;
    }

    const lines = [
      "# HELP circleup_up API database health (1 = healthy, 0 = degraded)",
      "# TYPE circleup_up gauge",
      `circleup_up ${dbUp}`,
      "# HELP circleup_ws_connections Active WebSocket connections",
      "# TYPE circleup_ws_connections gauge",
      `circleup_ws_connections ${liveHub.socketCount()}`,
      "# HELP circleup_active_calls Active group and event calls",
      "# TYPE circleup_active_calls gauge",
      `circleup_active_calls ${activeCalls}`,
      "# HELP circleup_active_location_shares Active location shares",
      "# TYPE circleup_active_location_shares gauge",
      `circleup_active_location_shares ${activeShares}`,
      "# HELP circleup_storage_used_bytes Total verified media bytes stored",
      "# TYPE circleup_storage_used_bytes gauge",
      `circleup_storage_used_bytes ${publishedPhotosBytes}`,
      "# HELP circleup_http_requests_total Total HTTP requests handled",
      "# TYPE circleup_http_requests_total counter",
    ];
    for (const [key, count] of requestCounts.entries()) {
      const [method, route, status] = key.split("|");
      lines.push(
        `circleup_http_requests_total{method="${method}",route="${route}",status="${status}"} ${count}`,
      );
    }
    lines.push(
      "# HELP circleup_email_requests_total Email delivery requests by outcome",
      "# TYPE circleup_email_requests_total counter",
    );
    for (const [outcome, count] of emailOutcomes()) {
      lines.push(`circleup_email_requests_total{outcome="${outcome}"} ${count}`);
    }
    lines.push(
      "# HELP circleup_http_request_duration_seconds HTTP request latency histogram",
      "# TYPE circleup_http_request_duration_seconds histogram",
    );
    for (let i = 0; i < HISTOGRAM_BUCKETS.length; i++) {
      lines.push(
        `circleup_http_request_duration_seconds_bucket{le="${HISTOGRAM_BUCKETS[i]}"} ${bucketCounts[i]}`,
      );
    }
    lines.push(
      `circleup_http_request_duration_seconds_bucket{le="+Inf"} ${durationCount}`,
      `circleup_http_request_duration_seconds_sum ${durationSum.toFixed(6)}`,
      `circleup_http_request_duration_seconds_count ${durationCount}`,
    );
    return lines.join("\n") + "\n";
  }

  return { observeRequest, render };
}
