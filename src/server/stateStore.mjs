import { cloneJson } from "../engine/contracts.mjs";

export function createMemoryStateStore() {
  const records = new Map();
  return Object.freeze({
    get(sessionId) {
      const state = records.get(sessionId);
      return state === undefined ? undefined : cloneJson(state, "stored state");
    },
    set(sessionId, state) {
      records.set(sessionId, cloneJson(state, "stored state"));
    },
  });
}
