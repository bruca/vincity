// @ts-check

const DATABASE_NAME = "vincity-creator-contributions";
const CLEANUP_VERSION = 1;
const COMPLETION_KEY = "vincity.cleanup.retired-creator-contributions";

export const RETIRED_CREATOR_DATA_CLEANUP = Object.freeze({
  databaseName: DATABASE_NAME,
  completionKey: COMPLETION_KEY,
  version: CLEANUP_VERSION,
});

function result(ok, status) {
  return Object.freeze({ ok, status, version: CLEANUP_VERSION });
}

function readEnvironmentPort(environment, name) {
  try {
    return environment?.[name] ?? null;
  } catch {
    return null;
  }
}

function completedVersion(storage) {
  if (!storage || typeof storage.getItem !== "function") return 0;
  try {
    const value = Number.parseInt(storage.getItem(COMPLETION_KEY) || "", 10);
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function deleteLegacyDatabase(indexedDb) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let request;
    try {
      request = indexedDb.deleteDatabase(DATABASE_NAME);
    } catch {
      settle("error");
      return;
    }

    if (!request || typeof request !== "object") {
      settle("error");
      return;
    }

    request.onsuccess = () => settle("deleted");
    request.onerror = () => settle("error");
    request.onblocked = () => settle("blocked");
  });
}

/**
 * Best-effort privacy migration for drafts left by the retired photo workflow.
 *
 * Completion is recorded only after IndexedDB confirms deletion. A blocked or
 * failed request leaves no marker, so a later startup retries the cleanup.
 * This boundary never throws or delays the rest of browser startup.
 *
 * @param {{
 *   environment?: object,
 *   indexedDb?: IDBFactory | null,
 *   completionStorage?: Storage | null,
 * }} [options]
 * @returns {Promise<Readonly<{
 *   ok: boolean,
 *   status: "already-complete" | "deleted" | "deleted-unrecorded" | "unavailable" | "blocked" | "error",
 *   version: number,
 * }>>}
 */
export async function cleanupRetiredCreatorData(options = {}) {
  try {
    const environment = options.environment ?? globalThis;
    const completionStorage = Object.hasOwn(options, "completionStorage")
      ? options.completionStorage
      : readEnvironmentPort(environment, "localStorage");

    if (completedVersion(completionStorage) >= CLEANUP_VERSION) {
      return result(true, "already-complete");
    }

    const indexedDb = Object.hasOwn(options, "indexedDb")
      ? options.indexedDb
      : readEnvironmentPort(environment, "indexedDB");
    if (!indexedDb || typeof indexedDb.deleteDatabase !== "function") {
      return result(false, "unavailable");
    }

    const deletionStatus = await deleteLegacyDatabase(indexedDb);
    if (deletionStatus !== "deleted") {
      return result(false, deletionStatus);
    }

    if (!completionStorage || typeof completionStorage.setItem !== "function") {
      return result(true, "deleted-unrecorded");
    }
    try {
      completionStorage.setItem(COMPLETION_KEY, String(CLEANUP_VERSION));
    } catch {
      return result(true, "deleted-unrecorded");
    }
    return result(true, "deleted");
  } catch {
    return result(false, "error");
  }
}
