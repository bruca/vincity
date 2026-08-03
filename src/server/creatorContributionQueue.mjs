// @ts-check

import { setImmediate } from "node:timers";

/**
 * Small in-process queue adapter for the development core API. Hosted durable
 * delivery can replace this port without changing contribution/domain code.
 */
export function createMemoryCreatorContributionQueue({
  schedule = (run) => setImmediate(run),
} = {}) {
  const tasks = [];
  let scheduled = false;
  let running = false;
  let drainPromise = null;
  let resolveDrain = null;

  function settleDrainIfIdle() {
    if (tasks.length === 0 && !running && resolveDrain) {
      resolveDrain();
      drainPromise = null;
      resolveDrain = null;
    }
  }

  async function pump() {
    scheduled = false;
    if (running) return;
    running = true;
    while (tasks.length > 0) {
      const task = tasks.shift();
      try {
        await task();
      } catch {
        // The contribution service records a bounded failure before allowing an
        // adapter error to escape. The queue must not create an unhandled
        // rejection or expose source media through logging.
      }
    }
    running = false;
    settleDrainIfIdle();
  }

  function requestPump() {
    if (scheduled || running) return;
    scheduled = true;
    schedule(() => {
      void pump();
    });
  }

  return Object.freeze({
    enqueue(task) {
      if (typeof task !== "function") {
        throw new TypeError(
          "Queued creator contribution task must be a function.",
        );
      }
      tasks.push(task);
      requestPump();
    },

    drain() {
      if (tasks.length === 0 && !running && !scheduled)
        return Promise.resolve();
      if (!drainPromise) {
        drainPromise = new Promise((resolve) => {
          resolveDrain = resolve;
        });
      }
      if (scheduled) {
        // A test can inject a scheduler that deliberately holds execution. In
        // that case drain remains pending until that scheduler invokes pump.
        return drainPromise;
      }
      requestPump();
      return drainPromise;
    },
  });
}
