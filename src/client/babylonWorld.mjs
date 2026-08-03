import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera.js";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import { SceneLoaderFlags } from "@babylonjs/core/Loading/sceneLoaderFlags.js";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Scene } from "@babylonjs/core/scene.js";
import { createBabylonRenderTileStreamer } from "./babylonRenderTileStreamer.mjs";
import { createBabylonBuildingSamplePreview } from "./babylonBuildingSamplePreview.mjs";
import {
  createBabylonDevelopmentVisualPreview,
  fetchVerifiedDevelopmentVisualCatalogue,
} from "./babylonDevelopmentVisualPreview.mjs";
import {
  createBabylonCuratorVisualPreview,
  fetchVerifiedCuratorVisualCatalogue,
} from "./babylonCuratorVisualPreview.mjs";
import { createBabylonVehicleVisualFactory } from "./babylonVehicleVisuals.mjs";
import {
  babylonYawFromGridHeading,
  createWorldMovementSession,
  dispatchWorldMovement,
  isLocalPoseWalkable,
  movementCheckpoint,
  movementLocalPose,
  nearestNamedRoad,
} from "./worldMovement.mjs";
import {
  WORLD_VEHICLE_ARCHETYPES,
  activeWorldVehicle,
  createWorldVehicleFleetSession,
  dispatchWorldVehicleFleet,
  nearestWorldVehicle,
  vehicleFleetCheckpoint,
} from "./worldVehicleFleet.mjs";
import {
  mapPressedCodesToActions,
  validateControlSettings,
} from "./controlSettings.mjs";
import {
  OVERVIEW_NAVIGATION_DEFAULTS,
  clampOverviewState,
  createOverviewBounds,
  focusOverviewAtAnchor,
  groundAnchorFromRay,
  isOverviewDoubleTap,
  pinchOverviewZoomFactor,
  wheelOverviewZoomFactor,
  zoomOverviewTowardAnchor,
} from "./overviewNavigation.mjs";
import { resolveScooterDriveInput } from "./scooterInput.mjs";
import {
  createWorldProductCatalog,
  selectWorldTileProducts,
} from "./worldTileSelection.mjs";
import {
  describeWorldAsset,
  selectWorldAssetFromRay,
} from "./worldAssetSelection.mjs";
import { fetchVerifiedRequiredWorldArtifacts } from "./worldArtifactLoading.mjs";

const LABEL_EDGE_PADDING_PX = 12;
const ROAD_LABEL_HEIGHT_M = 1.35;
const PLACE_LABEL_HEIGHT_M = 4.5;
const EYE_HEIGHT_M = 1.68;
const POINTER_TURN_RADIANS_PER_PX = 0.006;
const POINTER_PITCH_RADIANS_PER_PX = 0.004;
const CHECKPOINT_INTERVAL_SECONDS = 0.25;
const SOLO_RIDER_ID = "solo-player-v1";
const MAX_RESIDENT_RENDER_TILES = 12;
const DEVELOPMENT_VISUAL_INSPECTION_RADIUS_M = 56;
const DEVELOPMENT_VISUAL_INSPECTION_ALPHA_RAD = -Math.PI / 4;
const DEVELOPMENT_VISUAL_INSPECTION_BETA_RAD = 1;

SceneLoaderFlags.ShowLoadingScreen = false;

function resolvedWorldManifestUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2_048) {
    throw new Error("The world manifest URL is invalid.");
  }
  let address;
  try {
    address = new URL(value, window.location.href);
  } catch {
    throw new Error("The world manifest URL is invalid.");
  }
  if (
    address.origin !== window.location.origin ||
    address.username ||
    address.password ||
    address.search ||
    address.hash ||
    !address.pathname.includes("/worlds/") ||
    !address.pathname.endsWith("/manifest.json")
  ) {
    throw new Error("The world manifest must be a same-origin pack manifest.");
  }
  return address.href;
}

function expectedWorldIdentifier(value, label) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 180 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  ) {
    throw new Error(`The expected world ${label} is invalid.`);
  }
  return value;
}

function catalogBounds(catalog) {
  return catalog.tiles.reduce(
    (bounds, tile) => ({
      crs: "EPSG:32649",
      minEastingM: Math.min(bounds.minEastingM, tile.bounds.minEastingM),
      minNorthingM: Math.min(bounds.minNorthingM, tile.bounds.minNorthingM),
      maxEastingM: Math.max(bounds.maxEastingM, tile.bounds.maxEastingM),
      maxNorthingM: Math.max(bounds.maxNorthingM, tile.bounds.maxNorthingM),
    }),
    {
      crs: "EPSG:32649",
      minEastingM: Number.POSITIVE_INFINITY,
      minNorthingM: Number.POSITIVE_INFINITY,
      maxEastingM: Number.NEGATIVE_INFINITY,
      maxNorthingM: Number.NEGATIVE_INFINITY,
    },
  );
}

function streamingEventDetail(snapshot) {
  return {
    schemaVersion: snapshot.schemaVersion,
    sequence: snapshot.sequence,
    generation: snapshot.generation,
    state: snapshot.state,
    residentCount: snapshot.residentCount,
    pendingCount: snapshot.pendingCount,
    activeLoadCount: snapshot.activeLoadCount,
    errorCount: snapshot.errorCount,
    lastError: snapshot.lastError,
    residentTileIds: [...snapshot.residentTileIds],
    activeLodIds: [...snapshot.activeLodIds],
  };
}

function distinctNames(features, kind) {
  return [
    ...new Set(
      features
        .filter((feature) => feature.kind === kind)
        .map((feature) => feature.properties.name)
        .filter(Boolean),
    ),
  ].sort((left, right) => left.localeCompare(right, "vi"));
}

function normalizedError(error) {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error) return new Error(error);
  try {
    return new Error(`World loader failed: ${JSON.stringify(error)}`);
  } catch {
    return new Error("World loader failed with an unknown error.");
  }
}

function sourceName(properties) {
  const canonical =
    typeof properties?.name === "string"
      ? properties.name.normalize("NFC").trim()
      : "";
  if (canonical) return { text: canonical, locale: "vi-VN" };
  const fallback =
    typeof properties?.nameEn === "string"
      ? properties.nameEn.normalize("NFC").trim()
      : "";
  return fallback ? { text: fallback, locale: "en" } : null;
}

function validLocalPoint(point) {
  return (
    point &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    Number.isFinite(point.z)
  );
}

function lineAnchors(points) {
  if (
    !Array.isArray(points) ||
    points.length < 2 ||
    !points.every(validLocalPoint)
  ) {
    return [];
  }
  const anchors = [];
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    if (length <= 0) continue;
    anchors.push({
      position: new Vector3(
        (start.x + end.x) / 2,
        ROAD_LABEL_HEIGHT_M,
        (start.z + end.z) / 2,
      ),
      tangent: new Vector3(
        (end.x - start.x) / length,
        0,
        (end.z - start.z) / length,
      ),
    });
  }
  return anchors;
}

function roadLabelCandidates(features) {
  const byName = new Map();
  for (const feature of features) {
    if (feature.kind !== "road") continue;
    const name = sourceName(feature.properties);
    const anchors = lineAnchors(feature.localGeometry).map((anchor) => ({
      ...anchor,
      featureId: feature.id,
    }));
    if (!name || anchors.length === 0) continue;
    const current = byName.get(name.text) ?? {
      kind: "road",
      name,
      anchors: [],
    };
    current.anchors.push(...anchors);
    byName.set(name.text, current);
  }
  return [...byName.values()]
    .map((candidate) => {
      candidate.anchors.sort(
        (left, right) =>
          left.position.x ** 2 +
          left.position.z ** 2 -
          (right.position.x ** 2 + right.position.z ** 2),
      );
      const primary = candidate.anchors[0];
      return {
        ...candidate,
        featureId: primary.featureId,
        position: primary.position,
        tangent: primary.tangent,
      };
    })
    .sort((left, right) => left.name.text.localeCompare(right.name.text, "vi"));
}

function placeLabelCandidates(features) {
  const priorityFor = (category) => {
    if (category === "amenity:fast_food") return 0;
    if (category === "amenity:cafe") return 1;
    if (category === "tourism:hotel") return 2;
    return 3;
  };
  return features
    .filter(({ kind }) => kind === "place")
    .map((feature) => {
      const name = sourceName(feature.properties);
      if (!name || !validLocalPoint(feature.localGeometry)) return null;
      return {
        featureId: feature.id,
        kind: "place",
        name,
        priority: priorityFor(feature.properties?.category),
        position: new Vector3(
          feature.localGeometry.x,
          PLACE_LABEL_HEIGHT_M,
          feature.localGeometry.z,
        ),
        tangent: null,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.name.text.localeCompare(right.name.text, "vi"));
}

function appendDirectoryItems(list, candidates) {
  if (!list) return;
  list.replaceChildren();
  const fragment = list.ownerDocument.createDocumentFragment();
  for (const candidate of candidates) {
    const item = list.ownerDocument.createElement("li");
    item.lang = candidate.name.locale;
    item.textContent = candidate.name.text;
    fragment.append(item);
  }
  list.append(fragment);
}

function createWorldLabels({
  canvas,
  camera: initialCamera,
  engine,
  scene,
  semantic,
  onPlaceSelected = () => {},
}) {
  const parent = canvas.parentElement;
  const document = canvas.ownerDocument;
  let layer = parent?.querySelector("[data-world-label-layer]");
  const ownsLayer = !layer;
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "world-label-layer";
    layer.dataset.worldLabelLayer = "";
    layer.setAttribute("aria-hidden", "true");
    parent?.append(layer);
  }
  layer.replaceChildren();

  const roadCandidates = roadLabelCandidates(semantic.features ?? []);
  const placeCandidates = placeLabelCandidates(semantic.features ?? []);
  appendDirectoryItems(
    document.querySelector("[data-world-street-directory]"),
    roadCandidates,
  );
  appendDirectoryItems(
    document.querySelector("[data-world-place-directory]"),
    placeCandidates,
  );

  const fragment = document.createDocumentFragment();
  const labels = [...roadCandidates, ...placeCandidates].map((candidate) => {
    const element = document.createElement(
      candidate.kind === "place" ? "button" : "span",
    );
    element.className = `world-label world-label--${candidate.kind}`;
    element.dataset.labelKind = candidate.kind;
    element.dataset.featureId = candidate.featureId;
    element.lang = candidate.name.locale;
    element.textContent = candidate.name.text;
    if (candidate.kind === "place") {
      element.type = "button";
      element.setAttribute(
        "aria-label",
        `Customize the mock building at ${candidate.name.text}`,
      );
      element.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onPlaceSelected(candidate.featureId);
      });
    } else {
      element.setAttribute("aria-hidden", "true");
    }
    element.hidden = true;
    fragment.append(element);
    return { ...candidate, element };
  });
  layer.append(fragment);

  let mode = "overview";
  let camera = initialCamera;

  function projectPosition(position, viewport, transform) {
    const projected = Vector3.Project(
      position,
      Matrix.IdentityReadOnly,
      transform,
      viewport,
    );
    const renderWidth = engine.getRenderWidth();
    const renderHeight = engine.getRenderHeight();
    if (renderWidth <= 0 || renderHeight <= 0) return null;
    return {
      x: projected.x * (canvas.clientWidth / renderWidth),
      y: projected.y * (canvas.clientHeight / renderHeight),
      depth: projected.z,
    };
  }

  function hideLabel(label, reason) {
    if (!label.element.hidden) label.element.hidden = true;
    label.element.dataset.hiddenReason = reason;
  }

  function update() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) {
      labels.forEach((label) => hideLabel(label, "empty-viewport"));
      return;
    }
    const viewport = camera.viewport.toGlobal(
      engine.getRenderWidth(),
      engine.getRenderHeight(),
    );
    const transform = scene.getTransformMatrix();
    const cameraPosition = camera.globalPosition ?? camera.position;
    const forward = camera.getTarget().subtract(cameraPosition).normalize();
    const visible = [];

    for (const label of labels) {
      const anchors = label.anchors ?? [label];
      const projections = [];
      let hasAnchorInFront = false;
      for (const anchor of anchors) {
        const toLabel = anchor.position.subtract(cameraPosition);
        if (Vector3.Dot(toLabel, forward) <= 0) continue;
        hasAnchorInFront = true;
        const screen = projectPosition(anchor.position, viewport, transform);
        if (
          !screen ||
          screen.depth <= 0 ||
          screen.depth >= 1 ||
          screen.x < LABEL_EDGE_PADDING_PX ||
          screen.x > width - LABEL_EDGE_PADDING_PX ||
          screen.y < LABEL_EDGE_PADDING_PX ||
          screen.y > height - LABEL_EDGE_PADDING_PX
        ) {
          continue;
        }
        projections.push({
          ...anchor,
          screen,
          distanceSquared: Vector3.DistanceSquared(
            cameraPosition,
            anchor.position,
          ),
          centerDistanceSquared:
            (screen.x - width / 2) ** 2 + (screen.y - height / 2) ** 2,
        });
      }
      if (projections.length === 0) {
        hideLabel(label, hasAnchorInFront ? "offscreen" : "behind-camera");
        continue;
      }
      projections.sort((left, right) =>
        mode === "street"
          ? left.distanceSquared - right.distanceSquared
          : left.centerDistanceSquared - right.centerDistanceSquared,
      );
      visible.push({
        ...label,
        projections,
        distanceSquared: projections[0].distanceSquared,
      });
    }

    visible.sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === "road" ? -1 : 1;
      if (mode === "street") {
        return left.distanceSquared - right.distanceSquared;
      }
      return (
        (left.priority ?? 0) - (right.priority ?? 0) ||
        left.projections[0].centerDistanceSquared -
          right.projections[0].centerDistanceSquared ||
        left.name.text.localeCompare(right.name.text, "vi")
      );
    });

    const compact = width < 520;
    const maxPlaces = compact ? (mode === "street" ? 4 : 6) : 12;
    const occupied = [];
    let shownPlaces = 0;
    for (const label of visible) {
      if (label.kind === "place" && shownPlaces >= maxPlaces) {
        hideLabel(label, "place-limit");
        continue;
      }
      const estimatedWidth = Math.min(
        compact ? 150 : 210,
        28 + [...label.name.text].length * (label.kind === "road" ? 8 : 7),
      );
      const estimatedHeight = label.kind === "road" ? 30 : 27;
      const offsets =
        label.kind === "place"
          ? [
              [0, 0],
              [0, -34],
              [0, 34],
              [-82, 0],
              [82, 0],
              [-82, -34],
              [82, -34],
              [-82, 34],
              [82, 34],
            ]
          : [[0, 0]];
      const selected = label.projections
        .flatMap((projection) =>
          offsets.map(([offsetX, offsetY]) => {
            const displayX = Math.max(
              estimatedWidth / 2 + LABEL_EDGE_PADDING_PX,
              Math.min(
                width - estimatedWidth / 2 - LABEL_EDGE_PADDING_PX,
                projection.screen.x + offsetX,
              ),
            );
            const displayY = Math.max(
              estimatedHeight / 2 + LABEL_EDGE_PADDING_PX,
              Math.min(
                height - estimatedHeight / 2 - LABEL_EDGE_PADDING_PX,
                projection.screen.y + offsetY,
              ),
            );
            return {
              ...projection,
              displayX,
              displayY,
              box: {
                left: displayX - estimatedWidth / 2 - 5,
                right: displayX + estimatedWidth / 2 + 5,
                top: displayY - estimatedHeight / 2 - 4,
                bottom: displayY + estimatedHeight / 2 + 4,
              },
            };
          }),
        )
        .find(({ box }) =>
          occupied.every(
            (other) =>
              box.left >= other.right ||
              box.right <= other.left ||
              box.top >= other.bottom ||
              box.bottom <= other.top,
          ),
        );
      if (!selected) {
        hideLabel(label, "collision");
        continue;
      }

      let angle = 0;
      if (mode === "overview" && selected.tangent) {
        const tangentPoint = selected.position.add(selected.tangent.scale(8));
        const projectedTangent = projectPosition(
          tangentPoint,
          viewport,
          transform,
        );
        if (projectedTangent) {
          angle =
            (Math.atan2(
              projectedTangent.y - selected.screen.y,
              projectedTangent.x - selected.screen.x,
            ) *
              180) /
            Math.PI;
          if (angle > 90) angle -= 180;
          if (angle < -90) angle += 180;
        }
      }
      label.element.dataset.featureId = selected.featureId ?? label.featureId;
      label.element.style.transform = `translate3d(${Math.round(selected.displayX)}px, ${Math.round(selected.displayY)}px, 0) translate(-50%, -50%) rotate(${angle.toFixed(1)}deg)`;
      delete label.element.dataset.hiddenReason;
      label.element.hidden = false;
      occupied.push(selected.box);
      if (label.kind === "place") shownPlaces += 1;
    }
  }

  return {
    setCamera(nextCamera) {
      camera = nextCamera;
      update();
    },
    setMode(nextMode) {
      mode = nextMode;
      layer.dataset.cameraMode = nextMode;
      update();
    },
    update,
    dispose() {
      if (ownsLayer) layer.remove();
      else layer.replaceChildren();
      document
        .querySelector("[data-world-street-directory]")
        ?.replaceChildren();
      document.querySelector("[data-world-place-directory]")?.replaceChildren();
    },
  };
}

export async function createBabylonWorld({
  canvas,
  controls,
  manifestUrl,
  expectedReleaseId,
  expectedPackId,
  enableCuratorVisualPreview = false,
  initialCheckpoint = null,
  initialVehicleFleetCheckpoint = null,
  onPlayerCheckpoint = () => {},
  onExplorationCheckpoint = () => {},
  onPlayerLocation = () => {},
  onTransportChange = () => {},
  onAssetSelected = () => {},
  onModeRequest = () => {},
  onStatus = () => {},
}) {
  const validatedControls = validateControlSettings(controls);
  if (!validatedControls.ok) {
    throw new Error("Street controls are invalid.");
  }
  const activeManifestUrl = resolvedWorldManifestUrl(manifestUrl);
  const activeReleaseId = expectedWorldIdentifier(
    expectedReleaseId,
    "release ID",
  );
  const activePackId = expectedWorldIdentifier(expectedPackId, "pack ID");
  if (typeof enableCuratorVisualPreview !== "boolean") {
    throw new Error("The curator-preview capability flag is invalid.");
  }
  let activeControls = validatedControls.settings;
  const engine = new Engine(canvas, true, {
    antialias: true,
    preserveDrawingBuffer: false,
    stencil: true,
  });
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0.69, 0.84, 0.9, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(0.69, 0.84, 0.9);
  scene.fogStart = 900;
  scene.fogEnd = 1_400;
  scene.imageProcessingConfiguration.contrast = 1.08;
  scene.imageProcessingConfiguration.exposure = 1.04;

  const overviewCamera = new ArcRotateCamera(
    "overview-camera",
    -Math.PI / 2,
    0.18,
    560,
    new Vector3(0, 0, 0),
    scene,
  );
  overviewCamera.lowerRadiusLimit = OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM;
  overviewCamera.upperRadiusLimit = OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM;
  overviewCamera.lowerBetaLimit = 0.04;
  overviewCamera.upperBetaLimit = Math.PI / 2.05;
  overviewCamera.panningSensibility = 80;
  overviewCamera.fov = 0.8;
  overviewCamera.useInputToRestoreState = false;
  overviewCamera.inputs.removeByType("ArcRotateCameraMouseWheelInput");
  const overviewPointerInput = overviewCamera.inputs.attached.pointers;
  if (overviewPointerInput) {
    overviewPointerInput.pinchZoom = false;
    overviewPointerInput.multiTouchPanning = false;
    overviewPointerInput.multiTouchPanAndZoom = false;
  }

  const streetCamera = new UniversalCamera(
    "street-camera",
    new Vector3(0, EYE_HEIGHT_M, 0),
    scene,
  );
  streetCamera.minZ = 0.05;
  streetCamera.maxZ = 1_200;
  streetCamera.inertia = 0;
  scene.activeCamera = overviewCamera;

  const ambientLight = new HemisphericLight(
    "nha-trang-skylight",
    new Vector3(0.25, 1, -0.35),
    scene,
  );
  ambientLight.intensity = 0.92;
  ambientLight.groundColor = new Color3(0.34, 0.4, 0.36);
  const sunlight = new DirectionalLight(
    "nha-trang-sunlight",
    new Vector3(-0.35, -1, 0.28),
    scene,
  );
  sunlight.intensity = 1.35;
  sunlight.diffuse = new Color3(1, 0.94, 0.82);

  let manifest;
  let semantic;
  let navigation;
  let collision;
  let tileIndex;
  let productCatalog;
  let renderCatalogBounds;
  let renderTiles;
  let renderSelectionSignature = "";
  let renderSelectionSequence = 0;
  let movementSession;
  let vehicleFleetSession;
  let vehicleVisualFactory;
  let worldLabels;
  let buildingSamplePreview = null;
  let developmentVisualPreview = null;
  let developmentVisualLoadError = null;
  let curatorVisualPreview = null;
  let curatorVisualLoadError = null;

  function publishStreamingSnapshot(snapshot) {
    canvas.dataset.worldStreamingState = snapshot.state;
    canvas.dataset.worldStreamingGeneration = String(snapshot.generation);
    canvas.dataset.worldStreamingResidentCount = String(snapshot.residentCount);
    canvas.dataset.worldStreamingPendingCount = String(snapshot.pendingCount);
    canvas.dataset.worldStreamingErrorCount = String(snapshot.errorCount);
    canvas.dataset.worldStreamingTileIds = snapshot.residentTileIds.join(",");
    canvas.dataset.worldStreamingActiveLod = snapshot.activeLodIds.join(",");
    if (snapshot.lastError) {
      canvas.dataset.worldStreamingLastError = snapshot.lastError.message;
    } else {
      delete canvas.dataset.worldStreamingLastError;
    }
    canvas.dispatchEvent(
      new CustomEvent("vincity:world-streaming-change", {
        bubbles: true,
        detail: streamingEventDetail(snapshot),
      }),
    );
  }

  function publishDevelopmentVisualSnapshot(snapshot) {
    canvas.dataset.developmentVisualState = snapshot.state;
    canvas.dataset.developmentVisualActiveFeatureId =
      snapshot.activeFeatureId || "";
    canvas.dataset.developmentVisualActiveVisualId =
      snapshot.activeVisualId || "";
    canvas.dataset.developmentVisualAvailableFeatureIds =
      snapshot.availableFeatureIds.join(",");
    canvas.dataset.developmentVisualErrorCount = String(snapshot.errorCount);
    if (snapshot.lastError) {
      canvas.dataset.developmentVisualLastError = snapshot.lastError.message;
    } else {
      delete canvas.dataset.developmentVisualLastError;
    }
    canvas.dispatchEvent(
      new CustomEvent("vincity:development-visual-change", {
        bubbles: true,
        detail: {
          schemaVersion: snapshot.schemaVersion,
          sequence: snapshot.sequence,
          state: snapshot.state,
          availableFeatureIds: [...snapshot.availableFeatureIds],
          activeFeatureId: snapshot.activeFeatureId,
          activeVisualId: snapshot.activeVisualId,
          pendingFeatureId: snapshot.pendingFeatureId,
          errorCount: snapshot.errorCount,
          lastError: snapshot.lastError,
        },
      }),
    );
  }

  function publishCuratorVisualSnapshot(snapshot) {
    canvas.dataset.curatorVisualState = snapshot.state;
    canvas.dataset.curatorVisualActiveFeatureId =
      snapshot.activeFeatureId || "";
    canvas.dataset.curatorVisualActiveVisualId = snapshot.activeVisualId || "";
    canvas.dataset.curatorVisualAvailableFeatureIds =
      snapshot.availableFeatureIds.join(",");
    canvas.dataset.curatorVisualErrorCount = String(snapshot.errorCount);
    if (snapshot.lastError) {
      canvas.dataset.curatorVisualLastError = snapshot.lastError.message;
    } else {
      delete canvas.dataset.curatorVisualLastError;
    }
    canvas.dispatchEvent(
      new CustomEvent("vincity:curator-visual-change", {
        bubbles: true,
        detail: {
          schemaVersion: snapshot.schemaVersion,
          sequence: snapshot.sequence,
          state: snapshot.state,
          availableFeatureIds: [...snapshot.availableFeatureIds],
          activeFeatureId: snapshot.activeFeatureId,
          activeVisualId: snapshot.activeVisualId,
          pendingFeatureId: snapshot.pendingFeatureId,
          errorCount: snapshot.errorCount,
          lastError: snapshot.lastError,
        },
      }),
    );
  }

  try {
    onStatus("Loading the selected generated world pack…");
    const manifestResponse = await fetch(activeManifestUrl, {
      cache: "no-cache",
    });
    if (!manifestResponse.ok) {
      throw new Error(
        `World pack manifest returned ${manifestResponse.status}.`,
      );
    }
    manifest = await manifestResponse.json();
    if (
      manifest.releaseId !== activeReleaseId ||
      manifest.packId !== activePackId
    ) {
      throw new Error(
        `World pack ${manifest.releaseId || "unknown"}:${manifest.packId || "unknown"} does not match the selected preview ${activeReleaseId}:${activePackId}.`,
      );
    }
    const requiredWorldArtifacts = await fetchVerifiedRequiredWorldArtifacts({
      manifest,
      manifestUrl: activeManifestUrl,
      baseUrl: window.location.href,
      fetchImpl: (...arguments_) => fetch(...arguments_),
      cryptoImpl: window.crypto,
    });
    const semanticBytes = requiredWorldArtifacts["semantic-scene"];
    const navigationBytes = requiredWorldArtifacts["navigation-preview"];
    const collisionBytes = requiredWorldArtifacts.collision;
    const tileIndexBytes = requiredWorldArtifacts["world-tile-index"];
    semantic = JSON.parse(new TextDecoder().decode(semanticBytes));
    navigation = JSON.parse(new TextDecoder().decode(navigationBytes));
    collision = JSON.parse(new TextDecoder().decode(collisionBytes));
    tileIndex = JSON.parse(new TextDecoder().decode(tileIndexBytes));
    if (manifest.developmentVisualPreview) {
      try {
        const developmentVisualCatalogue =
          await fetchVerifiedDevelopmentVisualCatalogue({
            manifest,
            manifestUrl: activeManifestUrl,
            semantic,
          });
        developmentVisualPreview = createBabylonDevelopmentVisualPreview({
          scene,
          manifest,
          manifestUrl: activeManifestUrl,
          catalogue: developmentVisualCatalogue,
          semantic,
          onChange: publishDevelopmentVisualSnapshot,
        });
        publishDevelopmentVisualSnapshot(
          developmentVisualPreview.getSnapshot(),
        );
      } catch (caught) {
        developmentVisualLoadError = normalizedError(caught);
        console.error(
          "Vincity ignored an invalid development-visual preview.",
          developmentVisualLoadError,
        );
        canvas.dataset.developmentVisualState = "error";
        canvas.dataset.developmentVisualErrorCount = "1";
        canvas.dataset.developmentVisualLastError =
          developmentVisualLoadError.message;
      }
    } else {
      canvas.dataset.developmentVisualState = "unavailable";
      canvas.dataset.developmentVisualErrorCount = "0";
    }
    if (enableCuratorVisualPreview) {
      if (!manifest.curatorVisualPreview) {
        curatorVisualLoadError = new Error(
          "The curator-review world is missing its required visual-preview declaration.",
        );
        canvas.dataset.curatorVisualState = "error";
        canvas.dataset.curatorVisualErrorCount = "1";
        canvas.dataset.curatorVisualLastError = curatorVisualLoadError.message;
        throw curatorVisualLoadError;
      }
      try {
        const curatorVisualCatalogue =
          await fetchVerifiedCuratorVisualCatalogue({
            manifest,
            manifestUrl: activeManifestUrl,
            semantic,
          });
        curatorVisualPreview = createBabylonCuratorVisualPreview({
          scene,
          manifest,
          manifestUrl: activeManifestUrl,
          catalogue: curatorVisualCatalogue,
          semantic,
          onChange: publishCuratorVisualSnapshot,
        });
        publishCuratorVisualSnapshot(curatorVisualPreview.getSnapshot());
      } catch (caught) {
        curatorVisualLoadError = normalizedError(caught);
        console.error(
          "Vincity rejected an invalid curator-review visual preview.",
          curatorVisualLoadError,
        );
        canvas.dataset.curatorVisualState = "error";
        canvas.dataset.curatorVisualErrorCount = "1";
        canvas.dataset.curatorVisualLastError = curatorVisualLoadError.message;
        throw curatorVisualLoadError;
      }
    } else {
      canvas.dataset.curatorVisualState = "unavailable";
      canvas.dataset.curatorVisualErrorCount = "0";
    }
    if (
      tileIndex.schemaVersion !== 2 ||
      tileIndex.productKind !== "world-tile-index" ||
      tileIndex.seamValidation?.status !== "pass"
    ) {
      throw new Error("Downtown tile and pedestrian portal validation failed.");
    }
    productCatalog = createWorldProductCatalog({ manifest, tileIndex });
    renderCatalogBounds = catalogBounds(productCatalog);
    movementSession = createWorldMovementSession({
      manifest,
      navigation,
      collision,
      checkpoint: initialCheckpoint,
    });
    vehicleFleetSession = createWorldVehicleFleetSession({
      manifest,
      navigation,
      collision,
      checkpoint: initialVehicleFleetCheckpoint,
      riderId: SOLO_RIDER_ID,
    });
    renderTiles = createBabylonRenderTileStreamer({
      scene,
      manifest,
      manifestUrl: activeManifestUrl,
      maxConcurrent: 3,
      maxResident: MAX_RESIDENT_RENDER_TILES,
      onChange: publishStreamingSnapshot,
    });
    const initialSelection = selectWorldTileProducts({
      catalog: productCatalog,
      view: {
        mode: "overview",
        focus: movementSession.state.position,
        bounds: renderCatalogBounds,
      },
    });
    const initialProducts = initialSelection.desired.slice(
      0,
      MAX_RESIDENT_RENDER_TILES,
    );
    if (initialProducts.length === 0) {
      throw new Error("Downtown preview has no render tiles at the spawn.");
    }
    renderSelectionSignature = initialProducts
      .map(({ residencyKey }) => residencyKey)
      .join("|");
    canvas.dataset.worldStreamingMode = "overview";
    canvas.dataset.worldStreamingFocusTileId =
      initialSelection.focusTileId || "outside-release";
    canvas.dataset.worldStreamingSkippedCount = String(
      initialSelection.desired.length - initialProducts.length,
    );
    const initialStreaming =
      await renderTiles.setDesiredProducts(initialProducts);
    if (initialStreaming.residentCount === 0) {
      throw new Error(
        initialStreaming.lastError?.message ||
          "No verified downtown render tile could be loaded.",
      );
    }
    vehicleVisualFactory = createBabylonVehicleVisualFactory(scene);
    for (const vehicle of vehicleFleetSession.state.vehicles) {
      const visualProfile = WORLD_VEHICLE_ARCHETYPES[vehicle.archetypeId];
      vehicleVisualFactory.create({
        vehicleId: vehicle.vehicleId,
        kind: visualProfile.visualKind,
        variant: visualProfile.visualVariant,
      });
    }
    worldLabels = createWorldLabels({
      canvas,
      camera: overviewCamera,
      engine,
      scene,
      semantic,
      onPlaceSelected: (featureId) => {
        const selected = describeWorldAsset(semantic.features, featureId);
        if (selected) publishAssetDescriptor(selected);
      },
    });
    buildingSamplePreview = createBabylonBuildingSamplePreview({
      scene,
      semantic,
    });
    canvas.dataset.worldReleaseId = manifest.releaseId;
    canvas.dataset.worldPackId = manifest.packId;
  } catch (caught) {
    const error = normalizedError(caught);
    console.error("Vincity could not load the verified world pack.", error);
    vehicleVisualFactory?.dispose();
    buildingSamplePreview?.dispose();
    developmentVisualPreview?.dispose();
    curatorVisualPreview?.dispose();
    renderTiles?.dispose();
    scene.dispose();
    engine.dispose();
    throw error;
  }

  let mode = "overview";
  let transport =
    activeWorldVehicle(vehicleFleetSession)?.archetypeId || "walking";
  let selectedVehicleId = null;
  let streetPitch = 0;
  let pointerId = null;
  let previousPointer = null;
  let pendingPointerTurnRad = 0;
  const overviewBounds = createOverviewBounds(tileIndex);
  const overviewTouchPointers = new Map();
  const overviewSuppressedTapPointers = new Set();
  const overviewIdentityMatrix = Matrix.Identity();
  let overviewPinchDistancePx = null;
  let overviewLastTap = null;
  let overviewNativeDoubleClickSuppressedUntilMs = 0;
  let overviewInteractionSequence = 0;
  let selectionGesture = null;
  let pendingSelectionTimer = null;
  let fixedStepAccumulator = 0;
  let checkpointAccumulator = 0;
  let checkpointDirty = false;
  let reverseBrakeNeedsRelease = false;
  const pressedKeys = new Set();
  const pressedTouchActions = new Set();

  function notify(callback, value, label) {
    try {
      callback(value);
    } catch (error) {
      console.error(`Vincity ${label} callback failed.`, error);
    }
  }

  function clearPendingSelection() {
    if (pendingSelectionTimer !== null) {
      window.clearTimeout(pendingSelectionTimer);
      pendingSelectionTimer = null;
    }
  }

  function screenRay(clientX, clientY) {
    const rectangle = canvas.getBoundingClientRect();
    if (
      rectangle.width <= 0 ||
      rectangle.height <= 0 ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY)
    ) {
      return null;
    }
    const x =
      (Math.max(0, Math.min(rectangle.width, clientX - rectangle.left)) /
        rectangle.width) *
      engine.getRenderWidth();
    const y =
      (Math.max(0, Math.min(rectangle.height, clientY - rectangle.top)) /
        rectangle.height) *
      engine.getRenderHeight();
    const ray = scene.createPickingRay(
      x,
      y,
      overviewIdentityMatrix,
      scene.activeCamera,
      false,
    );
    return {
      origin: { x: ray.origin.x, y: ray.origin.y, z: ray.origin.z },
      direction: {
        x: ray.direction.x,
        y: ray.direction.y,
        z: ray.direction.z,
      },
    };
  }

  function selectVehicleAt(clientX, clientY) {
    const rectangle = canvas.getBoundingClientRect();
    if (
      rectangle.width <= 0 ||
      rectangle.height <= 0 ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY)
    ) {
      return false;
    }
    const x =
      (Math.max(0, Math.min(rectangle.width, clientX - rectangle.left)) /
        rectangle.width) *
      engine.getRenderWidth();
    const y =
      (Math.max(0, Math.min(rectangle.height, clientY - rectangle.top)) /
        rectangle.height) *
      engine.getRenderHeight();
    const result = scene.pick(
      x,
      y,
      (mesh) => Boolean(mesh.metadata?.vincityVehiclePickProxy),
      false,
      scene.activeCamera,
    );
    const metadata = result?.pickedMesh?.metadata?.vincityVehiclePickProxy;
    if (!result?.hit || !metadata?.vehicleId) {
      if (selectedVehicleId) {
        clearVehicleSelection();
        syncVehicleVisuals();
        updatePlayerReadout();
      }
      return false;
    }
    selectedVehicleId = metadata.vehicleId;
    canvas.dataset.selectedVehicleId = selectedVehicleId;
    syncVehicleVisuals();
    updatePlayerReadout();
    return true;
  }

  function publishBuildingSampleSnapshot(snapshot) {
    canvas.dataset.creatorSelectedBuildingId = snapshot.selectedFeatureId || "";
    canvas.dataset.creatorActiveSampleId = snapshot.activeSampleId || "";
    canvas.dispatchEvent(
      new CustomEvent("vincity:building-sample-change", {
        bubbles: true,
        detail: { ...snapshot },
      }),
    );
  }

  function publishAssetDescriptor(selected) {
    if (selected.targetKind !== "building" || !selected.targetFeatureId) {
      notify(
        onStatus,
        "Choose a building or a mapped place inside a building to customize it.",
        "status",
      );
      return;
    }
    canvas.dataset.selectedWorldAssetId = selected.featureId;
    canvas.dataset.selectedBuildingFeatureId = selected.targetFeatureId;
    const sampleSnapshot = buildingSamplePreview?.selectFeature(
      selected.targetFeatureId,
    );
    if (sampleSnapshot) publishBuildingSampleSnapshot(sampleSnapshot);
    notify(onAssetSelected, selected, "asset selection");
    canvas.dispatchEvent(
      new CustomEvent("vincity:asset-selected", {
        bubbles: true,
        detail: selected,
      }),
    );
  }

  function publishAssetSelection(clientX, clientY) {
    pendingSelectionTimer = null;
    const ray = screenRay(clientX, clientY);
    const selected = selectWorldAssetFromRay(semantic.features, ray, {
      pointRadiusM:
        mode === "overview"
          ? Math.max(4, Math.min(18, overviewCamera.radius * 0.025))
          : 3,
    });
    if (selected) publishAssetDescriptor(selected);
  }

  function scheduleAssetSelection(event, delayMs) {
    clearPendingSelection();
    const { clientX, clientY } = event;
    pendingSelectionTimer = window.setTimeout(
      () => publishAssetSelection(clientX, clientY),
      delayMs,
    );
  }

  function canonicalOverviewFocus() {
    const target = overviewCamera.getTarget();
    return {
      crs: "EPSG:32649",
      eastingM: manifest.coordinateSystem.origin.eastingM + target.x,
      northingM: manifest.coordinateSystem.origin.northingM - target.z,
    };
  }

  function overviewRenderBounds(focus) {
    const aspect = Math.max(
      1,
      engine.getRenderWidth() / Math.max(1, engine.getRenderHeight()),
    );
    const projectedHalfHeightM =
      overviewCamera.radius * Math.tan(overviewCamera.fov / 2) * 1.5;
    const minimumHalfExtentM = productCatalog.grid.tileSizeM * 0.75;
    const halfHeightM = Math.max(minimumHalfExtentM, projectedHalfHeightM);
    const halfWidthM = Math.max(minimumHalfExtentM, halfHeightM * aspect);
    return {
      crs: "EPSG:32649",
      minEastingM: focus.eastingM - halfWidthM,
      minNorthingM: focus.northingM - halfHeightM,
      maxEastingM: focus.eastingM + halfWidthM,
      maxNorthingM: focus.northingM + halfHeightM,
    };
  }

  function scheduleRenderSelection(nextMode, focus, reason) {
    const activeResidencyKeys = renderTiles
      .getSnapshot()
      .residentProducts.map(({ residencyKey }) => residencyKey);
    const overviewBounds =
      nextMode === "overview" ? overviewRenderBounds(focus) : null;
    const selection = selectWorldTileProducts({
      catalog: productCatalog,
      view:
        nextMode === "street"
          ? { mode: "street", focus }
          : {
              mode: "overview",
              focus,
              bounds: overviewBounds,
            },
      activeResidencyKeys,
    });
    canvas.dataset.worldStreamingMode = nextMode;
    canvas.dataset.worldStreamingFocusTileId =
      selection.focusTileId || "outside-release";
    canvas.dataset.worldStreamingSelectionReason = reason;
    if (overviewBounds) {
      canvas.dataset.worldStreamingMinEastingM =
        overviewBounds.minEastingM.toFixed(2);
      canvas.dataset.worldStreamingMinNorthingM =
        overviewBounds.minNorthingM.toFixed(2);
      canvas.dataset.worldStreamingMaxEastingM =
        overviewBounds.maxEastingM.toFixed(2);
      canvas.dataset.worldStreamingMaxNorthingM =
        overviewBounds.maxNorthingM.toFixed(2);
    } else {
      delete canvas.dataset.worldStreamingMinEastingM;
      delete canvas.dataset.worldStreamingMinNorthingM;
      delete canvas.dataset.worldStreamingMaxEastingM;
      delete canvas.dataset.worldStreamingMaxNorthingM;
    }
    const desiredProducts = selection.desired.slice(
      0,
      MAX_RESIDENT_RENDER_TILES,
    );
    canvas.dataset.worldStreamingSkippedCount = String(
      selection.desired.length - desiredProducts.length,
    );
    if (desiredProducts.length === 0) {
      const outsideSignature = `${nextMode}:outside-release`;
      if (renderSelectionSignature !== outsideSignature) {
        renderSelectionSignature = outsideSignature;
        notify(
          onStatus,
          "You reached the edge of this preview; the last verified tiles remain visible.",
          "status",
        );
      }
      return;
    }
    const signature = desiredProducts
      .map(({ residencyKey }) => residencyKey)
      .join("|");
    if (signature === renderSelectionSignature) return;
    renderSelectionSignature = signature;
    renderSelectionSequence += 1;
    const selectionSequence = renderSelectionSequence;
    canvas.dataset.worldStreamingSelectionSequence = String(selectionSequence);
    void renderTiles
      .setDesiredProducts(desiredProducts)
      .then((snapshot) => {
        if (
          selectionSequence === renderSelectionSequence &&
          snapshot.state === "degraded"
        ) {
          notify(
            onStatus,
            `A nearby tile is unavailable; keeping verified geometry visible. ${snapshot.lastError?.message || ""}`.trim(),
            "status",
          );
        }
      })
      .catch((caught) => {
        const error = normalizedError(caught);
        console.error("Vincity render-tile selection failed.", error);
        if (selectionSequence === renderSelectionSequence) {
          notify(
            onStatus,
            `World streaming warning: ${error.message}`,
            "status",
          );
        }
      });
  }

  function overviewState() {
    const target = overviewCamera.getTarget();
    return {
      target: { x: target.x, z: target.z },
      radiusM: overviewCamera.radius,
    };
  }

  function syncOverviewData() {
    const state = overviewState();
    canvas.dataset.overviewTargetXM = state.target.x.toFixed(2);
    canvas.dataset.overviewTargetZM = state.target.z.toFixed(2);
    canvas.dataset.overviewRadiusM = state.radiusM.toFixed(2);
    canvas.dataset.overviewAlphaRad = overviewCamera.alpha.toFixed(5);
    canvas.dataset.overviewBetaRad = overviewCamera.beta.toFixed(5);
  }

  function emitOverviewCameraChange(interaction, anchor) {
    overviewInteractionSequence += 1;
    syncOverviewData();
    canvas.dataset.overviewInteraction = interaction;
    canvas.dataset.overviewGesture = interaction;
    canvas.dataset.overviewInteractionSequence = String(
      overviewInteractionSequence,
    );
    canvas.dataset.overviewAnchorXM = anchor.x.toFixed(2);
    canvas.dataset.overviewAnchorZM = anchor.z.toFixed(2);
    canvas.dispatchEvent(
      new CustomEvent("vincity:overview-camera-change", {
        bubbles: true,
        detail: {
          schemaVersion: 1,
          sequence: overviewInteractionSequence,
          interaction,
          target: overviewState().target,
          radiusM: overviewCamera.radius,
          alphaRad: overviewCamera.alpha,
          betaRad: overviewCamera.beta,
          anchor: { x: anchor.x, z: anchor.z },
        },
      }),
    );
    scheduleRenderSelection("overview", canonicalOverviewFocus(), interaction);
  }

  function applyOverviewState(nextState, interaction = null, anchor = null) {
    overviewCamera.inertialRadiusOffset = 0;
    overviewCamera.inertialPanningX = 0;
    overviewCamera.inertialPanningY = 0;
    // Moving the anchor must translate the orbit without rebuilding its angles.
    overviewCamera.setTarget(
      new Vector3(nextState.target.x, 0, nextState.target.z),
      false,
      false,
      true,
    );
    overviewCamera.radius = nextState.radiusM;
    syncOverviewData();
    if (interaction && anchor) {
      emitOverviewCameraChange(interaction, anchor);
    }
  }

  function constrainOverviewCamera() {
    const current = overviewState();
    const constrained = clampOverviewState({
      ...current,
      bounds: overviewBounds,
      minRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM,
      maxRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM,
    });
    if (
      Math.abs(constrained.target.x - current.target.x) > 1e-6 ||
      Math.abs(constrained.target.z - current.target.z) > 1e-6 ||
      Math.abs(constrained.radiusM - current.radiusM) > 1e-6 ||
      Math.abs(overviewCamera.getTarget().y) > 1e-6
    ) {
      applyOverviewState(constrained);
    }
    return constrained;
  }

  function overviewGroundAnchor(clientX, clientY) {
    const rectangle = canvas.getBoundingClientRect();
    if (
      rectangle.width <= 0 ||
      rectangle.height <= 0 ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY)
    ) {
      return constrainOverviewCamera().target;
    }
    const renderWidth = engine.getRenderWidth();
    const renderHeight = engine.getRenderHeight();
    const screenX =
      (Math.max(0, Math.min(rectangle.width, clientX - rectangle.left)) /
        rectangle.width) *
      renderWidth;
    const screenY =
      (Math.max(0, Math.min(rectangle.height, clientY - rectangle.top)) /
        rectangle.height) *
      renderHeight;
    const view = overviewCamera.getViewMatrix(true);
    const projection = overviewCamera.getProjectionMatrix(true);
    const near = Vector3.Unproject(
      new Vector3(screenX, screenY, 0),
      renderWidth,
      renderHeight,
      overviewIdentityMatrix,
      view,
      projection,
    );
    const far = Vector3.Unproject(
      new Vector3(screenX, screenY, 1),
      renderWidth,
      renderHeight,
      overviewIdentityMatrix,
      view,
      projection,
    );
    const direction = far.subtract(near);
    return groundAnchorFromRay({
      origin: { x: near.x, y: near.y, z: near.z },
      direction: { x: direction.x, y: direction.y, z: direction.z },
      fallbackDistanceM:
        overviewCamera.radius *
        OVERVIEW_NAVIGATION_DEFAULTS.groundRayFallbackRadiusFactor,
      bounds: overviewBounds,
    });
  }

  function zoomOverviewAt(clientX, clientY, zoomFactor, interaction) {
    const anchor = overviewGroundAnchor(clientX, clientY);
    const nextState = zoomOverviewTowardAnchor({
      ...overviewState(),
      anchor,
      zoomFactor,
      bounds: overviewBounds,
      minRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM,
      maxRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM,
    });
    applyOverviewState(nextState, interaction, anchor);
  }

  function focusOverviewAt(clientX, clientY, interaction) {
    const anchor = overviewGroundAnchor(clientX, clientY);
    const nextState = focusOverviewAtAnchor({
      radiusM: overviewCamera.radius,
      anchor,
      zoomFactor: OVERVIEW_NAVIGATION_DEFAULTS.doubleFocusZoomFactor,
      bounds: overviewBounds,
      minRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM,
      maxRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM,
    });
    applyOverviewState(nextState, interaction, anchor);
  }

  function overviewWheel(event) {
    if (mode !== "overview") return;
    event.preventDefault();
    zoomOverviewAt(
      event.clientX,
      event.clientY,
      wheelOverviewZoomFactor(
        event.deltaY,
        event.deltaMode,
        canvas.clientHeight || 800,
      ),
      event.ctrlKey ? "pinch" : "wheel",
    );
  }

  function overviewDoubleClick(event) {
    if (mode !== "overview" || event.button !== 0) return;
    event.preventDefault();
    clearPendingSelection();
    if (event.timeStamp <= overviewNativeDoubleClickSuppressedUntilMs) return;
    focusOverviewAt(event.clientX, event.clientY, "double-click");
  }

  function overviewTouchPair() {
    return [...overviewTouchPointers.values()].slice(0, 2);
  }

  function overviewPointerDown(event) {
    if (event.pointerType !== "touch") return;
    overviewTouchPointers.set(event.pointerId, {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      startTimeMs: event.timeStamp,
      moved: false,
    });
    if (overviewTouchPointers.size >= 2) {
      const [left, right] = overviewTouchPair();
      overviewPinchDistancePx = Math.hypot(right.x - left.x, right.y - left.y);
      for (const pointer of overviewTouchPointers.values()) {
        overviewSuppressedTapPointers.add(pointer.pointerId);
      }
      event.preventDefault();
    }
  }

  function overviewPointerMove(event) {
    const pointer = overviewTouchPointers.get(event.pointerId);
    if (!pointer) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (
      Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) > 8
    ) {
      pointer.moved = true;
    }
    if (overviewTouchPointers.size < 2) return;
    const [left, right] = overviewTouchPair();
    const distancePx = Math.hypot(right.x - left.x, right.y - left.y);
    if (
      overviewPinchDistancePx &&
      distancePx > 0 &&
      Math.abs(distancePx - overviewPinchDistancePx) >= 0.25
    ) {
      zoomOverviewAt(
        (left.x + right.x) / 2,
        (left.y + right.y) / 2,
        pinchOverviewZoomFactor(overviewPinchDistancePx, distancePx),
        "pinch",
      );
    }
    overviewPinchDistancePx = distancePx;
    for (const tracked of overviewTouchPointers.values()) {
      overviewSuppressedTapPointers.add(tracked.pointerId);
    }
    event.preventDefault();
  }

  function overviewPointerUp(event, cancelled = false) {
    const pointer = overviewTouchPointers.get(event.pointerId);
    if (!pointer) return "none";
    const suppressTap = overviewSuppressedTapPointers.has(event.pointerId);
    overviewTouchPointers.delete(event.pointerId);
    overviewSuppressedTapPointers.delete(event.pointerId);
    if (overviewTouchPointers.size < 2) overviewPinchDistancePx = null;
    if (
      cancelled ||
      suppressTap ||
      pointer.moved ||
      event.timeStamp - pointer.startTimeMs >
        OVERVIEW_NAVIGATION_DEFAULTS.doubleTapMaxDelayMs
    ) {
      return "none";
    }
    const tap = {
      x: event.clientX,
      y: event.clientY,
      timeMs: event.timeStamp,
    };
    if (
      isOverviewDoubleTap(overviewLastTap, tap, {
        maxDelayMs: OVERVIEW_NAVIGATION_DEFAULTS.doubleTapMaxDelayMs,
        maxDistancePx: OVERVIEW_NAVIGATION_DEFAULTS.doubleTapMaxDistancePx,
      })
    ) {
      event.preventDefault();
      overviewLastTap = null;
      overviewNativeDoubleClickSuppressedUntilMs = event.timeStamp + 500;
      clearPendingSelection();
      focusOverviewAt(event.clientX, event.clientY, "double-tap");
      return "double-tap";
    } else {
      overviewLastTap = tap;
      return "tap";
    }
  }

  function clearOverviewInput() {
    overviewTouchPointers.clear();
    overviewSuppressedTapPointers.clear();
    overviewPinchDistancePx = null;
    overviewLastTap = null;
  }

  function currentVehicle() {
    return activeWorldVehicle(vehicleFleetSession);
  }

  function currentPose() {
    const vehicle = currentVehicle();
    return vehicle
      ? movementLocalPose(vehicle, vehicleFleetSession.origin)
      : movementLocalPose(movementSession.state, movementSession.origin);
  }

  function currentPosition() {
    return currentVehicle()?.position || movementSession.state.position;
  }

  function currentHeadingRad() {
    return currentVehicle()?.headingRad ?? movementSession.state.headingRad;
  }

  function currentCameraEyeHeightM() {
    const vehicle = currentVehicle();
    return vehicle
      ? WORLD_VEHICLE_ARCHETYPES[vehicle.archetypeId].cameraEyeHeightM
      : EYE_HEIGHT_M;
  }

  function currentCameraForwardOffsetM() {
    const vehicle = currentVehicle();
    return vehicle
      ? WORLD_VEHICLE_ARCHETYPES[vehicle.archetypeId].cameraForwardOffsetM
      : 0;
  }

  function nearestVehicleForPlayer() {
    return currentVehicle()
      ? null
      : nearestWorldVehicle(
          vehicleFleetSession,
          movementSession.state.position,
        );
  }

  function syncVehicleVisuals(deltaSeconds = 0) {
    const nearest = nearestVehicleForPlayer();
    for (const vehicle of vehicleFleetSession.state.vehicles) {
      const visual = vehicleVisualFactory.get(vehicle.vehicleId);
      const pose = movementLocalPose(vehicle, vehicleFleetSession.origin);
      const spawn = vehicleFleetSession.rules.spawns.find(
        ({ vehicleId }) => vehicleId === vehicle.vehicleId,
      );
      const parked = vehicle.occupancy.mode === "parked";
      visual.update({
        x: pose.x,
        y: pose.y - spawn.position.elevationM,
        z: pose.z,
        yawRad: babylonYawFromGridHeading(pose.headingRad),
        speedMps: vehicle.speedMps,
        deltaSeconds,
        parked,
        interactionAvailable: parked,
      });
      visual.setHighlighted(
        selectedVehicleId === vehicle.vehicleId ||
          (!selectedVehicleId &&
            nearest?.canEnter === true &&
            nearest.vehicleId === vehicle.vehicleId),
      );
    }
  }

  function syncStreetCamera() {
    const pose = currentPose();
    const yawRad = babylonYawFromGridHeading(pose.headingRad);
    const eyeHeightM = currentCameraEyeHeightM();
    const forwardOffsetM = currentCameraForwardOffsetM();
    streetCamera.position.set(
      pose.x + Math.sin(pose.headingRad) * forwardOffsetM,
      pose.y + eyeHeightM,
      pose.z - Math.cos(pose.headingRad) * forwardOffsetM,
    );
    streetCamera.rotation.set(streetPitch, yawRad, 0);
    canvas.dataset.cameraEyeHeightM = eyeHeightM.toFixed(2);
    canvas.dataset.cameraForwardOffsetM = forwardOffsetM.toFixed(2);
    canvas.dataset.cameraYawRad = yawRad.toFixed(6);
    canvas.dataset.cameraForwardLocalX = (-Math.sin(yawRad)).toFixed(6);
    canvas.dataset.cameraForwardLocalZ = (-Math.cos(yawRad)).toFixed(6);
  }

  function currentExplorationCheckpoint() {
    const walkingCheckpoint = movementCheckpoint(movementSession);
    const vehicle = currentVehicle();
    const playerCheckpoint =
      vehicle === null
        ? walkingCheckpoint
        : {
            ...vehicle.position,
            headingRad: vehicle.headingRad,
            spawnId: walkingCheckpoint.spawnId,
            spawnVersion: walkingCheckpoint.spawnVersion,
          };
    return {
      transport,
      playerCheckpoint,
      vehicleFleetCheckpoint: vehicleFleetCheckpoint(vehicleFleetSession),
    };
  }

  function updatePlayerReadout({ checkpoint = false } = {}) {
    const pose = currentPose();
    const position = currentPosition();
    const vehicle = currentVehicle();
    const nearestVehicle = nearestVehicleForPlayer();
    transport = vehicle?.archetypeId || "walking";
    const nearbyRoad = nearestNamedRoad(pose, navigation);
    canvas.dataset.playerEastingM = position.eastingM.toFixed(2);
    canvas.dataset.playerNorthingM = position.northingM.toFixed(2);
    canvas.dataset.playerHeadingRad = currentHeadingRad().toFixed(4);
    canvas.dataset.transport = transport;
    canvas.dataset.transportKind = transport;
    canvas.dataset.vehicleSpeedMps = (vehicle?.speedMps || 0).toFixed(2);
    if (vehicle) {
      canvas.dataset.vehicleId = vehicle.vehicleId;
      canvas.dataset.activeVehicleId = vehicle.vehicleId;
      canvas.dataset.vehicleKind = vehicle.archetypeId;
    } else {
      delete canvas.dataset.vehicleId;
      delete canvas.dataset.activeVehicleId;
      delete canvas.dataset.vehicleKind;
    }
    const scooter = vehicleFleetSession.state.vehicles.find(
      ({ archetypeId }) => archetypeId === "scooter",
    );
    canvas.dataset.scooterSpeedMps = scooter.speedMps.toFixed(2);
    if (nearestVehicle) {
      canvas.dataset.nearestVehicleId = nearestVehicle.vehicleId;
      canvas.dataset.nearestVehicleKind = nearestVehicle.archetypeId;
      canvas.dataset.nearestVehicleDistanceM =
        nearestVehicle.distanceM.toFixed(2);
      canvas.dataset.nearestVehicleCanEnter = String(nearestVehicle.canEnter);
    } else {
      delete canvas.dataset.nearestVehicleId;
      delete canvas.dataset.nearestVehicleKind;
      delete canvas.dataset.nearestVehicleDistanceM;
      delete canvas.dataset.nearestVehicleCanEnter;
    }
    announceTransport(nearestVehicle);
    const activeTile = tileIndex.tiles.find(
      ({ bounds }) =>
        position.eastingM >= bounds.minEastingM &&
        position.eastingM < bounds.maxEastingM &&
        position.northingM >= bounds.minNorthingM &&
        position.northingM < bounds.maxNorthingM,
    );
    if (activeTile) canvas.dataset.worldTileId = activeTile.id;
    else delete canvas.dataset.worldTileId;
    if (mode === "street") {
      scheduleRenderSelection("street", position, "player-tile");
    }
    if (nearbyRoad) canvas.dataset.nearRoad = nearbyRoad.name;
    else delete canvas.dataset.nearRoad;
    notify(
      onPlayerLocation,
      nearbyRoad
        ? {
            roadFeatureId: nearbyRoad.roadFeatureId,
            roadName: nearbyRoad.name,
            distanceM: nearbyRoad.distanceM,
          }
        : null,
      "location",
    );
    if (checkpoint) {
      const explorationCheckpoint = currentExplorationCheckpoint();
      const { playerCheckpoint } = explorationCheckpoint;
      notify(onPlayerCheckpoint, playerCheckpoint, "legacy save");
      notify(
        onExplorationCheckpoint,
        explorationCheckpoint,
        "exploration save",
      );
    }
  }

  function applyMovement(command) {
    const result = dispatchWorldMovement(movementSession, command);
    if (!result.ok) {
      canvas.dataset.movementState = result.error.code.includes("collision")
        ? "blocked"
        : "limited";
      return false;
    }
    movementSession = result.session;
    checkpointDirty = checkpointDirty || result.events.length > 0;
    canvas.dataset.movementState =
      movementSession.state.movement.mode === "stopped" ? "idle" : "moving";
    return result.events.length > 0;
  }

  function applyVehicleFleet(command) {
    const result = dispatchWorldVehicleFleet(vehicleFleetSession, command);
    if (!result.ok) {
      if (
        [
          "outside_safe_vehicle_bounds",
          "vehicle_blocked_by_collision",
          "vehicle_left_suitable_road",
          "vehicle_left_drivable_road",
        ].includes(result.error.code) &&
        currentVehicle()
      ) {
        const stopped = dispatchWorldVehicleFleet(vehicleFleetSession, {
          schemaVersion: 1,
          type: "vehicle.stop",
          playerId: SOLO_RIDER_ID,
        });
        if (stopped.ok) {
          vehicleFleetSession = stopped.session;
          checkpointDirty = true;
        }
      }
      canvas.dataset.movementState = result.error.code.includes("collision")
        ? "blocked"
        : "limited";
      syncVehicleVisuals();
      syncStreetCamera();
      updatePlayerReadout();
      return false;
    }
    vehicleFleetSession = result.session;
    transport = currentVehicle()?.archetypeId || "walking";
    checkpointDirty = checkpointDirty || result.events.length > 0;
    canvas.dataset.movementState =
      Math.abs(currentVehicle()?.speedMps || 0) > 1e-6 ? "riding" : "idle";
    syncVehicleVisuals(
      command.type === "vehicle.drive"
        ? vehicleFleetSession.rules.fixedStepSeconds
        : 0,
    );
    return result.events.length > 0;
  }

  function announceTransport(nearestVehicle = nearestVehicleForPlayer()) {
    const vehicle = currentVehicle();
    notify(
      onTransportChange,
      {
        transport,
        vehicleId: vehicle?.vehicleId || null,
        archetypeId: vehicle?.archetypeId || null,
        speedMps: vehicle?.speedMps || 0,
        nearestVehicle,
        selectedVehicleId,
      },
      "transport",
    );
  }

  function selectedEntryVehicle() {
    if (!selectedVehicleId) return null;
    const vehicle = vehicleFleetSession.state.vehicles.find(
      ({ vehicleId }) => vehicleId === selectedVehicleId,
    );
    if (!vehicle || vehicle.occupancy.mode !== "parked") return null;
    const distanceM = Math.hypot(
      vehicle.position.eastingM - movementSession.state.position.eastingM,
      vehicle.position.northingM - movementSession.state.position.northingM,
      vehicle.position.elevationM - movementSession.state.position.elevationM,
    );
    const rule = vehicleFleetSession.rules.archetypes.find(
      ({ id }) => id === vehicle.archetypeId,
    );
    return distanceM <= rule.maxEntryDistanceM ? vehicle : null;
  }

  function candidateExitCheckpoint(vehicle) {
    const pose = movementLocalPose(vehicle, vehicleFleetSession.origin);
    const archetype = vehicleFleetSession.rules.archetypes.find(
      ({ id }) => id === vehicle.archetypeId,
    );
    const distanceM = archetype?.exitClearanceM;
    if (!Number.isFinite(distanceM)) return null;
    const sin = Math.sin(vehicle.headingRad);
    const cos = Math.cos(vehicle.headingRad);
    const offsets = [
      { x: cos * distanceM, z: sin * distanceM },
      { x: -cos * distanceM, z: -sin * distanceM },
      { x: -sin * distanceM, z: cos * distanceM },
      { x: sin * distanceM, z: -cos * distanceM },
    ];
    const walkingSpawn = movementCheckpoint(movementSession);
    const bounds = movementSession.rules.safeBounds;
    for (const offset of offsets) {
      const localPose = {
        x: pose.x + offset.x,
        y: pose.y,
        z: pose.z + offset.z,
      };
      const position = {
        crs: "EPSG:32649",
        eastingM: vehicleFleetSession.origin.eastingM + localPose.x,
        northingM: vehicleFleetSession.origin.northingM - localPose.z,
        elevationM: localPose.y,
      };
      const insideBounds =
        position.eastingM >= bounds.minEastingM &&
        position.eastingM <= bounds.maxEastingM &&
        position.northingM >= bounds.minNorthingM &&
        position.northingM <= bounds.maxNorthingM &&
        position.elevationM >= bounds.minElevationM &&
        position.elevationM <= bounds.maxElevationM;
      if (!insideBounds || !isLocalPoseWalkable(localPose, collision)) continue;
      return {
        ...position,
        headingRad: vehicle.headingRad,
        spawnId: walkingSpawn.spawnId,
        spawnVersion: walkingSpawn.spawnVersion,
      };
    }
    return null;
  }

  function clearVehicleSelection() {
    selectedVehicleId = null;
    delete canvas.dataset.selectedVehicleId;
  }

  function toggleVehicle() {
    if (transport === "walking") {
      const selected = selectedEntryVehicle();
      const entered = dispatchWorldVehicleFleet(vehicleFleetSession, {
        schemaVersion: 1,
        type: selected ? "vehicle.enter" : "vehicle.enter-nearest",
        playerId: SOLO_RIDER_ID,
        playerPosition: movementSession.state.position,
        ...(selected ? { vehicleId: selected.vehicleId } : {}),
      });
      if (!entered.ok) {
        notify(
          onStatus,
          entered.error.code === "no_vehicle_in_range"
            ? "Move close to a parked vehicle, then press E."
            : "You cannot enter a vehicle from this position.",
          "status",
        );
        return false;
      }
      vehicleFleetSession = entered.session;
      transport = currentVehicle().archetypeId;
      clearVehicleSelection();
    } else {
      const vehicle = currentVehicle();
      if (vehicle.speedMps !== 0) {
        notify(
          onStatus,
          "Stop completely before exiting the vehicle.",
          "status",
        );
        return false;
      }
      const exitCheckpoint = candidateExitCheckpoint(vehicle);
      if (!exitCheckpoint) {
        notify(
          onStatus,
          "There is no safe exit position yet. Move to a more open area.",
          "status",
        );
        return false;
      }
      const exited = dispatchWorldVehicleFleet(vehicleFleetSession, {
        schemaVersion: 1,
        type: "vehicle.exit",
        playerId: SOLO_RIDER_ID,
      });
      if (!exited.ok) {
        notify(onStatus, "You cannot exit the vehicle here.", "status");
        return false;
      }
      vehicleFleetSession = exited.session;
      movementSession = createWorldMovementSession({
        manifest,
        navigation,
        collision,
        checkpoint: exitCheckpoint,
      });
      transport = "walking";
    }
    checkpointDirty = true;
    clearInput();
    syncVehicleVisuals();
    syncStreetCamera();
    updatePlayerReadout({ checkpoint: true });
    checkpointDirty = false;
    checkpointAccumulator = 0;
    return true;
  }

  function resetPlayer() {
    const walkingChanged = applyMovement({
      schemaVersion: 1,
      type: "player.reset",
    });
    const fleetReset = dispatchWorldVehicleFleet(vehicleFleetSession, {
      schemaVersion: 1,
      type: "vehicle.reset",
      playerId: SOLO_RIDER_ID,
    });
    const fleetChanged = fleetReset.ok && fleetReset.events.length > 0;
    if (fleetReset.ok) vehicleFleetSession = fleetReset.session;
    const transportChanged = transport !== "walking";
    transport = "walking";
    clearVehicleSelection();
    clearInput();
    pendingPointerTurnRad = 0;
    streetPitch = 0;
    syncVehicleVisuals();
    syncStreetCamera();
    updatePlayerReadout({
      checkpoint: walkingChanged || fleetChanged || transportChanged,
    });
    checkpointDirty = false;
    checkpointAccumulator = 0;
  }

  function editableTarget(target) {
    return (
      ["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(target?.tagName) ||
      target?.isContentEditable === true ||
      Boolean(target?.closest?.("dialog[open]"))
    );
  }

  function keyDown(event) {
    if (mode !== "street" || editableTarget(event.target)) return;
    const mapped = mapPressedCodesToActions(activeControls, [event.code], mode);
    if (!mapped.ok || mapped.actions.length === 0) return;
    event.preventDefault();
    if (mapped.actions.includes("reset")) {
      if (!event.repeat) resetPlayer();
      return;
    }
    if (mapped.actions.includes("enter-exit-vehicle")) {
      if (!event.repeat) toggleVehicle();
      return;
    }
    if (mapped.actions.includes("switch-overview")) {
      if (!event.repeat) notify(onModeRequest, "overview", "mode request");
      return;
    }
    if (mapped.actions.includes("switch-street")) return;
    pressedKeys.add(event.code);
  }

  function keyUp(event) {
    if (!pressedKeys.has(event.code)) return;
    pressedKeys.delete(event.code);
    const mapped = mapPressedCodesToActions(
      activeControls,
      pressedKeys,
      "street",
    );
    if (mapped.ok && !mapped.actions.includes("reverse-brake")) {
      reverseBrakeNeedsRelease = false;
    }
    if (mode === "street") event.preventDefault();
  }

  function clearInput() {
    pressedKeys.clear();
    pressedTouchActions.clear();
    reverseBrakeNeedsRelease = false;
    pendingPointerTurnRad = 0;
    previousPointer = null;
    if (pointerId !== null && canvas.hasPointerCapture(pointerId)) {
      canvas.releasePointerCapture(pointerId);
    }
    pointerId = null;
    delete canvas.dataset.lookState;
    selectionGesture = null;
    clearPendingSelection();
    clearOverviewInput();
  }

  function pointerDown(event) {
    clearPendingSelection();
    if (event.button === 0 && event.isPrimary !== false) {
      selectionGesture = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        timeMs: event.timeStamp,
        moved: false,
      };
    }
    if (mode === "overview") {
      overviewPointerDown(event);
      if (event.pointerType === "touch") {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if (mode !== "street" || event.button !== 0) return;
    pointerId = event.pointerId;
    previousPointer = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(pointerId);
    canvas.dataset.lookState = "dragging";
    event.preventDefault();
  }

  function pointerMove(event) {
    if (
      selectionGesture?.pointerId === event.pointerId &&
      Math.hypot(
        event.clientX - selectionGesture.x,
        event.clientY - selectionGesture.y,
      ) > 7
    ) {
      selectionGesture.moved = true;
    }
    if (mode === "overview") {
      overviewPointerMove(event);
      if (event.pointerType === "touch") {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if (event.pointerId !== pointerId || !previousPointer) return;
    const deltaX = event.clientX - previousPointer.x;
    const deltaY = event.clientY - previousPointer.y;
    previousPointer = { x: event.clientX, y: event.clientY };
    pendingPointerTurnRad += deltaX * POINTER_TURN_RADIANS_PER_PX;
    streetPitch = Math.max(
      -0.62,
      Math.min(0.52, streetPitch + deltaY * POINTER_PITCH_RADIANS_PER_PX),
    );
    syncStreetCamera();
    event.preventDefault();
  }

  function pointerUp(event) {
    const selectionTap =
      selectionGesture?.pointerId === event.pointerId &&
      !selectionGesture.moved &&
      event.type !== "pointercancel" &&
      event.timeStamp - selectionGesture.timeMs <= 600;
    if (selectionGesture?.pointerId === event.pointerId) {
      selectionGesture = null;
    }
    if (mode === "overview" || overviewTouchPointers.has(event.pointerId)) {
      const touchResult = overviewPointerUp(
        event,
        event.type === "pointercancel",
      );
      if (selectionTap && touchResult !== "double-tap") {
        if (!selectVehicleAt(event.clientX, event.clientY)) {
          scheduleAssetSelection(
            event,
            event.pointerType === "touch" ? 340 : 260,
          );
        }
      }
      if (event.pointerType === "touch") {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if (event.pointerId !== pointerId) return;
    if (canvas.hasPointerCapture(pointerId))
      canvas.releasePointerCapture(pointerId);
    pointerId = null;
    previousPointer = null;
    delete canvas.dataset.lookState;
    if (selectionTap && !selectVehicleAt(event.clientX, event.clientY)) {
      scheduleAssetSelection(event, 0);
    }
  }

  function movementAxis(actions, positiveAction, negativeAction) {
    const positive = actions.includes(positiveAction);
    const negative = actions.includes(negativeAction);
    return Number(positive) - Number(negative);
  }

  function simulateMovementStep() {
    let changed = false;
    const mapped = mapPressedCodesToActions(
      activeControls,
      pressedKeys,
      "street",
    );
    const actions = [
      ...(mapped.ok ? mapped.actions : []),
      ...pressedTouchActions,
    ];
    const keyboardTurn = movementAxis(actions, "turn-right", "turn-left");
    let turnAxis = keyboardTurn;
    if (turnAxis === 0 && Math.abs(pendingPointerTurnRad) > 1e-6) {
      const maximumTurn =
        movementSession.rules.turnSpeedRadPerSecond *
        movementSession.rules.fixedStepSeconds;
      turnAxis = Math.max(-1, Math.min(1, pendingPointerTurnRad / maximumTurn));
      pendingPointerTurnRad -= turnAxis * maximumTurn;
    }
    if (transport === "walking" && turnAxis !== 0) {
      changed =
        applyMovement({
          schemaVersion: 1,
          type: "player.turn",
          axis: turnAxis,
        }) || changed;
    }

    if (transport === "walking") {
      const walkAxis = movementAxis(actions, "forward", "reverse-brake");
      if (walkAxis !== 0) {
        changed =
          applyMovement({
            schemaVersion: 1,
            type:
              walkAxis > 0 && actions.includes("sprint")
                ? "player.sprint"
                : "player.walk",
            axis: walkAxis,
          }) || changed;
      } else if (
        turnAxis === 0 &&
        movementSession.state.movement.mode !== "stopped"
      ) {
        changed =
          applyMovement({ schemaVersion: 1, type: "player.stop" }) || changed;
      }
    } else {
      const forward = actions.includes("forward");
      const reverseBrake = actions.includes("reverse-brake");
      const vehicle = currentVehicle();
      const speedMps = vehicle.speedMps;
      const driveInput = resolveScooterDriveInput({
        forward,
        reverseBrake,
        speedMps,
        reverseBrakeNeedsRelease,
      });
      reverseBrakeNeedsRelease = driveInput.reverseBrakeNeedsRelease;
      const { throttleAxis, brakeAxis } = driveInput;
      if (
        throttleAxis !== 0 ||
        brakeAxis !== 0 ||
        turnAxis !== 0 ||
        Math.abs(speedMps) > 1e-6 ||
        Math.abs(vehicle.steeringAngleRad) > 1e-6
      ) {
        changed =
          applyVehicleFleet({
            schemaVersion: 1,
            type: "vehicle.drive",
            playerId: SOLO_RIDER_ID,
            throttleAxis,
            brakeAxis,
            steeringAxis: turnAxis,
          }) || changed;
      }
    }

    if (changed) {
      syncStreetCamera();
      updatePlayerReadout();
    }
    if (checkpointDirty) {
      checkpointAccumulator += movementSession.rules.fixedStepSeconds;
      if (checkpointAccumulator >= CHECKPOINT_INTERVAL_SECONDS) {
        updatePlayerReadout({ checkpoint: true });
        checkpointAccumulator = 0;
        checkpointDirty = false;
      }
    }
  }

  function updateMovement() {
    if (mode !== "street") {
      fixedStepAccumulator = 0;
      return;
    }
    fixedStepAccumulator += Math.min(engine.getDeltaTime() / 1_000, 0.1);
    let steps = 0;
    while (
      fixedStepAccumulator >= movementSession.rules.fixedStepSeconds &&
      steps < 8
    ) {
      simulateMovementStep();
      fixedStepAccumulator -= movementSession.rules.fixedStepSeconds;
      steps += 1;
    }
  }

  const renderFrame = () => {
    updateMovement();
    scene.render();
    worldLabels.update();
  };
  const overviewCameraInputObserver =
    overviewCamera.onAfterCheckInputsObservable.add(() => {
      if (mode !== "overview") return;
      constrainOverviewCamera();
      syncOverviewData();
      scheduleRenderSelection(
        "overview",
        canonicalOverviewFocus(),
        "overview-pan",
      );
    });
  engine.runRenderLoop(renderFrame);
  const resize = () => {
    engine.resize();
    streetCamera.fov = canvas.clientWidth < 520 ? 1.08 : 0.88;
    worldLabels.update();
  };
  window.addEventListener("resize", resize);
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  window.addEventListener("blur", clearInput);
  canvas.addEventListener("pointerdown", pointerDown, true);
  canvas.addEventListener("pointermove", pointerMove, true);
  canvas.addEventListener("pointerup", pointerUp, true);
  canvas.addEventListener("pointercancel", pointerUp, true);
  canvas.addEventListener("wheel", overviewWheel, { passive: false });
  canvas.addEventListener("dblclick", overviewDoubleClick);

  function setControls(nextControls) {
    const validated = validateControlSettings(nextControls);
    if (!validated.ok) throw new Error("Street controls are invalid.");
    activeControls = validated.settings;
    clearInput();
  }

  function setTouchControl(action, pressed) {
    if (
      !["forward", "reverse-brake", "turn-left", "turn-right"].includes(
        action,
      ) ||
      typeof pressed !== "boolean"
    ) {
      throw new Error("Unknown vehicle touch control.");
    }
    if (pressed && mode === "street") pressedTouchActions.add(action);
    else pressedTouchActions.delete(action);
    if (
      action === "reverse-brake" &&
      !pressedTouchActions.has("reverse-brake")
    ) {
      reverseBrakeNeedsRelease = false;
    }
  }

  function focusBuilding(featureId, interaction = "building-focus") {
    if (mode !== "overview") return false;
    const feature = semantic.features.find(
      (candidate) => candidate.id === featureId,
    );
    if (
      !Array.isArray(feature?.localGeometry) ||
      feature.localGeometry.length < 3
    ) {
      return false;
    }
    const points = feature.localGeometry.filter(
      (point) => Number.isFinite(point?.x) && Number.isFinite(point?.z),
    );
    if (points.length !== feature.localGeometry.length) return false;
    const target = {
      x:
        (Math.min(...points.map(({ x }) => x)) +
          Math.max(...points.map(({ x }) => x))) /
        2,
      z:
        (Math.min(...points.map(({ z }) => z)) +
          Math.max(...points.map(({ z }) => z))) /
        2,
    };
    const buildingSpanM = Math.max(
      Math.max(...points.map(({ x }) => x)) -
        Math.min(...points.map(({ x }) => x)),
      Math.max(...points.map(({ z }) => z)) -
        Math.min(...points.map(({ z }) => z)),
    );
    const nextState = clampOverviewState({
      target,
      radiusM: Math.max(
        DEVELOPMENT_VISUAL_INSPECTION_RADIUS_M,
        Math.min(220, buildingSpanM * 1.45),
      ),
      bounds: overviewBounds,
      minRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM,
      maxRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM,
    });
    overviewCamera.inertialAlphaOffset = 0;
    overviewCamera.inertialBetaOffset = 0;
    overviewCamera.alpha = DEVELOPMENT_VISUAL_INSPECTION_ALPHA_RAD;
    overviewCamera.beta = DEVELOPMENT_VISUAL_INSPECTION_BETA_RAD;
    applyOverviewState(nextState, interaction, target);
    return true;
  }

  function focusDevelopmentVisual(featureId) {
    if (!developmentVisualPreview?.getDevelopmentVisualForFeature(featureId)) {
      return false;
    }
    return focusBuilding(featureId, "development-visual-focus");
  }

  function setMode(nextMode) {
    if (!["overview", "street"].includes(nextMode)) {
      throw new Error(`Unknown camera mode: ${nextMode}.`);
    }
    if (mode === "street" && nextMode !== "street" && checkpointDirty) {
      updatePlayerReadout({ checkpoint: true });
      checkpointDirty = false;
      checkpointAccumulator = 0;
    }
    mode = nextMode;
    clearInput();
    if (mode === "street") {
      overviewCamera.detachControl();
      streetCamera.fov = canvas.clientWidth < 520 ? 1.08 : 0.88;
      syncStreetCamera();
      scene.activeCamera = streetCamera;
      worldLabels.setCamera(streetCamera);
    } else {
      const pose = currentPose();
      const target = new Vector3(pose.x, 0, pose.z);
      overviewCamera.setTarget(target);
      overviewCamera.setPosition(new Vector3(pose.x, 550, pose.z - 100));
      constrainOverviewCamera();
      scene.activeCamera = overviewCamera;
      overviewCamera.attachControl(canvas, true);
      worldLabels.setCamera(overviewCamera);
    }
    canvas.dataset.cameraMode = mode;
    canvas.dataset.transport = transport;
    canvas.dataset.movementState = mode === "street" ? "idle" : "paused";
    worldLabels.setMode(mode);
    syncOverviewData();
    scheduleRenderSelection(
      mode,
      mode === "street" ? currentPosition() : canonicalOverviewFocus(),
      "camera-mode",
    );
    updatePlayerReadout();
  }

  canvas.dataset.overviewMinXM = overviewBounds.minX.toFixed(2);
  canvas.dataset.overviewMaxXM = overviewBounds.maxX.toFixed(2);
  canvas.dataset.overviewMinZM = overviewBounds.minZ.toFixed(2);
  canvas.dataset.overviewMaxZM = overviewBounds.maxZ.toFixed(2);
  canvas.dataset.overviewMinRadiusM =
    OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM.toFixed(2);
  canvas.dataset.overviewMaxRadiusM =
    OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM.toFixed(2);
  syncOverviewData();
  syncVehicleVisuals();
  syncStreetCamera();
  updatePlayerReadout({
    checkpoint:
      !movementSession.usedCheckpoint || !vehicleFleetSession.usedCheckpoint,
  });

  function unavailableDevelopmentVisualSnapshot() {
    return Object.freeze({
      schemaVersion: 1,
      sequence: 0,
      state: developmentVisualLoadError ? "error" : "unavailable",
      availableFeatureIds: Object.freeze([]),
      activeFeatureId: null,
      activeVisualId: null,
      pendingFeatureId: null,
      errorCount: developmentVisualLoadError ? 1 : 0,
      lastError: developmentVisualLoadError
        ? Object.freeze({
            featureId: null,
            visualId: null,
            message: developmentVisualLoadError.message,
          })
        : null,
    });
  }

  function unavailableCuratorVisualSnapshot() {
    return Object.freeze({
      schemaVersion: 1,
      sequence: 0,
      state: curatorVisualLoadError ? "error" : "unavailable",
      availableFeatureIds: Object.freeze([]),
      activeFeatureId: null,
      activeVisualId: null,
      pendingFeatureId: null,
      errorCount: curatorVisualLoadError ? 1 : 0,
      lastError: curatorVisualLoadError
        ? Object.freeze({
            featureId: null,
            visualId: null,
            message: curatorVisualLoadError.message,
          })
        : null,
    });
  }

  return {
    manifest,
    summary: {
      buildings: semantic.features.filter(({ kind }) => kind === "building")
        .length,
      places: distinctNames(semantic.features, "place"),
      roads: distinctNames(semantic.features, "road"),
      sourceTimestamp: semantic.source.sourceTimestamp,
      spawnRoad: navigation.safeSpawns[0]?.roadName || null,
      tiles: tileIndex.counts.tiles,
      pedestrianPortals: tileIndex.counts.boundaryPortals,
    },
    getCheckpoint() {
      return currentExplorationCheckpoint().playerCheckpoint;
    },
    getExplorationCheckpoint: currentExplorationCheckpoint,
    getDevelopmentVisualForFeature(featureId) {
      return (
        developmentVisualPreview?.getDevelopmentVisualForFeature(featureId) ??
        null
      );
    },
    getDevelopmentVisualSnapshot() {
      if (developmentVisualPreview) {
        return developmentVisualPreview.getSnapshot();
      }
      return unavailableDevelopmentVisualSnapshot();
    },
    previewDevelopmentVisual(featureId) {
      if (developmentVisualPreview) {
        return developmentVisualPreview.previewFeature(featureId);
      }
      return Promise.resolve(
        Object.freeze({
          status: "unavailable",
          snapshot: unavailableDevelopmentVisualSnapshot(),
        }),
      );
    },
    clearDevelopmentVisualPreview() {
      return (
        developmentVisualPreview?.clear() ??
        unavailableDevelopmentVisualSnapshot()
      );
    },
    getCuratorVisualForFeature(featureId) {
      return (
        curatorVisualPreview?.getCuratorVisualForFeature(featureId) ?? null
      );
    },
    getCuratorVisualSnapshot() {
      return (
        curatorVisualPreview?.getSnapshot() ??
        unavailableCuratorVisualSnapshot()
      );
    },
    previewCuratorVisual(featureId) {
      if (curatorVisualPreview) {
        return curatorVisualPreview.previewFeature(featureId);
      }
      return Promise.resolve(
        Object.freeze({
          status: "unavailable",
          snapshot: unavailableCuratorVisualSnapshot(),
        }),
      );
    },
    clearCuratorVisualPreview() {
      return (
        curatorVisualPreview?.clear() ?? unavailableCuratorVisualSnapshot()
      );
    },
    getBuildingSampleSnapshot() {
      return (
        buildingSamplePreview?.getSnapshot() ??
        Object.freeze({
          schemaVersion: 1,
          selectedFeatureId: null,
          activeSampleId: null,
        })
      );
    },
    previewBuildingSample(featureId, sample) {
      if (!buildingSamplePreview) {
        throw new Error("Building sample previews are unavailable.");
      }
      const snapshot = buildingSamplePreview.showSample(featureId, sample);
      publishBuildingSampleSnapshot(snapshot);
      return snapshot;
    },
    clearBuildingSample() {
      const snapshot = buildingSamplePreview?.clearSample();
      if (snapshot) publishBuildingSampleSnapshot(snapshot);
      return snapshot;
    },
    focusDevelopmentVisual,
    focusBuilding,
    resetPlayer,
    setControls,
    setMode,
    setTouchControl,
    toggleVehicle,
    dispose() {
      if (checkpointDirty) updatePlayerReadout({ checkpoint: true });
      clearInput();
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", clearInput);
      canvas.removeEventListener("pointerdown", pointerDown, true);
      canvas.removeEventListener("pointermove", pointerMove, true);
      canvas.removeEventListener("pointerup", pointerUp, true);
      canvas.removeEventListener("pointercancel", pointerUp, true);
      canvas.removeEventListener("wheel", overviewWheel);
      canvas.removeEventListener("dblclick", overviewDoubleClick);
      overviewCamera.onAfterCheckInputsObservable.remove(
        overviewCameraInputObserver,
      );
      engine.stopRenderLoop(renderFrame);
      worldLabels.dispose();
      vehicleVisualFactory.dispose();
      buildingSamplePreview?.dispose();
      developmentVisualPreview?.dispose();
      curatorVisualPreview?.dispose();
      renderTiles.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
