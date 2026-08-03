// @ts-check

import { cloneJson, deepFreeze } from "../engine/contracts.mjs";

/**
 * @typedef {{
 *   code: string,
 *   action: string | null,
 *   binding: string | null,
 *   conflictAction: string | null
 * }} ControlSettingsError
 */

/**
 * @typedef {{
 *   schemaVersion: number,
 *   bindings: Record<string, string[]>
 * }} ControlSettings
 */

export const CONTROL_SETTINGS_SCHEMA_VERSION = 1;
export const CONTROL_MODES = deepFreeze(["overview", "street"]);
// Persisted/remappable actions stay schema-version 1. Held modifiers are
// derived separately so existing custom bindings remain byte-compatible.
export const CONTROL_ACTIONS = deepFreeze([
  "forward",
  "reverse-brake",
  "turn-left",
  "turn-right",
  "enter-exit-vehicle",
  "reset",
  "switch-overview",
  "switch-street",
]);
export const CONTROL_MODIFIER_ACTIONS = deepFreeze(["sprint"]);

const MAX_BINDINGS_PER_ACTION = 4;
const MAX_PRESSED_CODES = 64;
const ACTION_SET = new Set(CONTROL_ACTIONS);
const MODE_SET = new Set(CONTROL_MODES);
const ACTION_MODES = deepFreeze({
  forward: ["overview", "street"],
  "reverse-brake": ["overview", "street"],
  "turn-left": ["overview", "street"],
  "turn-right": ["overview", "street"],
  "enter-exit-vehicle": ["street"],
  reset: ["street"],
  "switch-overview": ["overview", "street"],
  "switch-street": ["overview", "street"],
});

const SAFE_NAMED_CODES = [
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "Backquote",
  "Backslash",
  "BracketLeft",
  "BracketRight",
  "Comma",
  "Equal",
  "IntlBackslash",
  "IntlRo",
  "IntlYen",
  "Minus",
  "NumpadAdd",
  "NumpadComma",
  "NumpadDecimal",
  "NumpadDivide",
  "NumpadEqual",
  "NumpadMultiply",
  "NumpadSubtract",
  "Period",
  "Quote",
  "Semicolon",
  "Slash",
  "Space",
];

const UNSAFE_NAMED_CODES = [
  "AltLeft",
  "AltRight",
  "AudioVolumeDown",
  "AudioVolumeMute",
  "AudioVolumeUp",
  "Backspace",
  "BrowserBack",
  "BrowserFavorites",
  "BrowserForward",
  "BrowserHome",
  "BrowserRefresh",
  "BrowserSearch",
  "BrowserStop",
  "CapsLock",
  "ContextMenu",
  "ControlLeft",
  "ControlRight",
  "Delete",
  "Eject",
  "End",
  "Enter",
  "Escape",
  "Fn",
  "FnLock",
  "Help",
  "Home",
  "Insert",
  "Lang1",
  "Lang2",
  "Lang3",
  "Lang4",
  "Lang5",
  "MediaPlayPause",
  "MediaSelect",
  "MediaStop",
  "MediaTrackNext",
  "MediaTrackPrevious",
  "MetaLeft",
  "MetaRight",
  "NumpadEnter",
  "NumLock",
  "OSLeft",
  "OSRight",
  "PageDown",
  "PageUp",
  "Pause",
  "Power",
  "PrintScreen",
  "ScrollLock",
  "ShiftLeft",
  "ShiftRight",
  "Sleep",
  "Tab",
  "WakeUp",
];

const CANONICAL_NAMED_CODES = new Map(
  [...SAFE_NAMED_CODES, ...UNSAFE_NAMED_CODES].map((code) => [
    code.toLowerCase(),
    code,
  ]),
);
const UNSAFE_CODE_SET = new Set(UNSAFE_NAMED_CODES);
const SPRINT_MODIFIER_CODES = new Set(["ShiftLeft", "ShiftRight"]);
const LEGACY_ACTIONS = deepFreeze({
  backward: "reverse-brake",
  forward: "forward",
  interact: "enter-exit-vehicle",
  left: "turn-left",
  overview: "switch-overview",
  reset: "reset",
  reverse: "reverse-brake",
  right: "turn-right",
  street: "switch-street",
});

export const DEFAULT_CONTROL_SETTINGS = deepFreeze({
  schemaVersion: CONTROL_SETTINGS_SCHEMA_VERSION,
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

/** @param {unknown} value @param {readonly string[]} keys */
function exactKeys(value, keys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
  );
}

/**
 * @param {string} code
 * @param {{action?: unknown, binding?: unknown, conflictAction?: unknown}} [details]
 * @returns {ControlSettingsError}
 */
function errorDetails(code, details = {}) {
  return deepFreeze({
    code,
    action:
      typeof details.action === "string" ? details.action.slice(0, 64) : null,
    binding:
      typeof details.binding === "string" ? details.binding.slice(0, 64) : null,
    conflictAction:
      typeof details.conflictAction === "string"
        ? details.conflictAction.slice(0, 64)
        : null,
  });
}

/**
 * @param {string} code
 * @param {{action?: unknown, binding?: unknown, conflictAction?: unknown}} [details]
 */
function settingsFailure(code, details) {
  return deepFreeze({
    ok: false,
    settings: null,
    error: errorDetails(code, details),
  });
}

/** @param {ControlSettings} settings */
function settingsSuccess(settings) {
  return deepFreeze({ ok: true, settings, error: null });
}

/** @param {string} code @param {unknown} binding */
function normalizationFailure(code, binding) {
  return deepFreeze({
    ok: false,
    code: null,
    error: errorDetails(code, { binding }),
  });
}

/**
 * Canonicalizes a physical KeyboardEvent.code-style string without reading a
 * DOM event. Character keys such as "w" are intentionally rejected because
 * they describe locale-sensitive key values rather than physical codes.
 * @param {unknown} input
 */
export function normalizeKeyboardCode(input) {
  if (typeof input !== "string" || input.length > 64) {
    return normalizationFailure("invalid_binding_code", input);
  }
  const value = input.trim();
  let code = null;
  let match = /^key([a-z])$/i.exec(value);
  if (match) code = `Key${match[1].toUpperCase()}`;
  if (!code) {
    match = /^digit([0-9])$/i.exec(value);
    if (match) code = `Digit${match[1]}`;
  }
  if (!code) {
    match = /^numpad([0-9])$/i.exec(value);
    if (match) code = `Numpad${match[1]}`;
  }
  if (!code) {
    match = /^f([1-9]|1[0-9]|2[0-4])$/i.exec(value);
    if (match) code = `F${match[1]}`;
  }
  if (!code) code = CANONICAL_NAMED_CODES.get(value.toLowerCase()) ?? null;
  if (!code) return normalizationFailure("invalid_binding_code", input);
  if (UNSAFE_CODE_SET.has(code) || /^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) {
    return normalizationFailure("unsafe_binding", code);
  }
  return deepFreeze({ ok: true, code, error: null });
}

/**
 * Validates and canonicalizes a complete settings record. Expected failures
 * are returned as data so callers can safely recover before persistence.
 * @param {unknown} input
 */
export function validateControlSettings(input) {
  let settings;
  try {
    settings = cloneJson(input, "control settings");
  } catch {
    return settingsFailure("invalid_control_settings");
  }
  if (!exactKeys(settings, ["schemaVersion", "bindings"])) {
    return settingsFailure("invalid_control_settings");
  }
  if (settings.schemaVersion !== CONTROL_SETTINGS_SCHEMA_VERSION) {
    return settingsFailure("unsupported_control_settings_version");
  }
  if (!exactKeys(settings.bindings, CONTROL_ACTIONS)) {
    return settingsFailure("invalid_control_actions");
  }

  const ownerByCode = new Map();
  const canonicalBindings = {};
  for (const action of CONTROL_ACTIONS) {
    const bindings = settings.bindings[action];
    if (
      !Array.isArray(bindings) ||
      bindings.length === 0 ||
      bindings.length > MAX_BINDINGS_PER_ACTION
    ) {
      return settingsFailure("invalid_binding_list", { action });
    }
    const actionCodes = new Set();
    canonicalBindings[action] = [];
    for (const binding of bindings) {
      const normalized = normalizeKeyboardCode(binding);
      if (!normalized.ok) {
        return settingsFailure(normalized.error.code, {
          action,
          binding: normalized.error.binding,
        });
      }
      if (actionCodes.has(normalized.code)) {
        return settingsFailure("duplicate_binding", {
          action,
          binding: normalized.code,
        });
      }
      const conflictAction = ownerByCode.get(normalized.code);
      if (conflictAction) {
        return settingsFailure("conflicting_binding", {
          action,
          binding: normalized.code,
          conflictAction,
        });
      }
      actionCodes.add(normalized.code);
      ownerByCode.set(normalized.code, action);
      canonicalBindings[action].push(normalized.code);
    }
  }

  return settingsSuccess(
    deepFreeze({
      schemaVersion: CONTROL_SETTINGS_SCHEMA_VERSION,
      bindings: canonicalBindings,
    }),
  );
}

/**
 * Replaces every physical binding for one semantic action. The previous
 * settings and request are never mutated.
 * @param {unknown} settings
 * @param {unknown} request
 */
export function remapControlBinding(settings, request) {
  const current = validateControlSettings(settings);
  if (!current.ok) return current;

  let remap;
  try {
    remap = cloneJson(request, "control remap request");
  } catch {
    return settingsFailure("invalid_remap_request");
  }
  if (!exactKeys(remap, ["action", "bindings"])) {
    return settingsFailure("invalid_remap_request");
  }
  if (!ACTION_SET.has(remap.action)) {
    return settingsFailure("unknown_control_action", {
      action: typeof remap.action === "string" ? remap.action : null,
    });
  }

  if (
    !Array.isArray(remap.bindings) ||
    remap.bindings.length === 0 ||
    remap.bindings.length > MAX_BINDINGS_PER_ACTION
  ) {
    return settingsFailure("invalid_binding_list", { action: remap.action });
  }
  const requestedCodes = [];
  const requestedCodeSet = new Set();
  for (const binding of remap.bindings) {
    const normalized = normalizeKeyboardCode(binding);
    if (!normalized.ok) {
      return settingsFailure(normalized.error.code, {
        action: remap.action,
        binding: normalized.error.binding,
      });
    }
    if (requestedCodeSet.has(normalized.code)) {
      return settingsFailure("duplicate_binding", {
        action: remap.action,
        binding: normalized.code,
      });
    }
    requestedCodeSet.add(normalized.code);
    requestedCodes.push(normalized.code);
  }
  for (const action of CONTROL_ACTIONS) {
    if (action === remap.action) continue;
    const conflict = current.settings.bindings[action].find((binding) =>
      requestedCodeSet.has(binding),
    );
    if (conflict) {
      return settingsFailure("conflicting_binding", {
        action: remap.action,
        binding: conflict,
        conflictAction: action,
      });
    }
  }

  const nextBindings = Object.fromEntries(
    CONTROL_ACTIONS.map((action) => [
      action,
      [...current.settings.bindings[action]],
    ]),
  );
  nextBindings[remap.action] = requestedCodes;
  return validateControlSettings({
    schemaVersion: CONTROL_SETTINGS_SCHEMA_VERSION,
    bindings: nextBindings,
  });
}

/** @param {unknown} input */
function migrateLegacySettings(input) {
  let legacy;
  try {
    legacy = cloneJson(input, "legacy control settings");
  } catch {
    return settingsFailure("invalid_legacy_control_settings");
  }
  if (
    !exactKeys(legacy, ["schemaVersion", "bindings"]) ||
    legacy.schemaVersion !== 0 ||
    !legacy.bindings ||
    typeof legacy.bindings !== "object" ||
    Array.isArray(legacy.bindings) ||
    Object.keys(legacy.bindings).length === 0
  ) {
    return settingsFailure("invalid_legacy_control_settings");
  }

  const migrated = cloneJson(DEFAULT_CONTROL_SETTINGS);
  const migratedActions = new Set();
  for (const [legacyAction, legacyBindings] of Object.entries(
    legacy.bindings,
  )) {
    const action = LEGACY_ACTIONS[legacyAction] ?? null;
    if (!action || migratedActions.has(action)) {
      return settingsFailure("invalid_legacy_control_settings", {
        action: legacyAction,
      });
    }
    migratedActions.add(action);
    migrated.bindings[action] = Array.isArray(legacyBindings)
      ? legacyBindings
      : [legacyBindings];
  }
  return validateControlSettings(migrated);
}

/**
 * @param {"valid" | "migrated" | "defaulted"} status
 * @param {ControlSettings} settings
 * @param {ControlSettingsError | null} [issue]
 */
function recoveryResult(status, settings, issue = null) {
  return deepFreeze({ ok: true, status, settings, issue });
}

/**
 * Loads current settings, migrates the bounded schema-0 binding record, or
 * explicitly returns immutable defaults with the validation issue retained.
 * @param {unknown} input
 */
export function recoverControlSettings(input) {
  const current = validateControlSettings(input);
  if (current.ok) return recoveryResult("valid", current.settings);

  if (input?.schemaVersion === 0) {
    const migrated = migrateLegacySettings(input);
    if (migrated.ok) return recoveryResult("migrated", migrated.settings);
    return recoveryResult(
      "defaulted",
      DEFAULT_CONTROL_SETTINGS,
      migrated.error,
    );
  }
  return recoveryResult("defaulted", DEFAULT_CONTROL_SETTINGS, current.error);
}

/** @param {ControlSettingsError} error */
function actionsFailure(error) {
  return deepFreeze({ ok: false, actions: [], error });
}

/**
 * Maps a snapshot of pressed physical codes to ordered semantic actions for
 * one renderer-neutral view mode. Unbound system keys are ignored.
 * @param {unknown} settings
 * @param {unknown} pressedCodes
 * @param {unknown} mode
 */
export function mapPressedCodesToActions(settings, pressedCodes, mode) {
  const validated = validateControlSettings(settings);
  if (!validated.ok) return actionsFailure(validated.error);
  if (typeof mode !== "string" || !MODE_SET.has(mode)) {
    return actionsFailure(errorDetails("invalid_control_mode"));
  }
  if (!Array.isArray(pressedCodes) && !(pressedCodes instanceof Set)) {
    return actionsFailure(errorDetails("invalid_pressed_codes"));
  }
  const pressedCount = Array.isArray(pressedCodes)
    ? pressedCodes.length
    : pressedCodes.size;
  if (pressedCount > MAX_PRESSED_CODES) {
    return actionsFailure(errorDetails("too_many_pressed_codes"));
  }

  const canonicalPressed = new Set();
  let sprintPressed = false;
  for (const code of pressedCodes) {
    if (typeof code !== "string") {
      return actionsFailure(errorDetails("invalid_pressed_codes"));
    }
    const canonicalNamedCode = CANONICAL_NAMED_CODES.get(
      code.trim().toLowerCase(),
    );
    if (SPRINT_MODIFIER_CODES.has(canonicalNamedCode)) sprintPressed = true;
    const normalized = normalizeKeyboardCode(code);
    if (normalized.ok) canonicalPressed.add(normalized.code);
  }

  const actions = CONTROL_ACTIONS.filter(
    (action) =>
      ACTION_MODES[action].includes(mode) &&
      validated.settings.bindings[action].some((code) =>
        canonicalPressed.has(code),
      ),
  );
  if (mode === "street" && sprintPressed) actions.push("sprint");
  return deepFreeze({ ok: true, actions, error: null });
}
