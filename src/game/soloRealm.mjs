import {
  EngineContractError,
  cloneJson,
  deepFreeze,
} from "../engine/contracts.mjs";
import { defineMod } from "../engine/mods.mjs";
import { NHA_TRANG_DOWNTOWN_RELEASE } from "../world/releases/nhaTrangDowntown.mjs";

export const SOLO_STATE_SCHEMA_VERSION = 4;
const RETIRED_WORLD_RELEASES = new Map([
  ["nha-trang-core-v1", new Set([1, 2])],
  ["nha-trang-core-v2", new Set([3])],
]);
const VEHICLE_TRANSPORTS = Object.freeze(["scooter", "car", "bus"]);
const TRANSPORTS = Object.freeze(["walking", ...VEHICLE_TRANSPORTS]);

export function createSoloState() {
  return deepFreeze({
    schemaVersion: SOLO_STATE_SCHEMA_VERSION,
    realm: "solo",
    worldReleaseId: NHA_TRANG_DOWNTOWN_RELEASE.id,
    view: {
      mode: "overview",
      center: { ...NHA_TRANG_DOWNTOWN_RELEASE.center },
      zoom: 15.4,
      bearing: 0,
      pitch: 0,
    },
    player: {
      position: { ...NHA_TRANG_DOWNTOWN_RELEASE.center },
      transport: "walking",
      checkpoint: null,
      vehicleFleetCheckpoint: null,
    },
    claimedParcelIds: [],
  });
}

function opaqueId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value
  );
}

function exactKeys(value, expectedKeys) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  return (
    keys.length === expected.length &&
    keys.every((key, index) => key === expected[index])
  );
}

function isCanonicalVehiclePosition(value) {
  return (
    exactKeys(value, ["crs", "eastingM", "northingM", "elevationM"]) &&
    value.crs === "EPSG:32649" &&
    Number.isFinite(value.eastingM) &&
    value.eastingM >= 100_000 &&
    value.eastingM <= 900_000 &&
    Number.isFinite(value.northingM) &&
    value.northingM >= 0 &&
    value.northingM <= 10_000_000 &&
    Number.isFinite(value.elevationM) &&
    value.elevationM >= -500 &&
    value.elevationM <= 9_000
  );
}

function isVehicleCheckpoint(value) {
  if (
    !exactKeys(value, [
      "vehicleId",
      "archetypeId",
      "spawnRef",
      "position",
      "headingRad",
      "speedMps",
      "steeringAngleRad",
      "velocityEastMps",
      "velocityNorthMps",
      "occupancy",
    ]) ||
    !opaqueId(value.vehicleId) ||
    !VEHICLE_TRANSPORTS.includes(value.archetypeId) ||
    !exactKeys(value.spawnRef, ["id", "version"]) ||
    !opaqueId(value.spawnRef.id) ||
    !Number.isSafeInteger(value.spawnRef.version) ||
    value.spawnRef.version < 1 ||
    !isCanonicalVehiclePosition(value.position) ||
    !Number.isFinite(value.headingRad) ||
    value.headingRad < 0 ||
    value.headingRad >= Math.PI * 2 ||
    !Number.isFinite(value.speedMps) ||
    value.speedMps < -5 ||
    value.speedMps > 30 ||
    !Number.isFinite(value.steeringAngleRad) ||
    Math.abs(value.steeringAngleRad) > Math.PI / 3 ||
    !Number.isFinite(value.velocityEastMps) ||
    Math.abs(value.velocityEastMps) > 30 ||
    !Number.isFinite(value.velocityNorthMps) ||
    Math.abs(value.velocityNorthMps) > 30 ||
    !exactKeys(value.occupancy, ["mode", "riderId"]) ||
    !["parked", "ridden"].includes(value.occupancy.mode)
  ) {
    return false;
  }
  return value.occupancy.mode === "parked"
    ? value.occupancy.riderId === null &&
        value.speedMps === 0 &&
        value.steeringAngleRad === 0 &&
        value.velocityEastMps === 0 &&
        value.velocityNorthMps === 0
    : opaqueId(value.occupancy.riderId);
}

function isVehicleFleetCheckpoint(value) {
  if (value === undefined || value === null) return true;
  if (
    !exactKeys(value, [
      "schemaVersion",
      "playerId",
      "activeVehicleId",
      "vehicles",
    ]) ||
    value.schemaVersion !== 1 ||
    !opaqueId(value.playerId) ||
    (value.activeVehicleId !== null && !opaqueId(value.activeVehicleId)) ||
    !Array.isArray(value.vehicles) ||
    value.vehicles.length < 3 ||
    value.vehicles.length > 64 ||
    !value.vehicles.every(isVehicleCheckpoint)
  ) {
    return false;
  }
  const ids = value.vehicles.map(({ vehicleId }) => vehicleId);
  if (new Set(ids).size !== ids.length) return false;
  const ridden = value.vehicles.filter(
    ({ occupancy }) => occupancy.riderId === value.playerId,
  );
  return (
    ridden.length <= 1 &&
    value.activeVehicleId === (ridden[0]?.vehicleId || null)
  );
}

function isPlayerCheckpoint(value) {
  if (value === undefined || value === null) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const expectedKeys = [
    "crs",
    "eastingM",
    "northingM",
    "elevationM",
    "headingRad",
    "spawnId",
    "spawnVersion",
  ];
  const keys = Object.keys(value).sort();
  if (
    keys.length !== expectedKeys.length ||
    !keys.every((key, index) => key === [...expectedKeys].sort()[index]) ||
    value.crs !== "EPSG:32649" ||
    typeof value.spawnId !== "string" ||
    value.spawnId.length === 0 ||
    value.spawnId.length > 128 ||
    !Number.isSafeInteger(value.spawnVersion) ||
    value.spawnVersion < 1
  ) {
    return false;
  }
  return (
    Number.isFinite(value.eastingM) &&
    value.eastingM >= 100_000 &&
    value.eastingM <= 900_000 &&
    Number.isFinite(value.northingM) &&
    value.northingM >= 0 &&
    value.northingM <= 10_000_000 &&
    Number.isFinite(value.elevationM) &&
    value.elevationM >= -500 &&
    value.elevationM <= 9_000 &&
    Number.isFinite(value.headingRad) &&
    value.headingRad >= 0 &&
    value.headingRad < Math.PI * 2
  );
}

function assertNumberInRange(value, min, max, label) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    throw new EngineContractError(
      "invalid_command",
      `${label} is out of range.`,
    );
  }
}

export function validateSoloState(input) {
  try {
    const state = cloneJson(input, "solo state");
    if (
      state.schemaVersion !== SOLO_STATE_SCHEMA_VERSION ||
      state.realm !== "solo" ||
      state.worldReleaseId !== NHA_TRANG_DOWNTOWN_RELEASE.id ||
      !["overview", "street"].includes(state.view?.mode) ||
      state.view.center?.crs !== "EPSG:4326" ||
      state.player?.position?.crs !== "EPSG:4326" ||
      !TRANSPORTS.includes(state.player?.transport) ||
      !isPlayerCheckpoint(state.player?.checkpoint) ||
      !isVehicleFleetCheckpoint(state.player?.vehicleFleetCheckpoint) ||
      !Array.isArray(state.claimedParcelIds)
    ) {
      return false;
    }
    const fleetCheckpoint = state.player.vehicleFleetCheckpoint;
    const activeVehicle = fleetCheckpoint?.vehicles.find(
      ({ vehicleId }) => vehicleId === fleetCheckpoint.activeVehicleId,
    );
    if (state.player.transport === "walking") {
      if (fleetCheckpoint && fleetCheckpoint.activeVehicleId !== null) {
        return false;
      }
    } else if (activeVehicle?.archetypeId !== state.player.transport) {
      return false;
    }
    assertNumberInRange(state.view.center.longitude, -180, 180, "longitude");
    assertNumberInRange(state.view.center.latitude, -90, 90, "latitude");
    assertNumberInRange(
      state.player.position.longitude,
      -180,
      180,
      "player longitude",
    );
    assertNumberInRange(
      state.player.position.latitude,
      -90,
      90,
      "player latitude",
    );
    assertNumberInRange(state.view.zoom, 0, 24, "zoom");
    assertNumberInRange(state.view.bearing, -360, 360, "bearing");
    assertNumberInRange(state.view.pitch, 0, 85, "pitch");
    return state.claimedParcelIds.every((id) => typeof id === "string");
  } catch {
    return false;
  }
}

/**
 * Crosses a retired world boundary without treating release-bound state
 * as portable. Only the camera mode is a safe preference: positions,
 * checkpoints, vehicle occupancy, and parcel claims reset to v3 defaults.
 */
export function migrateSoloState(input) {
  let state;
  try {
    state = cloneJson(input, "legacy solo state");
  } catch {
    return null;
  }
  if (validateSoloState(state)) return deepFreeze(state);
  if (
    !RETIRED_WORLD_RELEASES.get(state?.worldReleaseId)?.has(
      state?.schemaVersion,
    ) ||
    state.realm !== "solo" ||
    !["overview", "street"].includes(state.view?.mode)
  ) {
    return null;
  }
  const defaults = createSoloState();
  const candidate =
    state.view.mode === "street"
      ? {
          ...defaults,
          view: { ...defaults.view, mode: "street", zoom: 18, pitch: 68 },
        }
      : defaults;
  return validateSoloState(candidate) ? deepFreeze(candidate) : null;
}

function reduceSoloRealm(state, command) {
  if (command.type === "set-view-mode") {
    if (!["overview", "street"].includes(command.mode)) {
      throw new EngineContractError("invalid_command", "Unknown view mode.");
    }
    const preset =
      command.mode === "street"
        ? { zoom: Math.max(state.view.zoom, 18), pitch: 68 }
        : { zoom: Math.min(state.view.zoom, 16), pitch: 0 };
    return {
      state: {
        ...state,
        view: { ...state.view, ...preset, mode: command.mode },
      },
      events: [{ type: "view-mode-changed", mode: command.mode }],
    };
  }
  if (command.type === "set-camera") {
    const { center, zoom, bearing, pitch } = command;
    if (!center || center.crs !== "EPSG:4326") {
      throw new EngineContractError(
        "invalid_command",
        "Camera center is invalid.",
      );
    }
    assertNumberInRange(center.longitude, -180, 180, "longitude");
    assertNumberInRange(center.latitude, -90, 90, "latitude");
    assertNumberInRange(zoom, 0, 24, "zoom");
    assertNumberInRange(bearing, -360, 360, "bearing");
    assertNumberInRange(pitch, 0, 85, "pitch");
    return {
      state: {
        ...state,
        view: { ...state.view, center, zoom, bearing, pitch },
      },
      events: [],
    };
  }
  if (command.type === "checkpoint-player") {
    if (!isPlayerCheckpoint(command.checkpoint) || !command.checkpoint) {
      throw new EngineContractError(
        "invalid_command",
        "Player checkpoint is invalid.",
      );
    }
    const checkpoint = { ...command.checkpoint };
    const unchanged =
      JSON.stringify(state.player.checkpoint) === JSON.stringify(checkpoint);
    return {
      state: {
        ...state,
        player: { ...state.player, checkpoint },
      },
      events: unchanged
        ? []
        : [
            {
              type: "player-checkpointed",
              position: {
                crs: checkpoint.crs,
                eastingM: checkpoint.eastingM,
                northingM: checkpoint.northingM,
                elevationM: checkpoint.elevationM,
              },
              headingRad: checkpoint.headingRad,
            },
          ],
    };
  }
  if (command.type === "checkpoint-exploration") {
    if (
      !TRANSPORTS.includes(command.transport) ||
      !isPlayerCheckpoint(command.playerCheckpoint) ||
      !command.playerCheckpoint ||
      !isVehicleFleetCheckpoint(command.vehicleFleetCheckpoint) ||
      !command.vehicleFleetCheckpoint
    ) {
      throw new EngineContractError(
        "invalid_command",
        "Exploration checkpoint is invalid.",
      );
    }
    const activeVehicle = command.vehicleFleetCheckpoint.vehicles.find(
      ({ vehicleId }) =>
        vehicleId === command.vehicleFleetCheckpoint.activeVehicleId,
    );
    if (
      (command.transport === "walking" && activeVehicle) ||
      (command.transport !== "walking" &&
        activeVehicle?.archetypeId !== command.transport)
    ) {
      throw new EngineContractError(
        "invalid_command",
        "Exploration transport must match the occupied fleet vehicle.",
      );
    }
    const playerCheckpoint = { ...command.playerCheckpoint };
    const vehicleFleetCheckpoint = cloneJson(
      command.vehicleFleetCheckpoint,
      "vehicle fleet checkpoint",
    );
    const unchanged =
      state.player.transport === command.transport &&
      JSON.stringify(state.player.checkpoint) ===
        JSON.stringify(playerCheckpoint) &&
      JSON.stringify(state.player.vehicleFleetCheckpoint) ===
        JSON.stringify(vehicleFleetCheckpoint);
    return {
      state: {
        ...state,
        player: {
          ...state.player,
          transport: command.transport,
          checkpoint: playerCheckpoint,
          vehicleFleetCheckpoint,
        },
      },
      events: unchanged
        ? []
        : [
            {
              type: "exploration-checkpointed",
              transport: command.transport,
              position: {
                crs: playerCheckpoint.crs,
                eastingM: playerCheckpoint.eastingM,
                northingM: playerCheckpoint.northingM,
                elevationM: playerCheckpoint.elevationM,
              },
            },
          ],
    };
  }
  return undefined;
}

export const SOLO_REALM_MOD = defineMod({
  manifest: {
    id: "solo-realm",
    version: "0.2.0",
    engineApi: 1,
    description: "Local-first realm state and camera commands.",
    dependencies: [],
    capabilities: ["local-persistence", "map-camera"],
  },
  systems: [{ id: "solo-session", order: 0, reduce: reduceSoloRealm }],
});

export const NHA_TRANG_CORE_MOD = defineMod({
  manifest: {
    id: "nha-trang-core",
    version: "0.1.0",
    engineApi: 1,
    description: "Nha Trang core world-release content pack.",
    dependencies: ["solo-realm"],
    capabilities: ["nha-trang-world"],
  },
  systems: [],
});
