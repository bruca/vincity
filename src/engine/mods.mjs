import {
  EngineContractError,
  assertIdentifier,
  assertVersion,
  cloneJson,
  deepFreeze,
  frozenJson,
} from "./contracts.mjs";

export const ENGINE_API_VERSION = 1;

function defineManifest(input) {
  const manifest = cloneJson(input, "mod manifest");
  assertIdentifier(manifest.id, "mod id");
  assertVersion(manifest.version, "mod version");
  if (manifest.engineApi !== ENGINE_API_VERSION) {
    throw new EngineContractError(
      "unsupported_engine_api",
      `Mod ${manifest.id} requires unsupported engine API ${manifest.engineApi}.`,
    );
  }
  if (
    typeof manifest.description !== "string" ||
    !manifest.description.trim()
  ) {
    throw new EngineContractError(
      "invalid_description",
      `Mod ${manifest.id} requires a description.`,
    );
  }
  if (!Array.isArray(manifest.dependencies)) {
    throw new EngineContractError(
      "invalid_dependencies",
      `Mod ${manifest.id} dependencies must be an array.`,
    );
  }
  const dependencies = new Set();
  for (const dependency of manifest.dependencies) {
    assertIdentifier(dependency, `dependency of ${manifest.id}`);
    if (dependency === manifest.id || dependencies.has(dependency)) {
      throw new EngineContractError(
        "invalid_dependencies",
        `Mod ${manifest.id} contains a duplicate or self dependency.`,
      );
    }
    dependencies.add(dependency);
  }
  if (!Array.isArray(manifest.capabilities)) {
    throw new EngineContractError(
      "invalid_capabilities",
      `Mod ${manifest.id} capabilities must be an array.`,
    );
  }
  for (const capability of manifest.capabilities) {
    assertIdentifier(capability, `capability of ${manifest.id}`);
  }
  return deepFreeze(manifest);
}

export function defineMod({ manifest: inputManifest, systems = [] }) {
  const manifest = defineManifest(inputManifest);
  if (!Array.isArray(systems)) {
    throw new EngineContractError(
      "invalid_systems",
      `Mod ${manifest.id} systems must be an array.`,
    );
  }
  const ids = new Set();
  const normalizedSystems = systems.map((system) => {
    if (!system || typeof system !== "object") {
      throw new EngineContractError(
        "invalid_system",
        `Mod ${manifest.id} contains an invalid system.`,
      );
    }
    assertIdentifier(system.id, `system id in ${manifest.id}`);
    if (ids.has(system.id)) {
      throw new EngineContractError(
        "duplicate_system",
        `Mod ${manifest.id} registers system ${system.id} more than once.`,
      );
    }
    ids.add(system.id);
    if (typeof system.reduce !== "function") {
      throw new EngineContractError(
        "invalid_system",
        `System ${system.id} must provide a pure reduce function.`,
      );
    }
    const order = system.order ?? 0;
    if (!Number.isSafeInteger(order)) {
      throw new EngineContractError(
        "invalid_system_order",
        `System ${system.id} order must be an integer.`,
      );
    }
    return Object.freeze({ id: system.id, order, reduce: system.reduce });
  });
  return Object.freeze({ manifest, systems: Object.freeze(normalizedSystems) });
}

function orderMods(modsById) {
  const ordered = [];
  const visiting = new Set();
  const visited = new Set();

  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new EngineContractError(
        "dependency_cycle",
        `Mod dependency cycle includes ${id}.`,
      );
    }
    const mod = modsById.get(id);
    if (!mod) {
      throw new EngineContractError(
        "missing_dependency",
        `Required mod ${id} is not registered.`,
      );
    }
    visiting.add(id);
    for (const dependency of mod.manifest.dependencies) visit(dependency);
    visiting.delete(id);
    visited.add(id);
    ordered.push(mod);
  }

  [...modsById.keys()].sort().forEach(visit);
  return ordered;
}

export function createEngine({ mods }) {
  if (!Array.isArray(mods) || mods.length === 0) {
    throw new EngineContractError(
      "missing_mods",
      "The engine requires at least one mod.",
    );
  }
  const modsById = new Map();
  for (const mod of mods) {
    if (!mod?.manifest?.id || !Array.isArray(mod.systems)) {
      throw new EngineContractError(
        "invalid_mod",
        "Every registered mod must be created with defineMod.",
      );
    }
    if (modsById.has(mod.manifest.id)) {
      throw new EngineContractError(
        "duplicate_mod",
        `Mod ${mod.manifest.id} is registered more than once.`,
      );
    }
    modsById.set(mod.manifest.id, mod);
  }

  const orderedMods = orderMods(modsById);
  const systems = orderedMods.flatMap((mod) =>
    mod.systems
      .map((system) => ({ ...system, modId: mod.manifest.id }))
      .sort(
        (left, right) =>
          left.order - right.order || left.id.localeCompare(right.id),
      ),
  );

  return Object.freeze({
    manifests: Object.freeze(orderedMods.map((mod) => mod.manifest)),
    dispatch(state, command, context = {}) {
      let nextState = frozenJson(state, "game state");
      const safeCommand = frozenJson(command, "command");
      const safeContext = frozenJson(context, "command context");
      const events = [];

      for (const system of systems) {
        const result = system.reduce(nextState, safeCommand, safeContext);
        if (result === undefined) continue;
        if (!result || typeof result !== "object" || !("state" in result)) {
          throw new EngineContractError(
            "invalid_system_result",
            `System ${system.modId}/${system.id} returned an invalid result.`,
          );
        }
        nextState = frozenJson(result.state, `${system.id} state`);
        const systemEvents = result.events ?? [];
        if (!Array.isArray(systemEvents)) {
          throw new EngineContractError(
            "invalid_system_events",
            `System ${system.modId}/${system.id} events must be an array.`,
          );
        }
        for (const event of systemEvents) {
          events.push(
            frozenJson(
              { ...event, modId: system.modId, systemId: system.id },
              `${system.id} event`,
            ),
          );
        }
      }
      return deepFreeze({ state: nextState, events: Object.freeze(events) });
    },
  });
}
