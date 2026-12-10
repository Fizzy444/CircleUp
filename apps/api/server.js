import { createApp } from "./app.js";
const app = await createApp({ logger: false, emailLog: console });
await app.listen({
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || "0.0.0.0",
});
console.log("CircleUp API listening on", app.server.address());
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => app.close());
