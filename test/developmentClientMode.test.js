const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const {
  ensureLoopbackPortAvailable,
  resolveDevelopmentClientMode,
} = require("../scripts/development-client-mode.js");

test("normal local play builds and serves the optimized development client", () => {
  assert.deepEqual(
    resolveDevelopmentClientMode({
      viteBin: "/repo/node_modules/vite/bin/vite.js",
      webPort: "3000",
      hot: false,
    }),
    {
      buildArguments: [
        "/repo/node_modules/vite/bin/vite.js",
        "build",
        "--mode",
        "development-preview",
      ],
      serveArguments: [
        "/repo/node_modules/vite/bin/vite.js",
        "preview",
        "--mode",
        "development-preview",
        "--host",
        "127.0.0.1",
        "--port",
        "3000",
        "--strictPort",
      ],
    },
  );
});

test("explicit hot mode retains the direct Vite module server", () => {
  assert.deepEqual(
    resolveDevelopmentClientMode({
      viteBin: "vite.js",
      webPort: "4173",
      hot: true,
    }),
    {
      buildArguments: null,
      serveArguments: [
        "vite.js",
        "--mode",
        "development-preview",
        "--host",
        "127.0.0.1",
        "--port",
        "4173",
      ],
    },
  );
});

test("development client mode rejects unsafe port values", () => {
  assert.throws(
    () =>
      resolveDevelopmentClientMode({
        viteBin: "vite.js",
        webPort: "3000 --host 0.0.0.0",
        hot: false,
      }),
    /port is invalid/,
  );
  assert.throws(
    () =>
      resolveDevelopmentClientMode({
        viteBin: "vite.js",
        webPort: "70000",
        hot: false,
      }),
    /port is invalid/,
  );
});

function fakeProbeServer(error = null) {
  const server = new EventEmitter();
  server.unref = () => server;
  server.listen = (_options, onListening) => {
    queueMicrotask(() => (error ? server.emit("error", error) : onListening()));
    return server;
  };
  server.close = (callback) => queueMicrotask(() => callback());
  return server;
}

test("development port preflight releases an available loopback port", async () => {
  await ensureLoopbackPortAvailable({
    port: "3000",
    label: "Browser",
    createServerImpl: () => fakeProbeServer(),
  });
});

test("development port preflight reports an existing Vincity process", async () => {
  const occupied = new Error("occupied");
  occupied.code = "EADDRINUSE";
  await assert.rejects(
    ensureLoopbackPortAvailable({
      port: "3001",
      label: "API",
      createServerImpl: () => fakeProbeServer(occupied),
    }),
    /API port 3001 is already in use.*Stop the existing Vincity process/,
  );
});
