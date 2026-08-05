"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

async function controlModule() {
  return import("../src/client/controlSettings.mjs");
}

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}

test("default controls are complete, immutable, and JSON round-trippable", async () => {
  const {
    CONTROL_ACTIONS,
    CONTROL_MODIFIER_ACTIONS,
    CONTROL_MODES,
    CONTROL_SETTINGS_SCHEMA_VERSION,
    DEFAULT_CONTROL_SETTINGS,
    validateControlSettings,
  } = await controlModule();

  assert.equal(CONTROL_SETTINGS_SCHEMA_VERSION, 1);
  assert.deepEqual(CONTROL_MODES, ["overview", "street"]);
  assert.deepEqual(CONTROL_MODIFIER_ACTIONS, ["sprint"]);
  assert.deepEqual(CONTROL_ACTIONS, [
    "forward",
    "reverse-brake",
    "turn-left",
    "turn-right",
    "enter-exit-vehicle",
    "reset",
    "switch-overview",
    "switch-street",
  ]);
  assert.deepEqual(DEFAULT_CONTROL_SETTINGS, {
    schemaVersion: 1,
    bindings: {
      forward: ["KeyW", "ArrowUp"],
      "reverse-brake": ["KeyS", "ArrowDown"],
      "turn-left": ["KeyA", "ArrowLeft"],
      "turn-right": ["KeyD", "ArrowRight"],
      "enter-exit-vehicle": ["KeyE"],
      reset: ["KeyR"],
      "switch-overview": ["Digit1"],
      "switch-street": ["Digit2"],
    },
  });
  assert.equal(Object.isFrozen(DEFAULT_CONTROL_SETTINGS), true);
  assert.equal(Object.isFrozen(DEFAULT_CONTROL_SETTINGS.bindings), true);
  assert.equal(
    Object.isFrozen(DEFAULT_CONTROL_SETTINGS.bindings.forward),
    true,
  );
  assert.throws(
    () => DEFAULT_CONTROL_SETTINGS.bindings.forward.push("KeyI"),
    TypeError,
  );

  const serialized = JSON.stringify(DEFAULT_CONTROL_SETTINGS);
  const validated = validateControlSettings(JSON.parse(serialized));
  assert.equal(validated.ok, true);
  assert.deepEqual(validated.settings, DEFAULT_CONTROL_SETTINGS);
  assert.notEqual(validated.settings, DEFAULT_CONTROL_SETTINGS);
  assert.equal(Object.isFrozen(validated.settings.bindings), true);
});

test("physical keyboard codes normalize without locale-sensitive key values", async () => {
  const { normalizeKeyboardCode } = await controlModule();
  const accepted = new Map([
    [" keyw ", "KeyW"],
    ["ARROWUP", "ArrowUp"],
    ["digit2", "Digit2"],
    ["numpad8", "Numpad8"],
    ["numpadadd", "NumpadAdd"],
    ["intlbackslash", "IntlBackslash"],
    ["space", "Space"],
  ]);
  for (const [input, expected] of accepted) {
    assert.deepEqual(normalizeKeyboardCode(input), {
      ok: true,
      code: expected,
      error: null,
    });
  }

  for (const code of ["Tab", "ControlLeft", "MetaRight", "F5", "BrowserBack"]) {
    const result = normalizeKeyboardCode(code);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "unsafe_binding");
    assert.equal(result.error.binding, code);
  }
  for (const value of ["w", "", "KeyAA", null, 1, "x".repeat(65)]) {
    const result = normalizeKeyboardCode(value);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "invalid_binding_code");
  }
});

test("settings validation canonicalizes a detached immutable copy", async () => {
  const { DEFAULT_CONTROL_SETTINGS, validateControlSettings } =
    await controlModule();
  const input = jsonClone(DEFAULT_CONTROL_SETTINGS);
  input.bindings.forward = [" keyi ", "numpad8"];
  const result = validateControlSettings(input);

  assert.equal(result.ok, true);
  assert.deepEqual(result.settings.bindings.forward, ["KeyI", "Numpad8"]);
  input.bindings.forward[0] = "KeyZ";
  assert.deepEqual(result.settings.bindings.forward, ["KeyI", "Numpad8"]);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.settings.bindings.forward), true);
});

test("settings validation returns precise failures for malformed and conflicting input", async () => {
  const { DEFAULT_CONTROL_SETTINGS, validateControlSettings } =
    await controlModule();
  const settings = () => jsonClone(DEFAULT_CONTROL_SETTINGS);
  const cases = [];

  cases.push([null, "invalid_control_settings"]);
  cases.push([{ schemaVersion: 1 }, "invalid_control_settings"]);
  cases.push([
    { ...settings(), schemaVersion: 2 },
    "unsupported_control_settings_version",
  ]);
  const extraAction = settings();
  extraAction.bindings.fly = ["KeyF"];
  cases.push([extraAction, "invalid_control_actions"]);
  const missingAction = settings();
  delete missingAction.bindings.reset;
  cases.push([missingAction, "invalid_control_actions"]);
  const empty = settings();
  empty.bindings.forward = [];
  cases.push([empty, "invalid_binding_list"]);
  const oversized = settings();
  oversized.bindings.forward = ["KeyI", "KeyJ", "KeyK", "KeyL", "KeyM"];
  cases.push([oversized, "invalid_binding_list"]);
  const invalidCode = settings();
  invalidCode.bindings.forward = ["w"];
  cases.push([invalidCode, "invalid_binding_code"]);
  const unsafe = settings();
  unsafe.bindings.forward = ["Tab"];
  cases.push([unsafe, "unsafe_binding"]);
  const duplicate = settings();
  duplicate.bindings.forward = ["KeyI", "keyi"];
  cases.push([duplicate, "duplicate_binding"]);
  const conflict = settings();
  conflict.bindings["turn-left"] = ["KeyW"];
  cases.push([conflict, "conflicting_binding"]);
  const cyclic = settings();
  cyclic.self = cyclic;
  cases.push([cyclic, "invalid_control_settings"]);

  for (const [input, expectedCode] of cases) {
    const result = validateControlSettings(input);
    assert.equal(result.ok, false);
    assert.equal(result.settings, null);
    assert.equal(result.error.code, expectedCode);
    assert.equal(Object.isFrozen(result.error), true);
  }

  const conflictResult = validateControlSettings(conflict);
  assert.deepEqual(conflictResult.error, {
    code: "conflicting_binding",
    action: "turn-left",
    binding: "KeyW",
    conflictAction: "forward",
  });
});

test("remapping is immutable and rejects unknown, duplicate, unsafe, or conflicting bindings", async () => {
  const {
    DEFAULT_CONTROL_SETTINGS,
    mapPressedCodesToActions,
    remapControlBinding,
  } = await controlModule();
  const original = jsonClone(DEFAULT_CONTROL_SETTINGS);
  const request = { action: "forward", bindings: ["keyi", "Numpad8"] };
  const remapped = remapControlBinding(original, request);

  assert.equal(remapped.ok, true);
  assert.deepEqual(remapped.settings.bindings.forward, ["KeyI", "Numpad8"]);
  assert.deepEqual(original, DEFAULT_CONTROL_SETTINGS);
  assert.deepEqual(request, {
    action: "forward",
    bindings: ["keyi", "Numpad8"],
  });
  assert.equal(Object.isFrozen(remapped.settings.bindings.forward), true);
  assert.deepEqual(
    mapPressedCodesToActions(remapped.settings, ["KeyI"], "street").actions,
    ["forward"],
  );
  assert.deepEqual(
    mapPressedCodesToActions(remapped.settings, ["KeyI", "ShiftLeft"], "street")
      .actions,
    ["forward", "sprint"],
  );
  assert.deepEqual(
    mapPressedCodesToActions(remapped.settings, ["KeyW"], "street").actions,
    [],
  );

  const failures = [
    [{ action: "fly", bindings: ["KeyF"] }, "unknown_control_action"],
    [{ action: "forward", bindings: ["KeyI", "keyi"] }, "duplicate_binding"],
    [{ action: "forward", bindings: ["Tab"] }, "unsafe_binding"],
    [{ action: "forward", bindings: ["KeyE"] }, "conflicting_binding"],
    [{ action: "forward", bindings: [] }, "invalid_binding_list"],
    [
      {
        action: "forward",
        bindings: ["KeyI", "KeyJ", "KeyK", "KeyL", "KeyM"],
      },
      "invalid_binding_list",
    ],
    [{ action: "forward" }, "invalid_remap_request"],
    [null, "invalid_remap_request"],
    [BigInt(1), "invalid_remap_request"],
  ];
  for (const [invalidRequest, expectedCode] of failures) {
    const result = remapControlBinding(original, invalidRequest);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, expectedCode);
    assert.deepEqual(original, DEFAULT_CONTROL_SETTINGS);
  }
  assert.deepEqual(
    remapControlBinding(original, {
      action: "forward",
      bindings: ["KeyE"],
    }).error,
    {
      code: "conflicting_binding",
      action: "forward",
      binding: "KeyE",
      conflictAction: "enter-exit-vehicle",
    },
  );
});

test("recovery keeps current settings, migrates schema zero, and defaults explicitly", async () => {
  const { DEFAULT_CONTROL_SETTINGS, recoverControlSettings } =
    await controlModule();
  const valid = recoverControlSettings(jsonClone(DEFAULT_CONTROL_SETTINGS));
  assert.equal(valid.status, "valid");
  assert.equal(valid.issue, null);
  assert.deepEqual(valid.settings, DEFAULT_CONTROL_SETTINGS);

  const legacy = {
    schemaVersion: 0,
    bindings: {
      forward: "keyi",
      backward: ["keyk", "numpad2"],
      left: "keyj",
      right: "keyl",
      interact: "keyu",
      overview: "digit8",
      street: "digit9",
    },
  };
  const migrated = recoverControlSettings(legacy);
  assert.equal(migrated.status, "migrated");
  assert.equal(migrated.issue, null);
  assert.deepEqual(migrated.settings.bindings, {
    forward: ["KeyI"],
    "reverse-brake": ["KeyK", "Numpad2"],
    "turn-left": ["KeyJ"],
    "turn-right": ["KeyL"],
    "enter-exit-vehicle": ["KeyU"],
    reset: ["KeyR"],
    "switch-overview": ["Digit8"],
    "switch-street": ["Digit9"],
  });
  assert.equal(Object.isFrozen(migrated.settings.bindings), true);

  const malformedLegacy = {
    schemaVersion: 0,
    bindings: { backward: "KeyK", reverse: "KeyJ" },
  };
  const recoveredLegacy = recoverControlSettings(malformedLegacy);
  assert.equal(recoveredLegacy.status, "defaulted");
  assert.equal(recoveredLegacy.settings, DEFAULT_CONTROL_SETTINGS);
  assert.equal(recoveredLegacy.issue.code, "invalid_legacy_control_settings");
  const cyclicLegacy = { schemaVersion: 0, bindings: {} };
  cyclicLegacy.self = cyclicLegacy;
  assert.equal(
    recoverControlSettings(cyclicLegacy).issue.code,
    "invalid_legacy_control_settings",
  );
  assert.equal(
    recoverControlSettings({ schemaVersion: 0, bindings: [] }).issue.code,
    "invalid_legacy_control_settings",
  );

  const future = recoverControlSettings({
    ...jsonClone(DEFAULT_CONTROL_SETTINGS),
    schemaVersion: 2,
  });
  assert.equal(future.status, "defaulted");
  assert.equal(future.settings, DEFAULT_CONTROL_SETTINGS);
  assert.equal(future.issue.code, "unsupported_control_settings_version");

  const missing = recoverControlSettings(null);
  assert.equal(missing.status, "defaulted");
  assert.equal(missing.settings, DEFAULT_CONTROL_SETTINGS);
  assert.equal(missing.issue.code, "invalid_control_settings");
  assert.equal(Object.isFrozen(missing), true);
});

test("pressed physical codes map to stable mode-specific semantic actions", async () => {
  const { DEFAULT_CONTROL_SETTINGS, mapPressedCodesToActions } =
    await controlModule();
  const pressed = new Set([
    "keyw",
    "ArrowRight",
    "KeyE",
    "ShiftLeft",
    "UnknownCode",
  ]);
  assert.deepEqual(
    mapPressedCodesToActions(DEFAULT_CONTROL_SETTINGS, pressed, "overview"),
    {
      ok: true,
      actions: ["forward", "turn-right", "sprint"],
      error: null,
    },
  );
  const street = mapPressedCodesToActions(
    DEFAULT_CONTROL_SETTINGS,
    pressed,
    "street",
  );
  assert.deepEqual(street.actions, [
    "forward",
    "turn-right",
    "enter-exit-vehicle",
    "sprint",
  ]);
  assert.equal(Object.isFrozen(street), true);
  assert.equal(Object.isFrozen(street.actions), true);
  assert.deepEqual(
    mapPressedCodesToActions(
      DEFAULT_CONTROL_SETTINGS,
      ["KeyW", "ArrowUp"],
      "street",
    ).actions,
    ["forward"],
  );
  assert.deepEqual(
    mapPressedCodesToActions(
      DEFAULT_CONTROL_SETTINGS,
      ["KeyW", "KeyS"],
      "street",
    ).actions,
    ["forward", "reverse-brake"],
  );
  assert.deepEqual(
    mapPressedCodesToActions(
      DEFAULT_CONTROL_SETTINGS,
      ["shiftleft", "KeyW"],
      "street",
    ).actions,
    ["forward", "sprint"],
  );
  assert.deepEqual(
    mapPressedCodesToActions(
      DEFAULT_CONTROL_SETTINGS,
      ["ShiftRight"],
      "overview",
    ).actions,
    ["sprint"],
  );

  const invalidMode = mapPressedCodesToActions(
    DEFAULT_CONTROL_SETTINGS,
    [],
    "driving",
  );
  assert.equal(invalidMode.ok, false);
  assert.equal(invalidMode.error.code, "invalid_control_mode");
  assert.equal(
    mapPressedCodesToActions(DEFAULT_CONTROL_SETTINGS, [], null).error.code,
    "invalid_control_mode",
  );
  const invalidPressed = mapPressedCodesToActions(
    DEFAULT_CONTROL_SETTINGS,
    ["KeyW", 1],
    "street",
  );
  assert.equal(invalidPressed.ok, false);
  assert.equal(invalidPressed.error.code, "invalid_pressed_codes");
  assert.equal(
    mapPressedCodesToActions(DEFAULT_CONTROL_SETTINGS, {}, "street").error.code,
    "invalid_pressed_codes",
  );
  const tooMany = mapPressedCodesToActions(
    DEFAULT_CONTROL_SETTINGS,
    Array.from({ length: 65 }, () => "KeyW"),
    "street",
  );
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.code, "too_many_pressed_codes");
  const invalidSettings = mapPressedCodesToActions({}, [], "street");
  assert.equal(invalidSettings.ok, false);
  assert.equal(invalidSettings.error.code, "invalid_control_settings");
});

test("all public result records remain plain serializable JSON", async () => {
  const {
    DEFAULT_CONTROL_SETTINGS,
    mapPressedCodesToActions,
    normalizeKeyboardCode,
    recoverControlSettings,
    remapControlBinding,
    validateControlSettings,
  } = await controlModule();
  const results = [
    normalizeKeyboardCode("KeyW"),
    normalizeKeyboardCode("Tab"),
    validateControlSettings(DEFAULT_CONTROL_SETTINGS),
    remapControlBinding(DEFAULT_CONTROL_SETTINGS, {
      action: "reset",
      bindings: ["KeyZ"],
    }),
    recoverControlSettings(null),
    mapPressedCodesToActions(DEFAULT_CONTROL_SETTINGS, ["KeyW"], "street"),
  ];
  for (const result of results) {
    const serialized = JSON.stringify(result);
    assert.equal(typeof serialized, "string");
    assert.deepEqual(JSON.parse(serialized), result);
  }
});
