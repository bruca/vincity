const DEFAULT_STORAGE_KEY = "vincity.solo-realm.save.v1";
const MAX_SAVE_BYTES = 256_000;

export class PersistenceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PersistenceError";
    this.code = code;
  }
}

function jsonSize(value) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

export function createPersistenceClient({
  fetchImpl,
  storage,
  createDefaultState,
  validateState,
  migrateState = null,
  probeRemote = true,
  endpoint = "./api/v1/player-state",
  storageKey = DEFAULT_STORAGE_KEY,
}) {
  if (typeof probeRemote !== "boolean") {
    throw new TypeError("The remote persistence probe setting is invalid.");
  }
  let mode = "probing";
  let recoveryStatus = "not-loaded";

  function recoverState(value) {
    if (validateState(value)) return { state: value, migrated: false };
    if (typeof migrateState !== "function") return null;
    let candidate;
    try {
      candidate = migrateState(value);
    } catch {
      return null;
    }
    return candidate && validateState(candidate)
      ? { state: candidate, migrated: true }
      : null;
  }

  function loadLocal() {
    let raw;
    try {
      raw = storage.getItem(storageKey);
    } catch {
      throw new PersistenceError(
        "local_storage_unavailable",
        "The browser could not read the solo save.",
      );
    }
    if (!raw) {
      recoveryStatus = "default";
      recoveryStatus = "reset";
      return createDefaultState();
    }
    let recovered;
    try {
      if (new TextEncoder().encode(raw).byteLength > MAX_SAVE_BYTES) {
        throw new Error("oversized");
      }
      const record = JSON.parse(raw);
      recovered =
        record.schemaVersion === 1 ? recoverState(record.state) : null;
      if (!recovered) {
        throw new Error("invalid");
      }
    } catch {
      try {
        storage.removeItem(storageKey);
      } catch {
        throw new PersistenceError(
          "local_storage_unavailable",
          "The browser could not reset an invalid solo save.",
        );
      }
      return createDefaultState();
    }
    if (recovered.migrated) {
      const migratedRecord = { schemaVersion: 1, state: recovered.state };
      if (jsonSize(migratedRecord) > MAX_SAVE_BYTES) {
        throw new PersistenceError(
          "save_too_large",
          "The migrated solo save exceeds its size limit.",
        );
      }
      try {
        storage.setItem(storageKey, JSON.stringify(migratedRecord));
      } catch {
        throw new PersistenceError(
          "local_storage_unavailable",
          "The browser could not upgrade the solo save; the previous record was retained.",
        );
      }
    }
    recoveryStatus = recovered.migrated ? "migrated" : "valid";
    return recovered.state;
  }

  function saveLocal(state) {
    if (!validateState(state)) {
      throw new PersistenceError(
        "invalid_state",
        "Refusing to save invalid solo state.",
      );
    }
    const record = { schemaVersion: 1, state };
    if (jsonSize(record) > MAX_SAVE_BYTES) {
      throw new PersistenceError(
        "save_too_large",
        "The solo save exceeds its size limit.",
      );
    }
    try {
      storage.setItem(storageKey, JSON.stringify(record));
    } catch {
      throw new PersistenceError(
        "local_storage_unavailable",
        "The browser could not persist the solo save.",
      );
    }
  }

  return Object.freeze({
    get mode() {
      return mode;
    },
    get recoveryStatus() {
      return recoveryStatus;
    },
    async load() {
      if (!probeRemote) {
        mode = "local";
        return loadLocal();
      }
      let response;
      try {
        response = await fetchImpl(endpoint, {
          headers: { Accept: "application/json" },
        });
      } catch {
        mode = "local";
        return loadLocal();
      }
      if (response.status === 404 || response.status === 405) {
        mode = "local";
        return loadLocal();
      }
      if (!response.ok) {
        throw new PersistenceError(
          "remote_load_failed",
          `The save service returned HTTP ${response.status}.`,
        );
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new PersistenceError(
          "invalid_remote_response",
          "The save service did not return valid JSON.",
        );
      }
      const recovered = recoverState(payload.state);
      if (!recovered) {
        throw new PersistenceError(
          "invalid_remote_state",
          "The save service returned invalid state.",
        );
      }
      mode = "remote";
      recoveryStatus = recovered.migrated ? "migrated" : "valid";
      return recovered.state;
    },
    async save(state) {
      if (!validateState(state)) {
        throw new PersistenceError(
          "invalid_state",
          "Refusing to save invalid solo state.",
        );
      }
      if (jsonSize({ schemaVersion: 1, state }) > MAX_SAVE_BYTES) {
        throw new PersistenceError(
          "save_too_large",
          "The solo save exceeds its size limit.",
        );
      }
      if (mode === "probing") {
        throw new PersistenceError(
          "not_loaded",
          "Load state before saving it.",
        );
      }
      if (mode === "local") {
        saveLocal(state);
        return;
      }
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ state }),
        });
      } catch {
        throw new PersistenceError(
          "remote_save_failed",
          "The save service could not be reached.",
        );
      }
      if (!response.ok) {
        throw new PersistenceError(
          "remote_save_failed",
          `The save service returned HTTP ${response.status}.`,
        );
      }
    },
  });
}
