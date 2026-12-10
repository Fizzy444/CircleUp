import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { database } from "../db.js";
import { createApp } from "../app.js";
import { mockEmailOtp, verifyIssued } from "./email-fixture.js";
const emailOtp = mockEmailOtp();
const project = "circleup-test-" + randomBytes(5).toString("hex"),
  password = randomBytes(20).toString("hex");
const env = {
  ...process.env,
  POSTGRES_PASSWORD: password,
  PG_PORT: "0",
  REDIS_PORT: "0",
};
const file = fileURLToPath(
  new URL("../../../infra/docker-compose.yml", import.meta.url),
);
const compose = (...args) =>
  execFileSync(
    "docker",
    ["compose", "--progress", "quiet", "-p", project, "-f", file, ...args],
    {
      env,
      encoding: "utf8",
      windowsHide: true,
    },
  );
const instances = [];
let socket;
try {
  compose("up", "-d", "--wait", "postgres", "redis");
  const port = (service, inner) =>
    compose("port", service, inner).trim().split(":").at(-1);
  const url =
    "postgres://circleup:" +
    password +
    "@127.0.0.1:" +
    port("postgres", "5432") +
    "/circleup";
  const redisUrl = "redis://127.0.0.1:" + port("redis", "6379");
  const db = await database({ url });
  for (let i = 0; i < 2; i++) {
    const app = await createApp({
      db: i ? await database({ url }) : db,
      secret: password,
      redisUrl,
      emailOtp,
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    instances.push(app);
  }
  const [writer, reader] = instances;
  const registered = await writer.inject({
    method: "POST",
    url: "/auth/register",
    payload: {
      name: "Admin",
      contact: "check@example.test",
      password,
      dob: "2000-01-01",
    },
  });
  assert.equal(registered.statusCode, 200);
  const headers = { authorization: "Bearer " + (await verifyIssued(reader, registered.json(), emailOtp)).accessToken };
  await db.query("UPDATE users SET admin=true");
  const rules = () =>
    reader.inject({ url: "/rules", headers }).then((r) => r.json());
  assert.equal((await rules())["group.max_size"], 50);
  socket = new WebSocket(
    "ws://127.0.0.1:" + reader.server.address().port + "/events",
  );
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  const event = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Invalidation timed out")),
      8000,
    );
    socket.onmessage = (e) => {
      clearTimeout(timer);
      resolve(JSON.parse(e.data));
    };
  });
  const edit = await writer.inject({
    method: "PUT",
    url: "/admin/rules",
    headers,
    payload: { key: "group.max_size", scope: "global", value: 2 },
  });
  assert.equal(edit.statusCode, 200);
  assert.equal((await event).type, "rule_updated");
  assert.equal((await rules())["group.max_size"], 2);
  const created = await writer.inject({
    method: "POST",
    url: "/groups",
    headers,
    payload: { name: "Last seat" },
  });
  assert.equal(created.statusCode, 200);
  const path = "/groups/" + created.json().id;
  const joiners = await Promise.all(
    instances.map(async (node, index) => {
      const name = "joiner" + index;
      const user = await node.inject({
        method: "POST",
        url: "/auth/register",
        payload: {
          name,
          contact: name + "@example.test",
          password,
          dob: "2000-01-01",
        },
      });
      const invite = await node.inject({
        method: "POST",
        url: path + "/invites",
        headers,
        payload: {},
      });
      assert.equal(user.statusCode, 200);
      assert.equal(invite.statusCode, 200);
      return {
        method: "POST",
        url: "/invites/" + invite.json().token + "/accept",
        headers: { authorization: "Bearer " + (await verifyIssued(node, user.json(), emailOtp)).accessToken },
      };
    }),
  );
  const results = await Promise.all(
    instances.map((node, i) => node.inject(joiners[i])),
  );
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
  const detail = await reader.inject({ url: path, headers });
  assert.equal(detail.json().members.length, 2);
  console.log("Postgres + Redis passed across two independent API nodes.");
} finally {
  socket?.close();
  for (const instance of instances.reverse()) await instance.close();
  compose("down", "-v");
}
