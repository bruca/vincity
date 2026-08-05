const test = require("node:test");
const assert = require("node:assert/strict");

function controlledPorts(initialMarker = null) {
  const values = new Map();
  const storageWrites = [];
  if (initialMarker !== null) {
    values.set("vincity.cleanup.retired-creator-contributions", initialMarker);
  }
  let deleteCalls = 0;
  let request = null;
  const completionStorage = {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      storageWrites.push([key, value]);
      values.set(key, value);
    },
  };
  const indexedDb = {
    deleteDatabase(name) {
      deleteCalls += 1;
      request = { name };
      return request;
    },
  };
  return {
    completionStorage,
    indexedDb,
    storageWrites,
    values,
    get deleteCalls() {
      return deleteCalls;
    },
    get request() {
      return request;
    },
  };
}

test("legacy Creator cleanup records its version only after deletion succeeds", async () => {
  const { cleanupRetiredCreatorData, RETIRED_CREATOR_DATA_CLEANUP: contract } =
    await import("../src/client/retiredCreatorDataCleanup.mjs");
  const ports = controlledPorts();

  const pending = cleanupRetiredCreatorData(ports);
  assert.equal(ports.deleteCalls, 1);
  assert.equal(ports.request.name, "vincity-creator-contributions");
  assert.deepEqual(ports.storageWrites, []);

  ports.request.onsuccess();

  assert.deepEqual(await pending, {
    ok: true,
    status: "deleted",
    version: 1,
  });
  assert.equal(
    ports.values.get(contract.completionKey),
    String(contract.version),
  );
});

test("legacy Creator cleanup is idempotent and reruns only for newer versions", async () => {
  const { cleanupRetiredCreatorData, RETIRED_CREATOR_DATA_CLEANUP: contract } =
    await import("../src/client/retiredCreatorDataCleanup.mjs");
  const current = controlledPorts(String(contract.version));
  const future = controlledPorts(String(contract.version + 1));

  assert.equal(
    (await cleanupRetiredCreatorData(current)).status,
    "already-complete",
  );
  assert.equal(
    (await cleanupRetiredCreatorData(future)).status,
    "already-complete",
  );
  assert.equal(current.deleteCalls, 0);
  assert.equal(future.deleteCalls, 0);

  const stale = controlledPorts(String(contract.version - 1));
  const pending = cleanupRetiredCreatorData(stale);
  assert.equal(stale.deleteCalls, 1);
  stale.request.onsuccess();
  assert.equal((await pending).status, "deleted");
});

test("blocked and failed deletion remain unmarked and retryable", async () => {
  const { cleanupRetiredCreatorData } =
    await import("../src/client/retiredCreatorDataCleanup.mjs");

  for (const [eventName, status] of [
    ["onblocked", "blocked"],
    ["onerror", "error"],
  ]) {
    const ports = controlledPorts();
    const pending = cleanupRetiredCreatorData(ports);
    ports.request[eventName]();
    assert.deepEqual(await pending, { ok: false, status, version: 1 });
    assert.deepEqual(ports.storageWrites, []);

    // A late success after a blocked event cannot retroactively mark cleanup.
    ports.request.onsuccess();
    await Promise.resolve();
    assert.deepEqual(ports.storageWrites, []);
  }
});

test("unavailable or throwing IndexedDB fails safely without a completion marker", async () => {
  const { cleanupRetiredCreatorData } =
    await import("../src/client/retiredCreatorDataCleanup.mjs");
  const missing = controlledPorts();
  const unavailable = await cleanupRetiredCreatorData({
    indexedDb: null,
    completionStorage: missing.completionStorage,
  });
  assert.deepEqual(unavailable, {
    ok: false,
    status: "unavailable",
    version: 1,
  });
  assert.deepEqual(missing.storageWrites, []);

  const throwing = controlledPorts();
  const failed = await cleanupRetiredCreatorData({
    indexedDb: {
      deleteDatabase() {
        throw new Error("storage denied");
      },
    },
    completionStorage: throwing.completionStorage,
  });
  assert.deepEqual(failed, { ok: false, status: "error", version: 1 });
  assert.deepEqual(throwing.storageWrites, []);
});

test("successful deletion is safe when completion storage is unavailable", async () => {
  const { cleanupRetiredCreatorData } =
    await import("../src/client/retiredCreatorDataCleanup.mjs");
  const ports = controlledPorts();
  const pending = cleanupRetiredCreatorData({
    indexedDb: ports.indexedDb,
    completionStorage: {
      getItem() {
        throw new Error("read denied");
      },
      setItem() {
        throw new Error("write denied");
      },
    },
  });
  ports.request.onsuccess();

  assert.deepEqual(await pending, {
    ok: true,
    status: "deleted-unrecorded",
    version: 1,
  });
});
