const IDENTIFIER_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export class EngineContractError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "EngineContractError";
    this.code = code;
  }
}

export function assertIdentifier(value, label) {
  if (typeof value !== "string" || !IDENTIFIER_PATTERN.test(value)) {
    throw new EngineContractError(
      "invalid_identifier",
      `${label} must be a lowercase kebab-case identifier.`,
    );
  }
  return value;
}

export function assertVersion(value, label) {
  if (typeof value !== "string" || !VERSION_PATTERN.test(value)) {
    throw new EngineContractError(
      "invalid_version",
      `${label} must be a semantic version.`,
    );
  }
  return value;
}

function assertJsonNode(value, label, seen) {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return;
  }
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (typeof value !== "object") {
    throw new EngineContractError(
      "non_serializable_value",
      `${label} must contain only JSON values.`,
    );
  }
  if (seen.has(value)) {
    throw new EngineContractError(
      "cyclic_value",
      `${label} may not contain cycles.`,
    );
  }
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      assertJsonNode(entry, `${label}[${index}]`, seen),
    );
  } else {
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      throw new EngineContractError(
        "non_plain_object",
        `${label} must contain only plain objects.`,
      );
    }
    for (const [key, entry] of Object.entries(value)) {
      assertJsonNode(entry, `${label}.${key}`, seen);
    }
  }
  seen.delete(value);
}

export function cloneJson(value, label = "value") {
  assertJsonNode(value, label, new Set());
  return JSON.parse(JSON.stringify(value));
}

export function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const entry of Object.values(value)) deepFreeze(entry);
  return value;
}

export function frozenJson(value, label = "value") {
  return deepFreeze(cloneJson(value, label));
}
