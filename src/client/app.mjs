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
import {
  CREATOR_CONTRIBUTION_LIMITS,
  createCreatorContributionApi,
  createCreatorContributionRequest,
  createCreatorDraftId,
  createIndexedDbCreatorDraftStore,
  createLocalCreatorDraft,
  fitCreatorImageDimensions,
  validateCreatorSourceImage,
} from "./creatorContributions.mjs";
import {
  buildingPreviewSample,
  createBuildingPreviewSet,
} from "./creatorBuildingSamples.mjs";
import {
  isCuratorReviewMode,
  isDevelopmentWorldSelectionEnabled,
  resolveDevelopmentWorldSelection,
} from "./developmentWorldSelection.mjs";

const status = document.querySelector("#status");
const developmentWorldSelector = document.querySelector(
  "#development-world-selector",
);
const developmentWorldSelect = document.querySelector(
  "#development-world-select",
);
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
const vehicleTouchButtons = [
  ...document.querySelectorAll("[data-vehicle-control]"),
];
const vehicleTouchEnterExit = document.querySelector(
  "#vehicle-touch-enter-exit",
);
const vehicleTouchEnterExitLabel = vehicleTouchEnterExit.querySelector("small");
const offlinePackButton = document.querySelector("#offline-pack-button");
const offlinePackStatus = document.querySelector("#offline-pack-status");
const controlsButton = document.querySelector("#controls-button");
const controlsDialog = document.querySelector("#controls-dialog");
const closeControlsButton = document.querySelector("#close-controls-button");
const resetControlsButton = document.querySelector("#reset-controls-button");
const controlsList = document.querySelector("#controls-list");
const controlsStatus = document.querySelector("#controls-status");
const creatorButton = document.querySelector("#creator-button");
const creatorDialog = document.querySelector("#creator-dialog");
const closeCreatorButton = document.querySelector("#close-creator-button");
const creatorForm = document.querySelector("#creator-form");
const creatorTargetName = document.querySelector("#creator-target-name");
const creatorTargetDetail = document.querySelector("#creator-target-detail");
const creatorImage = document.querySelector("#creator-image");
const creatorImageStatus = document.querySelector("#creator-image-status");
const creatorRightsConfirmation = document.querySelector(
  "#creator-rights-confirmation",
);
const creatorGenerateButton = document.querySelector(
  "#creator-generate-button",
);
const creatorRetryButton = document.querySelector("#creator-retry-button");
const creatorStatus = document.querySelector("#creator-status");
const creatorSamples = document.querySelector("#creator-samples");
const creatorSampleList = document.querySelector("#creator-sample-list");
const creatorSampleStatus = document.querySelector("#creator-sample-status");
const curatorPreviewButton = document.querySelector("#curator-preview-button");
const curatorPreviewDialog = document.querySelector("#curator-preview-dialog");
const curatorPreviewClose = document.querySelector("#curator-preview-close");
const curatorPreviewTarget = document.querySelector("#curator-preview-target");
const curatorPreviewDetail = document.querySelector("#curator-preview-detail");
const curatorPreviewAction = document.querySelector("#curator-preview-action");
const curatorPreviewClear = document.querySelector("#curator-preview-clear");
const curatorPreviewStatus = document.querySelector("#curator-preview-status");
const developmentWorldSelectionEnabled = isDevelopmentWorldSelectionEnabled(
  import.meta.env.MODE,
);
const curatorReviewMode = isCuratorReviewMode(import.meta.env.MODE);
const activeWorldSelection = resolveDevelopmentWorldSelection({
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
    });

let gameState;
let saveTimer;
let realmStatus = "Starting the Solo Realm…";
let world;
let controls;
let pendingControlAction = null;
let selectedCreatorTarget = null;
let creatorDraftStore = null;
let preparedCreatorPhoto = null;
let creatorPreviewSet = null;
let creatorSubmissionPending = false;
let selectedCuratorFeatureId = null;
let activeDisplayedReleaseId = null;
let activeWorldPackKey = null;
let refreshOfflinePackMetadata = async () => {};
const activeVehicleTouchPointers = new Map();

const CONTROL_STORAGE_KEY = "vincity.controls.v1";
const creatorApi = createCreatorContributionApi({
  fetchImpl: (...args) => fetch(...args),
});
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
const VEHICLE_TOUCH_ACTIONS = Object.freeze({
  left: "turn-left",
  forward: "forward",
  "brake-reverse": "reverse-brake",
  right: "turn-right",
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
    for (const button of vehicleTouchButtons) delete button.dataset.active;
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
  movementHelp.textContent = `${primary("forward")}/${primary("reverse-brake")} move · Shift + ${primary("forward")} run · ${primary("turn-left")}/${primary("turn-right")} turn · drag to look`;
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
      creatorDialog.open ||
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
  for (const button of vehicleTouchButtons) {
    const mapped = VEHICLE_TOUCH_ACTIONS[button.dataset.vehicleControl];
    if (mapped !== action) continue;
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
  for (const button of vehicleTouchButtons) delete button.dataset.active;
}

function configureVehicleTouchControls() {
  for (const button of vehicleTouchButtons) {
    const action = VEHICLE_TOUCH_ACTIONS[button.dataset.vehicleControl];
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
  if (curatorReviewMode) return;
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

function enforceCuratorReviewBoundaries() {
  if (!curatorReviewMode) return;
  offlinePackButton.hidden = true;
  offlinePackButton.disabled = true;
  offlinePackStatus.hidden = true;
  creatorButton.hidden = true;
  creatorButton.disabled = true;
  developmentWorldSelector.hidden = true;
  overviewHelp.textContent =
    "Click the candidate building or open the inspector · pinch or scroll to zoom · double-click to focus";
}

function configureDevelopmentWorldSelection() {
  if (!developmentWorldSelectionEnabled) return;
  developmentWorldSelect.value = activeWorldSelection.key;
  developmentWorldSelector.hidden = false;
  if (activeWorldSelection.temporary) {
    offlinePackButton.textContent =
      "Download selected preview for offline inspection";
  }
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

function renderCreatorStatus(message, state = "idle") {
  creatorStatus.dataset.status = state;
  creatorStatus.textContent = message;
}

function renderCreatorSampleStatus(message, state = "idle") {
  creatorSampleStatus.dataset.status = state;
  creatorSampleStatus.textContent = message;
}

function encodeCanvasBlob(canvas, mediaType, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("This browser could not re-encode the photo."));
      },
      mediaType,
      quality,
    );
  });
}

function photoColor(canvas) {
  const sampler = document.createElement("canvas");
  sampler.width = 12;
  sampler.height = 12;
  const context = sampler.getContext("2d", { alpha: false });
  if (!context) return "#277D75";
  context.drawImage(canvas, 0, 0, sampler.width, sampler.height);
  const pixels = context.getImageData(0, 0, sampler.width, sampler.height).data;
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const brightness = pixels[offset] + pixels[offset + 1] + pixels[offset + 2];
    if (brightness < 48 || brightness > 735) continue;
    red += pixels[offset];
    green += pixels[offset + 1];
    blue += pixels[offset + 2];
    count += 1;
  }
  if (count === 0) return "#277D75";
  return `#${[red, green, blue]
    .map((value) =>
      Math.round(value / count)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`.toUpperCase();
}

async function sha256Blob(blob) {
  const digest = await window.crypto.subtle.digest(
    "SHA-256",
    await blob.arrayBuffer(),
  );
  return `sha256:${[...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
}

async function prepareBuildingPhoto(file) {
  validateCreatorSourceImage(file);
  if (
    typeof window.createImageBitmap !== "function" ||
    typeof document.createElement("canvas").toBlob !== "function"
  ) {
    throw new Error("This browser cannot safely remove photo metadata.");
  }
  let bitmap;
  try {
    bitmap = await window.createImageBitmap(file, {
      imageOrientation: "from-image",
    });
  } catch {
    throw new Error(
      "The photo could not be read. Try another JPEG, PNG, or WebP.",
    );
  }
  try {
    const fitted = fitCreatorImageDimensions(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    if (!context)
      throw new Error("This browser cannot prepare the photo safely.");
    const attempts = [
      { scale: 1, quality: 0.86 },
      { scale: 1, quality: 0.7 },
      { scale: 0.8, quality: 0.68 },
      { scale: 0.64, quality: 0.62 },
    ];
    for (const attempt of attempts) {
      const widthPx = Math.max(1, Math.round(fitted.widthPx * attempt.scale));
      const heightPx = Math.max(1, Math.round(fitted.heightPx * attempt.scale));
      canvas.width = widthPx;
      canvas.height = heightPx;
      context.fillStyle = "#F4F1E8";
      context.fillRect(0, 0, widthPx, heightPx);
      context.drawImage(bitmap, 0, 0, widthPx, heightPx);
      const blob = await encodeCanvasBlob(
        canvas,
        "image/webp",
        attempt.quality,
      );
      if (
        blob.type === "image/webp" &&
        blob.size > 0 &&
        blob.size <= CREATOR_CONTRIBUTION_LIMITS.maxUploadImageBytes
      ) {
        return Object.freeze({
          image: Object.freeze({
            blob,
            mediaType: blob.type,
            bytes: blob.size,
            widthPx,
            heightPx,
          }),
          sourceColor: photoColor(canvas),
          sourceImageSha256: await sha256Blob(blob),
        });
      }
    }
  } finally {
    bitmap.close?.();
  }
  throw new Error("The photo is still too large after safe re-encoding.");
}

function buildingDisplayName(descriptor) {
  for (const candidate of [
    descriptor?.name,
    descriptor?.name?.text,
    descriptor?.nameEn,
    descriptor?.nameEn?.text,
  ]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim().normalize("NFC");
    }
  }
  return "Unnamed mock building";
}

function englishMetric(value, maximumFractionDigits = 1) {
  return new Intl.NumberFormat("en", { maximumFractionDigits }).format(value);
}

function buildingTargetDescription(descriptor) {
  const massing = descriptor?.mockProfile?.massing;
  const details = [];
  if (descriptor?.kind === "place") {
    details.push(
      `${buildingDisplayName(descriptor)} is a sourced map observation inside this host building. The mockup covers the mapped building envelope, not a verified storefront or logo.`,
    );
  }
  if (
    massing &&
    [
      massing.footprintAreaM2,
      massing.eastWestSpanM,
      massing.northSouthSpanM,
      massing.heightM,
    ].every(Number.isFinite)
  ) {
    details.push(
      `${englishMetric(massing.footprintAreaM2)} m² footprint · ${englishMetric(massing.eastWestSpanM)} × ${englishMetric(massing.northSouthSpanM)} m · ${englishMetric(massing.heightM)} m high.`,
    );
  }
  details.push(
    "Position, footprint, height, mapped names, and ownership never change.",
  );
  return details.join(" ");
}

function normalizeBuildingSelection(descriptor) {
  if (
    !descriptor ||
    descriptor.targetKind !== "building" ||
    typeof descriptor.targetFeatureId !== "string" ||
    !activeDisplayedReleaseId
  ) {
    return null;
  }
  return Object.freeze({
    worldReleaseId: activeDisplayedReleaseId,
    featureId: descriptor.targetFeatureId,
    displayFeatureId: descriptor.featureId,
    name: buildingDisplayName(descriptor),
    descriptor,
  });
}

function resetBuildingSamples({ clearWorld = true } = {}) {
  preparedCreatorPhoto = null;
  creatorPreviewSet = null;
  creatorSubmissionPending = false;
  creatorSamples.hidden = true;
  creatorSampleList.replaceChildren();
  renderCreatorSampleStatus("");
  if (clearWorld) world?.clearBuildingSample();
}

function updateCreatorGenerateButton() {
  creatorGenerateButton.disabled =
    !selectedCreatorTarget ||
    !creatorImage.files?.[0] ||
    !creatorRightsConfirmation.checked ||
    creatorSubmissionPending;
}

function openBuildingCreator(descriptor = null) {
  const selection = normalizeBuildingSelection(descriptor);
  if (selection) {
    const changed =
      selectedCreatorTarget?.featureId !== selection.featureId ||
      selectedCreatorTarget?.displayFeatureId !== selection.displayFeatureId;
    selectedCreatorTarget = selection;
    creatorTargetName.textContent =
      selection.descriptor.kind === "place"
        ? `${selection.name} · mapped place observation`
        : selection.name;
    creatorTargetName.lang = selection.descriptor.name ? "vi-VN" : "en";
    creatorTargetDetail.textContent = buildingTargetDescription(
      selection.descriptor,
    );
    if (changed) {
      creatorForm.reset();
      creatorImageStatus.textContent = "";
      resetBuildingSamples();
      renderCreatorStatus(
        "Upload one exterior photo. Nothing has been uploaded yet.",
      );
    }
  } else if (!selectedCreatorTarget) {
    creatorTargetName.textContent = "No building selected";
    creatorTargetName.lang = "en";
    creatorTargetDetail.textContent =
      "Close this panel and click a building or a visible place sign.";
  }
  updateCreatorGenerateButton();
  if (!creatorDialog.open) creatorDialog.show();
}

function creatorContributionForSample(sample) {
  return createCreatorContributionRequest({
    assetKind: "building",
    target: {
      worldReleaseId: selectedCreatorTarget.worldReleaseId,
      featureId: selectedCreatorTarget.featureId,
    },
    style: sample.style,
    palette: sample.palette,
    publicCredit: false,
    displayName: null,
    rightsBasis: "uploader-owned",
    portraitSubject: null,
    attestations: {
      adultSubjectConsent: false,
      noMinorsDepicted: true,
      noOtherRecognizablePeople: true,
      capturedFromPublicPlace: true,
      uploaderOwnsOrControlsPhoto: true,
      generatorUseAllowed: true,
      projectUseAllowed: true,
      noPropertyOwnershipClaim: true,
    },
  });
}

function setSampleButtonsDisabled(disabled) {
  for (const button of creatorSampleList.querySelectorAll("button")) {
    button.disabled = disabled;
  }
}

async function updateBuildingDraftCount() {
  if (!creatorDraftStore) {
    creatorRetryButton.hidden = true;
    return 0;
  }
  const drafts = await creatorDraftStore.list();
  creatorRetryButton.hidden = drafts.length === 0;
  creatorRetryButton.textContent = `Retry saved upload (${drafts.length})`;
  return drafts.length;
}

async function saveBuildingDraft(contribution, image, remoteContributionId) {
  if (!creatorDraftStore) {
    throw new Error(
      "The service is unavailable and this browser cannot store the sanitized photo in IndexedDB.",
    );
  }
  const nowMs = Date.now();
  const record = createLocalCreatorDraft({
    id: createCreatorDraftId({ nowMs, cryptoImpl: window.crypto }),
    createdAt: new Date(nowMs).toISOString(),
    remoteContributionId,
    contribution,
    image,
  });
  await creatorDraftStore.put(record);
  await updateBuildingDraftCount();
  return record;
}

async function chooseBuildingSample(sample) {
  if (!creatorRightsConfirmation.checked) {
    renderCreatorSampleStatus(
      "Confirm the photo rights and safety statement before choosing a mockup.",
      "error",
    );
    return;
  }
  if (
    creatorSubmissionPending ||
    !selectedCreatorTarget ||
    !preparedCreatorPhoto ||
    !buildingPreviewSample(creatorPreviewSet, sample.sampleId)
  ) {
    return;
  }
  creatorSubmissionPending = true;
  setSampleButtonsDisabled(true);
  creatorGenerateButton.disabled = true;
  try {
    changeMode("overview");
    world.focusBuilding(selectedCreatorTarget.featureId);
    world.previewBuildingSample(selectedCreatorTarget.featureId, sample);
    for (const button of creatorSampleList.querySelectorAll("button")) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.sampleId === sample.sampleId),
      );
    }
    renderCreatorSampleStatus(
      `${sample.label} is now visible in your Solo Realm. Saving the selected proposal…`,
      "working",
    );
    const contribution = creatorContributionForSample(sample);
    try {
      const submitted = await creatorApi.submit(
        contribution,
        preparedCreatorPhoto.image,
      );
      renderCreatorSampleStatus(
        `${sample.label} is applied locally. Proposal ${submitted.contributionId} is queued for review; this procedural preview is not an approved or published asset.`,
        "submitted",
      );
    } catch (error) {
      if (!error?.fallbackAllowed) throw error;
      await saveBuildingDraft(
        contribution,
        preparedCreatorPhoto.image,
        error.remoteContributionId || null,
      );
      renderCreatorSampleStatus(
        `${sample.label} is applied only in this Solo Realm. The sanitized photo and proposal are saved in IndexedDB on this device and have not reached the server.`,
        "saved-local",
      );
    }
  } catch (error) {
    creatorSubmissionPending = false;
    setSampleButtonsDisabled(false);
    updateCreatorGenerateButton();
    renderCreatorSampleStatus(
      error.message || "The selected mockup could not be applied.",
      "error",
    );
  }
}

function sampleCard(sample) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "creator-sample-card";
  button.dataset.sampleId = sample.sampleId;
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-label", `Use ${sample.label} 3D mockup`);

  const preview = document.createElement("span");
  preview.className = `creator-sample-thumbnail creator-sample-thumbnail--${sample.variantId}`;
  preview.setAttribute("aria-hidden", "true");
  preview.style.setProperty("--sample-primary", sample.palette.primary);
  preview.style.setProperty("--sample-secondary", sample.palette.secondary);
  preview.style.setProperty("--sample-accent", sample.palette.accent);
  const facade = document.createElement("i");
  preview.append(facade);

  const name = document.createElement("strong");
  name.textContent = sample.label;
  const description = document.createElement("span");
  description.textContent = sample.description;
  const action = document.createElement("em");
  action.textContent = "Use this 3D style";
  button.append(preview, name, description, action);
  button.addEventListener("click", () => chooseBuildingSample(sample));
  return button;
}

async function generateBuildingSamples(event) {
  event.preventDefault();
  if (!selectedCreatorTarget) {
    renderCreatorStatus(
      "Click a building or mapped place sign first.",
      "error",
    );
    return;
  }
  const source = creatorImage.files?.[0];
  if (!source || !creatorRightsConfirmation.checked) {
    renderCreatorStatus(
      "Choose a photo and confirm the rights statement.",
      "error",
    );
    return;
  }
  creatorGenerateButton.disabled = true;
  creatorImage.disabled = true;
  creatorRightsConfirmation.disabled = true;
  try {
    creatorImageStatus.textContent =
      "Removing metadata and resizing on this device…";
    preparedCreatorPhoto = await prepareBuildingPhoto(source);
    creatorImageStatus.textContent = `Sanitized photo: ${preparedCreatorPhoto.image.widthPx} × ${preparedCreatorPhoto.image.heightPx} px · ${(preparedCreatorPhoto.image.bytes / (1024 * 1024)).toFixed(1)} MiB.`;
    creatorPreviewSet = createBuildingPreviewSet({
      target: {
        worldReleaseId: selectedCreatorTarget.worldReleaseId,
        featureId: selectedCreatorTarget.featureId,
      },
      sourceImageSha256: preparedCreatorPhoto.sourceImageSha256,
      sourceColor: preparedCreatorPhoto.sourceColor,
    });
    creatorSampleList.replaceChildren(
      ...creatorPreviewSet.samples.map(sampleCard),
    );
    creatorSamples.hidden = false;
    renderCreatorStatus(
      "Three local 3D mockups are ready. Choose one below.",
      "ready",
    );
    renderCreatorSampleStatus(
      "Choose a card to preview that style on the selected building and save one proposal.",
    );
    creatorSamples.scrollIntoView({ behavior: "auto", block: "nearest" });
  } catch (error) {
    preparedCreatorPhoto = null;
    creatorPreviewSet = null;
    renderCreatorStatus(
      error.message || "The photo could not be prepared.",
      "error",
    );
  } finally {
    creatorImage.disabled = false;
    creatorRightsConfirmation.disabled = false;
    updateCreatorGenerateButton();
  }
}

async function retryBuildingDrafts() {
  if (!creatorDraftStore) return;
  creatorRetryButton.disabled = true;
  try {
    const drafts = await creatorDraftStore.list();
    let submitted = 0;
    for (const draft of drafts) {
      try {
        await creatorApi.submit(
          draft.contribution,
          draft.image,
          draft.remoteContributionId,
        );
      } catch (error) {
        if (error?.fallbackAllowed) {
          renderCreatorStatus(
            `The service is still unavailable. ${submitted} sent; ${drafts.length - submitted} remain only on this device.`,
            "saved-local",
          );
          return;
        }
        throw error;
      }
      await creatorDraftStore.delete(draft.id);
      submitted += 1;
    }
    await updateBuildingDraftCount();
    renderCreatorStatus(
      `${submitted} saved proposal${submitted === 1 ? "" : "s"} sent for review.`,
      "submitted",
    );
  } catch (error) {
    renderCreatorStatus(
      error.message || "Saved uploads could not be retried.",
      "error",
    );
  } finally {
    creatorRetryButton.disabled = false;
    await updateBuildingDraftCount().catch(() => {});
  }
}

function configureBuildingCreator() {
  if ("indexedDB" in window) {
    try {
      creatorDraftStore = createIndexedDbCreatorDraftStore(window.indexedDB);
      updateBuildingDraftCount().catch(() => {
        creatorDraftStore = null;
        creatorRetryButton.hidden = true;
      });
    } catch {
      creatorDraftStore = null;
    }
  }
  creatorButton.addEventListener("click", () => openBuildingCreator());
  closeCreatorButton.addEventListener("click", () => creatorDialog.close());
  creatorDialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") creatorDialog.close();
  });
  creatorDialog.addEventListener("close", () => {
    worldCanvas.focus({ preventScroll: true });
  });
  creatorImage.addEventListener("change", () => {
    resetBuildingSamples();
    creatorImageStatus.textContent = creatorImage.files?.[0]
      ? "Photo selected. It will be re-encoded on this device before use."
      : "";
    renderCreatorStatus(
      creatorImage.files?.[0]
        ? "Confirm the rights statement, then create three mockups."
        : "Choose a photo to begin. Nothing has been uploaded yet.",
    );
    updateCreatorGenerateButton();
  });
  creatorRightsConfirmation.addEventListener(
    "change",
    updateCreatorGenerateButton,
  );
  creatorForm.addEventListener("submit", generateBuildingSamples);
  creatorRetryButton.addEventListener("click", retryBuildingDrafts);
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
  if (mode === "street") worldCanvas.focus({ preventScroll: true });
  scheduleSave();
}

function scheduleSave() {
  if (curatorReviewMode || activeWorldSelection.temporary || !persistence) {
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

function createTemporaryWorldState() {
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
  if (activeWorldSelection.temporary) {
    gameState = createTemporaryWorldState();
    realmStatus = curatorReviewMode
      ? "Local curator review: no Solo save, upload, offline pack, approval, or publication is enabled. Map data © OpenStreetMap contributors."
      : "Development inspection: this temporary world state is not saved or published. Map data © OpenStreetMap contributors.";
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
        "Solo Realm: progress saves in this browser. Map data © OpenStreetMap contributors.";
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
      enableCuratorVisualPreview: curatorReviewMode,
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
      onAssetSelected: curatorReviewMode
        ? openCuratorInspector
        : openBuildingCreator,
      onStatus: (message) => renderStatus(message),
    });
    activeDisplayedReleaseId = world.manifest.releaseId;
    activeWorldPackKey = `${world.manifest.releaseId}:${world.manifest.packId}`;
    worldContainer.dataset.worldReleaseId = world.manifest.releaseId;
    worldContainer.dataset.worldPackId = world.manifest.packId;
    worldContainer.dataset.worldSelection = activeWorldSelection.key;
    worldContainer.dataset.worldPersistence = activeWorldSelection.temporary
      ? "temporary"
      : "realm-save";
    if (!curatorReviewMode) {
      creatorButton.disabled = false;
      await refreshOfflinePackMetadata();
    }
    activateCuratorInspector();
    world.setMode(gameState.view.mode);
    renderWorldSummary(world.summary);
    worldContainer.dataset.worldState = "ready";
    const readyLabel = curatorReviewMode
      ? "Curator-review downtown + northwest pack ready"
      : activeWorldSelection.temporary
        ? "Generated downtown + northwest preview ready"
        : "Generated downtown pack ready";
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
  resetPlayerButton.addEventListener("click", () => {
    world?.resetPlayer();
    worldCanvas.focus({ preventScroll: true });
  });
  toggleVehicleButton.addEventListener("click", () => {
    world?.toggleVehicle();
    worldCanvas.focus({ preventScroll: true });
  });
}

enforceCuratorReviewBoundaries();
if (!curatorReviewMode) configureOfflinePack();
configureDevelopmentWorldSelection();
configureControlSettings();
if (!curatorReviewMode) configureBuildingCreator();
configureCuratorInspector();
configureVehicleTouchControls();
start();
registerOfflineShell();
