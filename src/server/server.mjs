import { createApp } from "./app.mjs";

const port = Number(process.env.PORT || 3000);
if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer from 1 to 65535.");
}
const server = createApp().listen(port, "0.0.0.0", () => {
  console.log(`Vincity core API listening on port ${port}.`);
});

function stop(signal) {
  server.close((error) => {
    if (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
  console.log(`Received ${signal}; shutting down.`);
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
