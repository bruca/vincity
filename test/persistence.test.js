const test = require("node:test");
const assert = require("node:assert/strict");

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

async function assertRejectsWithCode(operation, code) {
  await assert.rejects(operation, (error) => {
    assert.equal(error?.code, code);
    return true;
  });
}

test("missing API selects a versioned local save", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const storage = memoryStorage();
  const client = createPersistenceClient({
    fetchImpl: async () => ({ ok: false, status: 404 }),
    storage,
    createDefaultState: () => ({ valid: true, count: 0 }),
    validateState: (state) => state?.valid === true,
  });
  const state = await client.load();
  await client.save({ valid: true, count: 1 });

  assert.deepEqual(state, { valid: true, count: 0 });
  assert.equal(client.mode, "local");
  assert.match(storage.values.values().next().value, /"count":1/);
});

test("an explicit local-only client never requests the known-missing API", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const storage = memoryStorage();
  let requestCount = 0;
  const client = createPersistenceClient({
    fetchImpl: async () => {
      requestCount += 1;
      throw new Error("A local-only client must not probe the API.");
    },
    storage,
    createDefaultState: () => ({ valid: true, count: 0 }),
    validateState: (state) => state?.valid === true,
    probeRemote: false,
  });

  assert.deepEqual(await client.load(), { valid: true, count: 0 });
  await client.save({ valid: true, count: 1 });

  assert.equal(requestCount, 0);
  assert.equal(client.mode, "local");
  assert.match(storage.values.values().next().value, /"count":1/);
  assert.throws(
    () =>
      createPersistenceClient({
        fetchImpl: async () => {},
        storage,
        createDefaultState: () => ({ valid: true }),
        validateState: (state) => state?.valid === true,
        probeRemote: "false",
      }),
    TypeError,
  );
});

test("network failure falls back but server failures remain visible", async () => {
  const { createPersistenceClient, PersistenceError } =
    await import("../src/client/persistence.mjs");
  const common = {
    storage: memoryStorage(),
    createDefaultState: () => ({ valid: true }),
    validateState: (state) => state?.valid === true,
  };
  const offline = createPersistenceClient({
    ...common,
    fetchImpl: async () => {
      throw new TypeError("offline");
    },
  });
  assert.deepEqual(await offline.load(), { valid: true });
  assert.equal(offline.mode, "local");

  const unavailable = createPersistenceClient({
    ...common,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  await assert.rejects(() => unavailable.load(), PersistenceError);
  assert.equal(unavailable.mode, "probing");

  const invalidJson = createPersistenceClient({
    ...common,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("invalid");
      },
    }),
  });
  await assert.rejects(
    () => invalidJson.load(),
    (error) => error.code === "invalid_remote_response",
  );
  assert.equal(invalidJson.mode, "probing");
});

test("remote state loads and saves without writing local storage", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const requests = [];
  const storage = memoryStorage();
  const client = createPersistenceClient({
    storage,
    createDefaultState: () => ({ valid: true, count: 0 }),
    validateState: (state) => state?.valid === true,
    fetchImpl: async (_url, options = {}) => {
      requests.push(options);
      return options.method === "PUT"
        ? { ok: true, status: 200 }
        : {
            ok: true,
            status: 200,
            json: async () => ({ state: { valid: true, count: 2 } }),
          };
    },
  });
  assert.deepEqual(await client.load(), { valid: true, count: 2 });
  await client.save({ valid: true, count: 3 });
  assert.equal(client.mode, "remote");
  assert.equal(requests[1].method, "PUT");
  assert.equal(storage.values.size, 0);
});

test("local loading validates, clears, and recovers stored records", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const createClient = (
    storage,
    createDefaultState = () => ({ valid: true }),
  ) =>
    createPersistenceClient({
      fetchImpl: async () => ({ ok: false, status: 405 }),
      storage,
      storageKey: "save",
      createDefaultState,
      validateState: (state) => state?.valid === true,
    });

  const storedState = { valid: true, count: 7 };
  const validStorage = memoryStorage({
    save: JSON.stringify({ schemaVersion: 1, state: storedState }),
  });
  assert.deepEqual(await createClient(validStorage).load(), storedState);

  const invalidRecords = [
    "{",
    "x".repeat(256_001),
    JSON.stringify({ schemaVersion: 2, state: storedState }),
    JSON.stringify({ schemaVersion: 1, state: { valid: false } }),
  ];
  for (const raw of invalidRecords) {
    const storage = memoryStorage({ save: raw });
    const fallback = { valid: true, recovered: true };
    assert.deepEqual(
      await createClient(storage, () => fallback).load(),
      fallback,
    );
    assert.equal(storage.values.has("save"), false);
  }
});

test("local and remote loads migrate validated state without deleting the prior save", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const legacy = { version: 1, value: "kept" };
  const migrated = { version: 2, value: "kept" };
  const storage = memoryStorage({
    save: JSON.stringify({ schemaVersion: 1, state: legacy }),
  });
  const client = createPersistenceClient({
    fetchImpl: async () => ({ ok: false, status: 404 }),
    storage,
    storageKey: "save",
    createDefaultState: () => ({ version: 2, value: "default" }),
    validateState: (state) => state?.version === 2,
    migrateState: (state) =>
      state?.version === 1 ? { ...state, version: 2 } : null,
  });
  assert.deepEqual(await client.load(), migrated);
  assert.deepEqual(JSON.parse(storage.getItem("save")).state, migrated);

  let removed = false;
  const retainedStorage = {
    getItem: () => JSON.stringify({ schemaVersion: 1, state: legacy }),
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      removed = true;
    },
  };
  const retained = createPersistenceClient({
    fetchImpl: async () => ({ ok: false, status: 404 }),
    storage: retainedStorage,
    createDefaultState: () => migrated,
    validateState: (state) => state?.version === 2,
    migrateState: () => migrated,
  });
  await assertRejectsWithCode(
    () => retained.load(),
    "local_storage_unavailable",
  );
  assert.equal(removed, false);

  const remote = createPersistenceClient({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ state: legacy }),
    }),
    storage: memoryStorage(),
    createDefaultState: () => migrated,
    validateState: (state) => state?.version === 2,
    migrateState: () => migrated,
  });
  assert.deepEqual(await remote.load(), migrated);
  assert.equal(remote.mode, "remote");
});

test("local loading reports storage read and reset failures", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const common = {
    fetchImpl: async () => ({ ok: false, status: 404 }),
    createDefaultState: () => ({ valid: true }),
    validateState: (state) => state?.valid === true,
  };

  const unreadable = createPersistenceClient({
    ...common,
    storage: {
      getItem: () => {
        throw new Error("blocked");
      },
    },
  });
  await assertRejectsWithCode(
    () => unreadable.load(),
    "local_storage_unavailable",
  );
  assert.equal(unreadable.mode, "local");

  const unresettable = createPersistenceClient({
    ...common,
    storage: {
      getItem: () => "{",
      removeItem: () => {
        throw new Error("blocked");
      },
    },
  });
  await assertRejectsWithCode(
    () => unresettable.load(),
    "local_storage_unavailable",
  );
});

test("save validates size and load order before selecting persistence", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const client = createPersistenceClient({
    fetchImpl: async () => {
      throw new Error("save should not fetch before load");
    },
    storage: memoryStorage(),
    createDefaultState: () => ({ valid: true }),
    validateState: (state) => state?.valid === true,
  });

  await assertRejectsWithCode(
    () => client.save({ valid: false }),
    "invalid_state",
  );
  await assertRejectsWithCode(
    () => client.save({ valid: true, payload: "x".repeat(256_000) }),
    "save_too_large",
  );
  await assertRejectsWithCode(() => client.save({ valid: true }), "not_loaded");
  assert.equal(client.mode, "probing");
});

test("local save reports write and defensive revalidation failures", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const localFetch = async () => ({ ok: false, status: 404 });

  const unwritable = createPersistenceClient({
    fetchImpl: localFetch,
    storage: {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota denied");
      },
    },
    createDefaultState: () => ({ valid: true }),
    validateState: (state) => state?.valid === true,
  });
  await unwritable.load();
  await assertRejectsWithCode(
    () => unwritable.save({ valid: true }),
    "local_storage_unavailable",
  );

  let validationCount = 0;
  const changedDuringValidation = createPersistenceClient({
    fetchImpl: localFetch,
    storage: memoryStorage(),
    createDefaultState: () => ({ valid: true }),
    validateState: () => {
      validationCount += 1;
      return validationCount === 1;
    },
  });
  await changedDuringValidation.load();
  await assertRejectsWithCode(
    () => changedDuringValidation.save({ valid: true }),
    "invalid_state",
  );

  let serializationCount = 0;
  const expandsDuringSerialization = {
    valid: true,
    toJSON() {
      serializationCount += 1;
      return serializationCount === 1
        ? { valid: true }
        : { valid: true, payload: "x".repeat(256_000) };
    },
  };
  const sizeDefended = createPersistenceClient({
    fetchImpl: localFetch,
    storage: memoryStorage(),
    createDefaultState: () => ({ valid: true }),
    validateState: (state) => state?.valid === true,
  });
  await sizeDefended.load();
  await assertRejectsWithCode(
    () => sizeDefended.save(expandsDuringSerialization),
    "save_too_large",
  );
});

test("remote loading and saving surface invalid state and transport failures", async () => {
  const { createPersistenceClient } =
    await import("../src/client/persistence.mjs");
  const common = {
    storage: memoryStorage(),
    createDefaultState: () => ({ valid: true }),
    validateState: (state) => state?.valid === true,
  };

  const invalidRemote = createPersistenceClient({
    ...common,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ state: { valid: false } }),
    }),
  });
  await assertRejectsWithCode(
    () => invalidRemote.load(),
    "invalid_remote_state",
  );
  assert.equal(invalidRemote.mode, "probing");

  const unreachableSave = createPersistenceClient({
    ...common,
    fetchImpl: async (_url, options = {}) => {
      if (options.method === "PUT") throw new TypeError("offline");
      return {
        ok: true,
        status: 200,
        json: async () => ({ state: { valid: true } }),
      };
    },
  });
  await unreachableSave.load();
  await assertRejectsWithCode(
    () => unreachableSave.save({ valid: true }),
    "remote_save_failed",
  );

  const rejectedSave = createPersistenceClient({
    ...common,
    fetchImpl: async (_url, options = {}) =>
      options.method === "PUT"
        ? { ok: false, status: 503 }
        : {
            ok: true,
            status: 200,
            json: async () => ({ state: { valid: true } }),
          },
  });
  await rejectedSave.load();
  await assertRejectsWithCode(
    () => rejectedSave.save({ valid: true }),
    "remote_save_failed",
  );
  assert.equal(rejectedSave.mode, "remote");
});
