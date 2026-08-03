// @ts-check

import { readFileSync } from "node:fs";
import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../../engine/contracts.mjs";

const SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
const TYPES = new Set([
  "array",
  "boolean",
  "integer",
  "null",
  "number",
  "object",
  "string",
]);
const KEYWORDS = new Set([
  "$defs",
  "$id",
  "$ref",
  "$schema",
  "additionalProperties",
  "const",
  "description",
  "enum",
  "format",
  "items",
  "maxItems",
  "maxLength",
  "maximum",
  "minItems",
  "minLength",
  "minimum",
  "oneOf",
  "pattern",
  "properties",
  "required",
  "title",
  "type",
  "uniqueItems",
]);
const UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function schemaError(message) {
  throw new EngineContractError("invalid_json_schema", message);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function assertSchemaNode(schema, path = "$") {
  if (typeof schema === "boolean") return;
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    schemaError(`${path} must be an object or boolean schema.`);
  }
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key)) schemaError(`${path} uses unsupported ${key}.`);
  }
  const declaredTypes = Array.isArray(schema.type)
    ? schema.type
    : schema.type === undefined
      ? []
      : [schema.type];
  if (
    declaredTypes.some((type) => !TYPES.has(type)) ||
    new Set(declaredTypes).size !== declaredTypes.length ||
    (Array.isArray(schema.type) && declaredTypes.length === 0)
  ) {
    schemaError(`${path}.type contains an unsupported JSON type.`);
  }
  if (
    schema.enum !== undefined &&
    (!Array.isArray(schema.enum) ||
      schema.enum.length === 0 ||
      new Set(schema.enum.map(stableJson)).size !== schema.enum.length)
  ) {
    schemaError(`${path}.enum must contain unique JSON values.`);
  }
  for (const keyword of ["minItems", "maxItems", "minLength", "maxLength"]) {
    if (
      schema[keyword] !== undefined &&
      (!Number.isSafeInteger(schema[keyword]) || schema[keyword] < 0)
    ) {
      schemaError(`${path}.${keyword} must be a non-negative safe integer.`);
    }
  }
  for (const keyword of ["minimum", "maximum"]) {
    if (
      schema[keyword] !== undefined &&
      (typeof schema[keyword] !== "number" || !Number.isFinite(schema[keyword]))
    ) {
      schemaError(`${path}.${keyword} must be a finite number.`);
    }
  }
  if (
    (schema.minItems !== undefined &&
      schema.maxItems !== undefined &&
      schema.minItems > schema.maxItems) ||
    (schema.minLength !== undefined &&
      schema.maxLength !== undefined &&
      schema.minLength > schema.maxLength) ||
    (schema.minimum !== undefined &&
      schema.maximum !== undefined &&
      schema.minimum > schema.maximum)
  ) {
    schemaError(`${path} has an inverted minimum/maximum constraint.`);
  }
  if (
    schema.uniqueItems !== undefined &&
    typeof schema.uniqueItems !== "boolean"
  ) {
    schemaError(`${path}.uniqueItems must be boolean.`);
  }
  if (
    schema.pattern !== undefined &&
    (typeof schema.pattern !== "string" ||
      !safeRegularExpression(schema.pattern))
  ) {
    schemaError(`${path}.pattern must be a valid regular expression.`);
  }
  if (
    schema.format !== undefined &&
    !new Set(["date-time"]).has(schema.format)
  ) {
    schemaError(`${path}.format is unsupported.`);
  }
  if (
    schema.required !== undefined &&
    (!Array.isArray(schema.required) ||
      new Set(schema.required).size !== schema.required.length ||
      schema.required.some((key) => typeof key !== "string"))
  ) {
    schemaError(`${path}.required must contain unique property names.`);
  }
  if (schema.properties !== undefined) {
    if (!isPlainObject(schema.properties)) {
      schemaError(`${path}.properties must be an object.`);
    }
    for (const [key, child] of Object.entries(schema.properties)) {
      assertSchemaNode(child, `${path}.properties.${key}`);
    }
    if (
      (schema.required || []).some(
        (key) => !Object.hasOwn(schema.properties, key),
      )
    ) {
      schemaError(`${path}.required must reference declared properties.`);
    }
  }
  if (schema.$defs !== undefined) {
    if (!isPlainObject(schema.$defs)) schemaError(`${path}.$defs is invalid.`);
    for (const [key, child] of Object.entries(schema.$defs)) {
      assertSchemaNode(child, `${path}.$defs.${key}`);
    }
  }
  if (schema.items !== undefined) {
    assertSchemaNode(schema.items, `${path}.items`);
  }
  if (schema.additionalProperties !== undefined) {
    assertSchemaNode(
      schema.additionalProperties,
      `${path}.additionalProperties`,
    );
  }
  if (schema.oneOf !== undefined) {
    if (!Array.isArray(schema.oneOf) || schema.oneOf.length < 1) {
      schemaError(`${path}.oneOf must contain at least one schema.`);
    }
    schema.oneOf.forEach((child, index) =>
      assertSchemaNode(child, `${path}.oneOf[${index}]`),
    );
  }
  if (
    schema.$ref !== undefined &&
    (typeof schema.$ref !== "string" || !schema.$ref.startsWith("#/"))
  ) {
    schemaError(`${path} supports local JSON Pointer references only.`);
  }
}

function assertResolvableReferences(schema, root = schema, path = "$") {
  if (typeof schema === "boolean") return;
  if (schema.$ref !== undefined) resolveReference(root, schema.$ref);
  for (const [key, child] of Object.entries(schema.$defs || {})) {
    assertResolvableReferences(child, root, `${path}.$defs.${key}`);
  }
  for (const [key, child] of Object.entries(schema.properties || {})) {
    assertResolvableReferences(child, root, `${path}.properties.${key}`);
  }
  if (schema.items !== undefined) {
    assertResolvableReferences(schema.items, root, `${path}.items`);
  }
  if (isPlainObject(schema.additionalProperties)) {
    assertResolvableReferences(
      schema.additionalProperties,
      root,
      `${path}.additionalProperties`,
    );
  }
  (schema.oneOf || []).forEach((child, index) =>
    assertResolvableReferences(child, root, `${path}.oneOf[${index}]`),
  );
}

function safeRegularExpression(pattern) {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function resolveReference(root, reference) {
  let current = root;
  for (const encoded of reference.slice(2).split("/")) {
    const key = encoded.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!isPlainObject(current) || !Object.hasOwn(current, key)) {
      schemaError(`Unresolved JSON Schema reference ${reference}.`);
    }
    current = current[key];
  }
  return current;
}

function matchesType(value, type) {
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return isPlainObject(value);
  if (type === "integer") return Number.isSafeInteger(value);
  if (type === "number")
    return typeof value === "number" && Number.isFinite(value);
  return typeof value === type;
}

function validateNode(value, schema, root, path, errors) {
  if (schema === true) return;
  if (schema === false) {
    errors.push(`${path} is forbidden.`);
    return;
  }
  if (schema.$ref !== undefined) {
    validateNode(
      value,
      resolveReference(root, schema.$ref),
      root,
      path,
      errors,
    );
  }
  if (schema.oneOf !== undefined) {
    const matches = schema.oneOf.filter((candidate) => {
      const candidateErrors = [];
      validateNode(value, candidate, root, path, candidateErrors);
      return candidateErrors.length === 0;
    });
    if (matches.length !== 1)
      errors.push(`${path} must match exactly one schema.`);
  }
  if (
    schema.const !== undefined &&
    stableJson(value) !== stableJson(schema.const)
  ) {
    errors.push(`${path} must equal its declared constant.`);
  }
  if (
    schema.enum !== undefined &&
    !schema.enum.some((entry) => stableJson(value) === stableJson(entry))
  ) {
    errors.push(`${path} is not an allowed value.`);
  }
  const declaredTypes = Array.isArray(schema.type)
    ? schema.type
    : schema.type === undefined
      ? []
      : [schema.type];
  if (
    declaredTypes.length > 0 &&
    !declaredTypes.some((type) => matchesType(value, type))
  ) {
    errors.push(`${path} has the wrong JSON type.`);
    return;
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      errors.push(`${path} is too short.`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength)
      errors.push(`${path} is too long.`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value))
      errors.push(`${path} does not match its required pattern.`);
    if (
      schema.format === "date-time" &&
      (!UTC_TIMESTAMP_PATTERN.test(value) ||
        !Number.isFinite(Date.parse(value)))
    ) {
      errors.push(`${path} is not a UTC RFC 3339 timestamp.`);
    }
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    if (schema.minimum !== undefined && value < schema.minimum)
      errors.push(`${path} is below its minimum.`);
    if (schema.maximum !== undefined && value > schema.maximum)
      errors.push(`${path} exceeds its maximum.`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems)
      errors.push(`${path} has too few items.`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      errors.push(`${path} has too many items.`);
    if (
      schema.uniqueItems === true &&
      new Set(value.map(stableJson)).size !== value.length
    ) {
      errors.push(`${path} must contain unique items.`);
    }
    if (schema.items !== undefined) {
      value.forEach((entry, index) =>
        validateNode(entry, schema.items, root, `${path}[${index}]`, errors),
      );
    }
  }
  if (isPlainObject(value)) {
    for (const required of schema.required || []) {
      if (!Object.hasOwn(value, required))
        errors.push(`${path}.${required} is required.`);
    }
    const properties = schema.properties || {};
    for (const [key, entry] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        validateNode(entry, properties[key], root, `${path}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key} is not allowed.`);
      } else if (isPlainObject(schema.additionalProperties)) {
        validateNode(
          entry,
          schema.additionalProperties,
          root,
          `${path}.${key}`,
          errors,
        );
      }
    }
  }
}

/** Define a checked draft-2020-12 schema and reject unsupported keywords. */
export function defineJsonSchema(input) {
  let cloned;
  try {
    cloned = cloneJson(input, "JSON Schema");
  } catch (error) {
    schemaError(
      `JSON Schema is not a finite acyclic JSON value: ${error.message}`,
    );
  }
  if (
    !isPlainObject(cloned) ||
    cloned.$schema !== SCHEMA_DIALECT ||
    typeof cloned.$id !== "string"
  ) {
    schemaError(
      "JSON Schemas must declare the supported draft and a stable $id.",
    );
  }
  assertSchemaNode(cloned);
  assertResolvableReferences(cloned);
  return deepFreeze(cloned);
}

/** Load a checked draft-2020-12 schema and reject unsupported keywords. */
export function loadJsonSchema(schemaUrl) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(schemaUrl, "utf8"));
  } catch (error) {
    throw new EngineContractError(
      "invalid_json_schema",
      `Could not read JSON Schema ${schemaUrl}: ${error.message}`,
    );
  }
  return defineJsonSchema(parsed);
}

/** Validate one JSON value against the repository's bounded schema subset. */
export function validateJsonSchema(schema, value) {
  const errors = [];
  validateNode(value, schema, schema, "$", errors);
  return deepFreeze({
    valid: errors.length === 0,
    errors: errors.slice(0, 32),
  });
}

/** Throw a stable contract error when a value does not match its wire schema. */
export function assertJsonSchema(
  schema,
  value,
  { code = "json_schema_validation_failed", label = "JSON document" } = {},
) {
  const result = validateJsonSchema(schema, value);
  if (!result.valid) {
    throw new EngineContractError(
      code,
      `${label} failed JSON Schema validation: ${result.errors[0]}`,
    );
  }
  return value;
}

export const JSON_SCHEMA_VALIDATION = deepFreeze({
  dialect: SCHEMA_DIALECT,
  maximumReportedErrors: 32,
});
