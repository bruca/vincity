import "./styles.css";
import { createEngine } from "../engine/mods.mjs";
import {
  NHA_TRANG_CORE_MOD,
  SOLO_REALM_MOD,
  createSoloState,
  migrateSoloState,
  validateSoloState,
} from "../game/soloRealm.mjs";
import { createPersistenceClient } from "./persistence.mjs";
import {
  createIndexedDbOfflinePackStore,
  createOfflinePackInstaller,
} from "./offlinePack.mjs";
import {
  DEFAULT_CONTROL_SETTINGS,
  mapPressedCodesToActions,
  recoverControlSettings,
  remapControlBinding,
} from "./controlSettings.mjs";
import { cleanupRetiredCreatorData } from "./retiredCreatorDataCleanup.mjs";
import {
  resolveBrowserCacheStartupAction,
  selectVincityApplicationCacheNames,
  selectVincityServiceWorkerRegistrations,
} from "./developmentBrowserCachePolicy.mjs";
import {
  isCuratorReviewMode,
  resolveWorldSelection,
} from "./worldSelection.mjs";

const status = document.querySelector("#status");
const worldContainer = document.querySelector("#world");
const worldCanvas = document.querySelector("#world-canvas");
const worldSummary = document.querySelector("#world-summary");
const overviewButton = document.querySelector("#overview-button");
const streetButton = document.querySelector("#street-button");
const overviewHelp = document.querySelector("#overview-help");
const explorationHud = document.querySelector("#exploration-hud");
const nearbyRoad = document.querySelector("#nearby-road");
const transportState = document.querySelector("#transport-state");
const nearestVehicleHint = document.querySelector("#nearest-vehicle-hint");
const movementHelp = document.querySelector("#movement-help");
const toggleVehicleButton = document.querySelector("#toggle-vehicle-button");
const toggleVehicleLabel = document.querySelector("#toggle-vehicle-label");
const vehicleControlKey = document.querySelector("#vehicle-control-key");
const resetControlKey = document.querySelector("#reset-control-key");
const resetPlayerButton = document.querySelector("#reset-player-button");
const vehicleTouchControls = document.querySelector("#vehicle-touch-controls");
const overviewMovementControls = document.querySelector(
  "#overview-movement-controls",
);
const touchMovementButtons = [
  ...document.querySelectorAll("[data-touch-movement]"),
];
const vehicleTouchEnterExit = document.querySelector(
  "#vehicle-touch-enter-exit",
);
const vehicleTouchEnterExitLabel = vehicleTouchEnterExit.querySelector("small");
const locatePlayerButton = document.querySelector("#locate-player-button");
const offlinePackButton = document.querySelector("#offline-pack-button");
const offlinePackStatus = document.querySelector("#offline-pack-status");
const controlsButton = document.querySelector("#controls-button");
const controlsDialog = document.querySelector("#controls-dialog");
const closeControlsButton = document.querySelector("#close-controls-button");
const resetControlsButton = document.querySelector("#reset-controls-button");
const controlsList = document.querySelector("#controls-list");
const controlsStatus = document.querySelector("#controls-status");
const curatorPreviewButton = document.querySelector("#curator-preview-button");
const curatorPreviewDialog = document.querySelector("#curator-preview-dialog");
const curatorPreviewClose = document.querySelector("#curator-preview-close");
const curatorPreviewTarget = document.querySelector("#curator-preview-target");
const curatorPreviewDetail = document.querySelector("#curator-preview-detail");
const curatorPreviewAction = document.querySelector("#curator-preview-action");
const curatorPreviewClear = document.querySelector("#curator-preview-clear");
const curatorPreviewStatus = document.querySelector("#curator-preview-status");
const curatorReviewMode = isCuratorReviewMode(import.meta.env.MODE);
const browserCacheStartupAction = resolveBrowserCacheStartupAction({
  isViteDevelopment: import.meta.env.DEV,
  isOptimizedDevelopmentPreview: import.meta.env.MODE === "development-preview",
  isCuratorReview: curatorReviewMode,
});
const activeWorldSelection = resolveWorldSelection({
  mode: import.meta.env.MODE,
  url: window.location.href,
});
const WORLD_MANIFEST_URL = new URL(
  activeWorldSelection.manifestUrl,
  window.location.href,
).href;
const engine = createEngine({ mods: [NHA_TRANG_CORE_MOD, SOLO_REALM_MOD] });
const persistence = curatorReviewMode
  ? null
  : createPersistenceClient({
      fetchImpl: (...args) => fetch(...args),
      storage: window.localStorage,
      createDefaultState: createSoloState,
      validateState: validateSoloState,
      migrateState: migrateSoloState,
      probeRemote: import.meta.env.VITE_VINCITY_LOCAL_ONLY !== "true",
    });

let gameState;
let saveTimer;
let realmStatus = "Starting the Solo Realm…";
let world;
let controls;
let pendingControlAction = null;
let selectedCuratorFeatureId = null;
let activeWorldPackKey = null;
let refreshOfflinePackMetadata = async () => {};
const activeVehicleTouchPointers = new Map();

const CONTROL_STORAGE_KEY = "vincity.controls.v1";
const CONTROL_LABELS = Object.freeze({
  forward: "Move forward / accelerate",
  "reverse-brake": "Reverse / brake",
  "turn-left": "Turn left",
  "turn-right": "Turn right",
  "enter-exit-vehicle": "Enter / exit vehicle",
  reset: "Reset position",
  "switch-overview": "Top-down view",
  "switch-street": "Street 3D view",
});
const VEHICLE_LABELS = Object.freeze({
  scooter: "Scooter",
  car: "Compact car",
  bus: "City bus",
});
function persistControls() {
  if (curatorReviewMode) return false;
  try {
    window.localStorage.setItem(CONTROL_STORAGE_KEY, JSON.stringify(controls));
    return true;
  } catch {
    return false;
  }
}

function loadControls() {
  if (curatorReviewMode) {
    controls = { ...DEFAULT_CONTROL_SETTINGS };
    for (const button of touchMovementButtons) delete button.dataset.active;
    return;
  }
  let stored = null;
  try {
    const raw = window.localStorage.getItem(CONTROL_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = null;
  }
  const recovered = recoverControlSettings(stored);
  controls = recovered.settings;
  if (recovered.status !== "valid") persistControls();
}

function displayCode(code) {
  const aliases = {
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    ArrowUp: "↑",
    Space: "Space",
  };
  return aliases[code] || code.replace(/^Key/, "").replace(/^Digit/, "");
}

function renderControlSettings() {
  controlsList.replaceChildren();
  for (const [action, label] of Object.entries(CONTROL_LABELS)) {
    const row = document.createElement("div");
    row.className = "control-binding-row";
    const name = document.createElement("span");
    name.textContent = label;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.controlAction = action;
    button.dataset.capturing = String(pendingControlAction === action);
    button.textContent =
      pendingControlAction === action
        ? "Press a new key…"
        : controls.bindings[action].map(displayCode).join(" / ");
    button.addEventListener("click", () => {
      pendingControlAction = action;
      controlsStatus.textContent = `${label}: press a new key, or Escape to cancel.`;
      renderControlSettings();
    });
    row.append(name, button);
    controlsList.append(row);
  }
}

function updateControlHints() {
  const primary = (action) => displayCode(controls.bindings[action][0]);
  vehicleControlKey.textContent = primary("enter-exit-vehicle");
  resetControlKey.textContent = primary("reset");
  movementHelp.textContent = `${primary("forward")}/${primary("reverse-brake")} move · Shift + ${primary("forward")} run · ${primary("turn-left")}/${primary("turn-right")} turn · tap open ground to run there · drag to look`;
  if (!curatorReviewMode) {
    overviewHelp.textContent = `${primary("forward")}/${primary("reverse-brake")} move · Shift + ${primary("forward")} run · ${primary("turn-left")}/${primary("turn-right")} turn · tap open ground to run there · swipe to pan · pinch or scroll to zoom · double-click to focus`;
  }
}

function configureControlSettings() {
  loadControls();
  renderControlSettings();
  updateControlHints();
  controlsButton.addEventListener("click", () => {
    controlsStatus.textContent = "";
    controlsDialog.showModal();
  });
  closeControlsButton.addEventListener("click", () => controlsDialog.close());
  controlsDialog.addEventListener("close", () => {
    pendingControlAction = null;
    renderControlSettings();
    worldCanvas.focus({ preventScroll: true });
  });
  resetControlsButton.addEventListener("click", () => {
    controls = DEFAULT_CONTROL_SETTINGS;
    persistControls();
    pendingControlAction = null;
    controlsStatus.textContent = "Default controls restored.";
    renderControlSettings();
    updateControlHints();
    world?.setControls(controls);
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (!pendingControlAction || !controlsDialog.open) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.code === "Escape") {
        pendingControlAction = null;
        controlsStatus.textContent = "Control change cancelled.";
        renderControlSettings();
        return;
      }
      const action = pendingControlAction;
      const result = remapControlBinding(controls, {
        action,
        bindings: [event.code],
      });
      if (!result.ok) {
        controlsStatus.textContent =
          result.error.code === "conflicting_binding"
            ? "That key is already used by another action. Choose another key."
            : "That key cannot be used in the game.";
        return;
      }
      controls = result.settings;
      persistControls();
      pendingControlAction = null;
      controlsStatus.textContent = "New control saved.";
      renderControlSettings();
      updateControlHints();
      world?.setControls(controls);
    },
    true,
  );
  window.addEventListener("keydown", (event) => {
    if (
      !gameState ||
      controlsDialog.open ||
      buildingInfoDialog.open ||
      editableTarget(event.target)
    ) {
      return;
    }
    const mapped = mapPressedCodesToActions(
      controls,
      [event.code],
      gameState.view.mode,
    );
    if (!mapped.ok) return;
    if (mapped.actions.includes("switch-overview")) {
      event.preventDefault();
      changeMode("overview");
    } else if (mapped.actions.includes("switch-street")) {
      event.preventDefault();
      changeMode("street");
    }
  });
}

function editableTarget(target) {
  return (
    target?.isContentEditable === true ||
    ["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(target?.tagName) ||
    Boolean(target?.closest?.("dialog[open]"))
  );
}

function touchActionStillPressed(action) {
  return [...activeVehicleTouchPointers.values()].some(
    (entry) => entry.action === action,
  );
}

function syncVehicleTouchButtonState(action) {
  for (const button of touchMovementButtons) {
    if (button.dataset.touchMovement !== action) continue;
    if (touchActionStillPressed(action)) button.dataset.active = "true";
    else delete button.dataset.active;
  }
}

function releaseVehicleTouchPointer(pointerId) {
  const entry = activeVehicleTouchPointers.get(pointerId);
  if (!entry) return;
  activeVehicleTouchPointers.delete(pointerId);
  if (entry.button.hasPointerCapture?.(pointerId)) {
    try {
      entry.button.releasePointerCapture(pointerId);
    } catch {
      // Pointer capture may already be released by the browser.
    }
  }
  const stillPressed = touchActionStillPressed(entry.action);
  syncVehicleTouchButtonState(entry.action);
  if (!stillPressed) world?.setTouchControl(entry.action, false);
}

function clearVehicleTouchInput() {
  const pointerIds = [...activeVehicleTouchPointers.keys()];
  for (const pointerId of pointerIds) releaseVehicleTouchPointer(pointerId);
  for (const button of touchMovementButtons) delete button.dataset.active;
}

function configureVehicleTouchControls() {
  for (const button of touchMovementButtons) {
    const action = button.dataset.touchMovement;
    if (!action) continue;
    button.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      if (activeVehicleTouchPointers.has(event.pointerId)) return;
      activeVehicleTouchPointers.set(event.pointerId, { action, button });
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Capture is a safety enhancement; release listeners still clear input.
      }
      syncVehicleTouchButtonState(action);
      world?.setTouchControl(action, true);
    });
    const release = (event) => releaseVehicleTouchPointer(event.pointerId);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("dragstart", (event) => event.preventDefault());
  }
  vehicleTouchEnterExit.addEventListener("click", () => {
    world?.toggleVehicle();
    worldCanvas.focus({ preventScroll: true });
  });
  window.addEventListener("blur", clearVehicleTouchInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearVehicleTouchInput();
  });
}

function registerOfflineShell() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener(
    "load",
    () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.warn("Vincity could not register its offline shell.", error);
      });
    },
    { once: true },
  );
}

async function clearDevelopmentBrowserCaches() {
  worldContainer.dataset.developmentCacheState = "clearing";
  let registrationCount = 0;
  let cacheCount = 0;
  const failures = [];

  if ("serviceWorker" in navigator) {
    try {
      const registrations = selectVincityServiceWorkerRegistrations(
        await navigator.serviceWorker.getRegistrations(),
        window.location.href,
      );
      const results = await Promise.allSettled(
        registrations.map((registration) => registration.unregister()),
      );
      registrationCount = registrations.length;
      if (results.some((result) => result.status === "rejected")) {
        failures.push("service-worker unregister");
      }
    } catch {
      failures.push("service-worker discovery");
    }
  }

  if ("caches" in window) {
    try {
      const cacheNames = selectVincityApplicationCacheNames(
        await window.caches.keys(),
      );
      const results = await Promise.allSettled(
        cacheNames.map((cacheName) => window.caches.delete(cacheName)),
      );
      cacheCount = cacheNames.length;
      if (results.some((result) => result.status === "rejected")) {
        failures.push("application-cache deletion");
      }
    } catch {
      failures.push("application-cache discovery");
    }
  }

  worldContainer.dataset.developmentCacheRegistrationCount =
    String(registrationCount);
  worldContainer.dataset.developmentCacheEntryCount = String(cacheCount);
  worldContainer.dataset.developmentCacheState =
    failures.length === 0 ? "cleared" : "error";
  if (failures.length > 0) {
    console.warn(
      `Vincity could not complete development cache cleanup: ${failures.join(
        ", ",
      )}.`,
    );
  }
}

function enforceCuratorReviewBoundaries() {
  if (!curatorReviewMode) return;
  offlinePackButton.hidden = true;
  offlinePackButton.disabled = true;
  offlinePackStatus.hidden = true;
  buildingInfoButton.hidden = true;
  buildingInfoButton.disabled = true;
  overviewHelp.textContent =
    "Click a building or place sign for details · pinch or scroll to zoom · the whole city expands as you zoom in · double-click to focus";
}

function configureOfflinePack() {
  if (!("caches" in window) || !("indexedDB" in window)) {
    offlinePackButton.disabled = true;
    offlinePackStatus.textContent =
      "This browser does not support offline packs.";
    return;
  }
  let metadataStore;
  let installer;
  try {
    metadataStore = createIndexedDbOfflinePackStore(window.indexedDB);
    installer = createOfflinePackInstaller({
      fetchImpl: (...args) => fetch(...args),
      cacheStorage: window.caches,
      metadataStore,
      cryptoImpl: window.crypto,
    });
  } catch (error) {
    offlinePackButton.disabled = true;
    offlinePackStatus.textContent = `The offline pack could not be prepared: ${error.message}`;
    return;
  }

  refreshOfflinePackMetadata = async () => {
    if (!activeWorldPackKey) return;
    try {
      const metadata = await metadataStore.get(activeWorldPackKey);
      if (!metadata) return;
      const sizeMiB = (metadata.bytes / (1024 * 1024)).toFixed(1);
      offlinePackButton.textContent = "Update offline pack";
      offlinePackStatus.textContent = `${sizeMiB} MiB is saved on this device.`;
    } catch {
      offlinePackStatus.textContent =
        "The offline-pack status could not be read.";
    }
  };

  offlinePackButton.addEventListener("click", async () => {
    offlinePackButton.disabled = true;
    offlinePackStatus.textContent = "Verifying the file list…";
    try {
      const metadata = await installer.install(
        WORLD_MANIFEST_URL,
        (progress) => {
          const percentage =
            progress.totalBytes === 0
              ? 0
              : Math.round(
                  (progress.downloadedBytes / progress.totalBytes) * 100,
                );
          offlinePackStatus.textContent = `Downloading ${progress.completed}/${progress.total} files · ${percentage}%`;
        },
      );
      const sizeMiB = (metadata.bytes / (1024 * 1024)).toFixed(1);
      offlinePackButton.textContent = "Update offline pack";
      offlinePackStatus.textContent = `${sizeMiB} MiB verified and saved for offline play.`;
    } catch (error) {
      offlinePackStatus.textContent = `The offline pack could not be downloaded: ${error.message}`;
    } finally {
      offlinePackButton.disabled = false;
    }
  });
}

function renderCuratorPreviewStatus(message, state = "idle") {
  curatorPreviewStatus.dataset.state = state;
  curatorPreviewStatus.textContent = message;
}

function selectCuratorFeature(featureId) {
  const visual = world?.getCuratorVisualForFeature(featureId);
  if (!visual) return false;
  selectedCuratorFeatureId = featureId;
  curatorPreviewTarget.textContent = `Mapped building ${featureId}`;
  curatorPreviewDetail.textContent = `${visual.label.en}. Technical checks passed; privacy, rights, and similarity remain open human-review gates.`;
  curatorPreviewAction.disabled = false;
  const visible =
    world.getCuratorVisualSnapshot().activeFeatureId === featureId;
  curatorPreviewClear.hidden = !visible;
  renderCuratorPreviewStatus(
    visible
      ? "The redacted candidate is visible. It remains pending and unpublished."
      : "The model has not been requested. Choose Preview candidate to inspect it locally.",
    visible ? "visible" : "idle",
  );
  world.focusBuilding(featureId);
  return true;
}

function openCuratorInspector(descriptor = null) {
  if (!curatorReviewMode || !world) return;
  const descriptorFeatureId =
    descriptor?.targetKind === "building" &&
    typeof descriptor.targetFeatureId === "string"
      ? descriptor.targetFeatureId
      : null;
  const available = world.getCuratorVisualSnapshot().availableFeatureIds;
  const featureId =
    (descriptorFeatureId && available.includes(descriptorFeatureId)
      ? descriptorFeatureId
      : null) ||
    selectedCuratorFeatureId ||
    available[0];
  if (!featureId || !selectCuratorFeature(featureId)) {
    renderCuratorPreviewStatus(
      "No sanitized curator candidate is available in this world pack.",
      "error",
    );
    return;
  }
  if (!curatorPreviewDialog.open) curatorPreviewDialog.showModal();
}

function activateCuratorInspector() {
  if (!curatorReviewMode || !world) return;
  const snapshot = world.getCuratorVisualSnapshot();
  if (snapshot.availableFeatureIds.length === 0) {
    curatorPreviewButton.hidden = true;
    curatorPreviewButton.disabled = true;
    return;
  }
  selectedCuratorFeatureId = snapshot.availableFeatureIds[0];
  curatorPreviewButton.hidden = false;
  curatorPreviewButton.disabled = false;
}

function configureCuratorInspector() {
  if (!curatorReviewMode) return;
  curatorPreviewButton.addEventListener("click", () => openCuratorInspector());
  curatorPreviewClose.addEventListener("click", () =>
    curatorPreviewDialog.close(),
  );
  curatorPreviewDialog.addEventListener("close", () => {
    world?.clearCuratorVisualPreview();
    curatorPreviewClear.hidden = true;
    curatorPreviewAction.disabled = !selectedCuratorFeatureId;
    renderCuratorPreviewStatus(
      "The candidate is hidden and was not saved or cached for offline play.",
    );
    worldCanvas.focus({ preventScroll: true });
  });
  curatorPreviewAction.addEventListener("click", async () => {
    if (!selectedCuratorFeatureId || !world) return;
    curatorPreviewAction.disabled = true;
    curatorPreviewClear.hidden = true;
    renderCuratorPreviewStatus(
      "Verifying the inspection report before requesting model bytes…",
      "loading",
    );
    const result = await world.previewCuratorVisual(selectedCuratorFeatureId);
    if (result.status === "visible") {
      curatorPreviewClear.hidden = false;
      renderCuratorPreviewStatus(
        "The privacy-redacted candidate is visible. This is inspection only—not approval or publication.",
        "visible",
      );
    } else {
      renderCuratorPreviewStatus(
        result.error?.message || "The candidate could not be inspected safely.",
        "error",
      );
    }
    curatorPreviewAction.disabled = false;
  });
  curatorPreviewClear.addEventListener("click", () => {
    world?.clearCuratorVisualPreview();
    curatorPreviewClear.hidden = true;
    renderCuratorPreviewStatus(
      "The candidate is hidden. It remains pending and unpublished.",
    );
    worldCanvas.focus({ preventScroll: true });
  });
}

function renderStatus(message = "") {
  status.textContent = message ? `${realmStatus} ${message}` : realmStatus;
}

function updateButtons(mode) {
  overviewButton.setAttribute("aria-pressed", String(mode === "overview"));
  streetButton.setAttribute("aria-pressed", String(mode === "street"));
}

function updateExplorationUi(mode) {
  worldContainer.dataset.cameraMode = mode;
  explorationHud.hidden = mode !== "street";
  overviewHelp.hidden = mode !== "overview";
  const touchCapable =
    navigator.maxTouchPoints > 0 ||
    window.matchMedia?.("(pointer: coarse)").matches === true;
  vehicleTouchControls.hidden = mode !== "street" || !touchCapable;
  overviewMovementControls.hidden = mode !== "overview" || !touchCapable;
  if (mode !== "street") clearVehicleTouchInput();
}

function renderPlayerLocation(location) {
  if (!location?.roadName) {
    nearbyRoad.textContent = "Central Nha Trang";
    return;
  }
  const distance = Math.max(0, Math.round(location.distanceM));
  nearbyRoad.textContent =
    distance <= 6
      ? location.roadName
      : `Near ${location.roadName} · ${distance} m`;
}

function renderTransport(nextTransport) {
  const kind = nextTransport?.transport || "walking";
  if (
    explorationHud.dataset.transport &&
    explorationHud.dataset.transport !== kind
  ) {
    clearVehicleTouchInput();
  }
  const riding = Object.hasOwn(VEHICLE_LABELS, kind);
  const vehicleLabel = VEHICLE_LABELS[kind] || "Vehicle";
  const speedKph = Math.round(Math.abs(nextTransport?.speedMps || 0) * 3.6);
  transportState.textContent = riding
    ? `${vehicleLabel} · ${speedKph} km/h`
    : "Walking · select or move close to a vehicle";
  const nearest = nextTransport?.nearestVehicle;
  let hint = "No parked vehicle is nearby.";
  if (riding) {
    hint = `Driving ${vehicleLabel.toLocaleLowerCase("en")} · stop completely before exiting.`;
  } else if (nearest) {
    const nearestLabel = VEHICLE_LABELS[nearest.archetypeId] || "Vehicle";
    const distanceM = Math.max(0, Math.round(nearest.distanceM));
    hint = `Nearest: ${nearestLabel} · ${distanceM} m · ${
      nearest.canEnter ? "ready to enter" : "move closer"
    }`;
  }
  if (nearestVehicleHint.textContent !== hint) {
    nearestVehicleHint.textContent = hint;
  }
  const actionText = riding ? "· Exit vehicle" : "· Enter vehicle";
  toggleVehicleLabel.textContent = actionText;
  toggleVehicleButton.setAttribute(
    "aria-label",
    riding ? `Exit ${vehicleLabel}` : "Enter the nearest or selected vehicle",
  );
  vehicleTouchEnterExitLabel.textContent = riding ? "Exit" : "Enter";
  explorationHud.dataset.transport = kind;
}

function renderWorldSummary(summary) {
  const roads = summary.roads.slice(0, 5).join(" · ");
  const places = summary.places.slice(0, 4).join(" · ");
  worldSummary.replaceChildren();
  const count = document.createElement("strong");
  count.textContent = `${summary.buildings} sourced building envelopes`;
  const roadText = document.createElement("span");
  roadText.textContent = roads || "Road names are not available in this chunk.";
  const placeText = document.createElement("span");
  placeText.textContent = places
    ? `Reserved sites: ${places}`
    : "No named site placeholders are available in this chunk.";
  const sourceText = document.createElement("span");
  const sourceDate = summary.sourceTimestamp
    ? new Intl.DateTimeFormat("en", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(summary.sourceTimestamp))
    : "unknown";
  sourceText.textContent = `Data snapshot: ${sourceDate} · Spawn: ${summary.spawnRoad || "downtown"}`;
  const streamingText = document.createElement("span");
  streamingText.textContent = `${summary.tiles} data tiles · ${summary.pedestrianPortals} verified walking portals`;
  worldSummary.append(count, roadText, placeText, sourceText, streamingText);
}

function changeMode(mode) {
  if (!gameState || !["overview", "street"].includes(mode)) return;
  gameState = engine.dispatch(gameState, {
    type: "set-view-mode",
    mode,
  }).state;
  updateButtons(mode);
  updateExplorationUi(mode);
  world?.setMode(mode);
  worldCanvas.focus({ preventScroll: true });
  scheduleSave();
}

function locatePlayer() {
  if (!gameState || !world) return;
  if (gameState.view.mode !== "overview") changeMode("overview");
  world.focusPlayer();
  worldCanvas.focus({ preventScroll: true });
}

function scheduleSave() {
  if (curatorReviewMode || !persistence) {
    return;
  }
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    try {
      await persistence.save(gameState);
    } catch (error) {
      renderStatus(`Save warning: ${error.message}`);
    }
  }, 250);
}

function createCuratorWorldState() {
  const state = createSoloState();
  return {
    ...state,
    worldReleaseId: activeWorldSelection.releaseId,
    view: { ...state.view, mode: "overview" },
    player: {
      ...state.player,
      transport: "walking",
      checkpoint: null,
      vehicleFleetCheckpoint: null,
    },
    claimedParcelIds: [],
  };
}

async function start() {
  if (curatorReviewMode) {
    gameState = createCuratorWorldState();
    realmStatus =
      "Local curator review: no Solo save, upload, offline pack, approval, or publication is enabled. Map data © OpenStreetMap contributors.";
  } else {
    if (!persistence) {
      throw new Error("Solo persistence is unavailable in this client mode.");
    }
    try {
      gameState = await persistence.load();
    } catch (error) {
      gameState = createSoloState();
      realmStatus = `Save unavailable: ${error.message} Progress is not being saved.`;
    }
    if (persistence.mode === "remote") {
      realmStatus =
        "Connected realm save. Map data © OpenStreetMap contributors.";
    } else if (persistence.mode === "local") {
      realmStatus =
        persistence.recoveryStatus === "migrated"
          ? "Solo Realm: the retired save was migrated safely to v3; location, vehicles, and claims were reset. Map data © OpenStreetMap contributors."
          : "Solo Realm: progress saves in this browser. Map data © OpenStreetMap contributors.";
    }
  }
  renderStatus();
  updateButtons(gameState.view.mode);
  updateExplorationUi(gameState.view.mode);
  worldContainer.dataset.worldState = "loading";
  worldContainer.setAttribute("aria-busy", "true");
  try {
    const { createBabylonWorld } = await import("./babylonWorld.mjs");
    world = await createBabylonWorld({
      canvas: worldCanvas,
      controls,
      manifestUrl: WORLD_MANIFEST_URL,
      expectedReleaseId: activeWorldSelection.releaseId,
      expectedPackId: activeWorldSelection.packId,
      expectedCollisionSchemaVersion:
        activeWorldSelection.collisionSchemaVersion,
      enableCuratorVisualPreview: curatorReviewMode,
      enableAssetSelection: curatorReviewMode,
      initialCheckpoint: gameState.player.checkpoint,
      initialVehicleFleetCheckpoint:
        gameState.player.vehicleFleetCheckpoint || null,
      onModeRequest: changeMode,
      onExplorationCheckpoint: (checkpoint) => {
        gameState = engine.dispatch(gameState, {
          type: "checkpoint-exploration",
          ...checkpoint,
        }).state;
        scheduleSave();
      },
      onPlayerLocation: renderPlayerLocation,
      onTransportChange: renderTransport,
      onAssetSelected: openCuratorInspector,
      onStatus: (message) => renderStatus(message),
    });
    activeWorldPackKey = `${world.manifest.releaseId}:${world.manifest.packId}`;
    worldContainer.dataset.worldReleaseId = world.manifest.releaseId;
    worldContainer.dataset.worldPackId = world.manifest.packId;
    worldContainer.dataset.worldSelection = activeWorldSelection.key;
    worldContainer.dataset.worldPersistence = curatorReviewMode
      ? "curator-session"
      : "realm-save";
    if (!curatorReviewMode) {
      await refreshOfflinePackMetadata();
    }
    activateCuratorInspector();
    world.setMode(gameState.view.mode);
    renderWorldSummary(world.summary);
    worldContainer.dataset.worldState = "ready";
    const readyLabel = curatorReviewMode
      ? "Curator-review downtown + northwest pack ready"
      : "Nha Trang v3 downtown corridor ready";
    renderStatus(
      `${readyLabel}: ${world.summary.buildings} buildings, ${world.summary.roads.length} named roads.`,
    );
  } catch (error) {
    worldContainer.dataset.worldState = "error";
    renderStatus(`3D world unavailable: ${error.message}`);
  } finally {
    worldContainer.setAttribute("aria-busy", "false");
  }

  overviewButton.addEventListener("click", () => changeMode("overview"));
  streetButton.addEventListener("click", () => changeMode("street"));
  locatePlayerButton.addEventListener("click", locatePlayer);
  locatePlayerButton.addEventListener("dblclick", (event) => {
    event.preventDefault();
    locatePlayer();
  });
  resetPlayerButton.addEventListener("click", () => {
    world?.resetPlayer();
    worldCanvas.focus({ preventScroll: true });
  });
  toggleVehicleButton.addEventListener("click", () => {
    world?.toggleVehicle();
    worldCanvas.focus({ preventScroll: true });
  });
}

void cleanupRetiredCreatorData();
enforceCuratorReviewBoundaries();
if (!curatorReviewMode) configureOfflinePack();
configureControlSettings();
configureCuratorInspector();
configureVehicleTouchControls();

async function launchApplication() {
  if (browserCacheStartupAction === "clear-development") {
    await clearDevelopmentBrowserCaches();
  }
  start();
  if (browserCacheStartupAction === "register-offline-shell") {
    registerOfflineShell();
  }
}

void launchApplication();
