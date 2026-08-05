"use strict";

const { createServer } = require("node:net");

/**
 * Resolves the deterministic Vite commands used by the local play and HMR
 * modes. Keeping this pure lets operations tests enforce that the normal
 * player path serves an optimized build instead of the slow module graph.
 *
 * @param {{viteBin: string, webPort: string, hot: boolean}} options
 * @returns {{buildArguments: string[] | null, serveArguments: string[]}}
 */
function resolveDevelopmentClientMode({ viteBin, webPort, hot }) {
  if (typeof viteBin !== "string" || viteBin.length === 0) {
    throw new TypeError("The Vite executable path is required.");
  }
  if (
    typeof webPort !== "string" ||
    !/^\d{1,5}$/.test(webPort) ||
    Number(webPort) < 1 ||
    Number(webPort) > 65_535
  ) {
    throw new TypeError("The development web port is invalid.");
  }

  const commonArguments = [
    "--mode",
    "development-preview",
    "--host",
    "127.0.0.1",
    "--port",
    webPort,
  ];

  if (hot) {
    return Object.freeze({
      buildArguments: null,
      serveArguments: Object.freeze([viteBin, ...commonArguments]),
    });
  }

  return Object.freeze({
    buildArguments: Object.freeze([
      viteBin,
      "build",
      "--mode",
      "development-preview",
    ]),
    serveArguments: Object.freeze([
      viteBin,
      "preview",
      ...commonArguments,
      "--strictPort",
    ]),
  });
}

/**
 * Probes a loopback port before an expensive local world/client build. The
 * listener is closed immediately; the actual API or preview process owns the
 * port only after the build succeeds.
 *
 * @param {{port: string, label: string, createServerImpl?: typeof createServer}} options
 * @returns {Promise<void>}
 */
function ensureLoopbackPortAvailable({
  port,
  label,
  createServerImpl = createServer,
}) {
  if (
    typeof port !== "string" ||
    !/^\d{1,5}$/.test(port) ||
    Number(port) < 1 ||
    Number(port) > 65_535
  ) {
    return Promise.reject(new TypeError(`The ${label} port is invalid.`));
  }

  return new Promise((resolve, reject) => {
    const server = createServerImpl();
    server.unref();
    server.once("error", (error) => {
      const detail =
        error?.code === "EADDRINUSE"
          ? "is already in use"
          : `is unavailable (${error?.code || "unknown error"})`;
      reject(
        new Error(
          `${label} port ${port} ${detail}. Stop the existing Vincity process or configure a different port.`,
        ),
      );
    });
    server.listen(
      { host: "127.0.0.1", port: Number(port), exclusive: true },
      () => server.close((error) => (error ? reject(error) : resolve())),
    );
  });
}

module.exports = {
  ensureLoopbackPortAvailable,
  resolveDevelopmentClientMode,
};
