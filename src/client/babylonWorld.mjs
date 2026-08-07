import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera.js";
import "@babylonjs/core/Culling/ray.js";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight.js";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import { SceneLoaderFlags } from "@babylonjs/core/Loading/sceneLoaderFlags.js";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color.js";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import { Scene } from "@babylonjs/core/scene.js";
import { createBabylonRenderTileStreamer } from "./babylonRenderTileStreamer.mjs";
import {
  createBabylonKenneyCityKit,
  KENNEY_CITY_KIT_COMMIT,
} from "./babylonKenneyCityKit.mjs";
import {
  KENNEY_DIORAMA_SURFACE_TOP_Y_M,
  KENNEY_VISUAL_GRID_CELL_M,
  selectKenneyOverviewFocus,
} from "./kenneyCityLayout.mjs";
import {
  approachOverviewPresentationScale,
  overviewPresentationScaleForRadius,
  presentOverviewBounds,
  presentOverviewPoint,
  restoreOverviewPoint,
} from "./overviewPresentationLod.mjs";
import { createBabylonBuildingSamplePreview } from "./babylonBuildingSamplePreview.mjs";
import {
  createBabylonDevelopmentVisualPreview,
  fetchVerifiedDevelopmentVisualCatalogue,
} from "./babylonDevelopmentVisualPreview.mjs";
import {
  createBabylonCuratorVisualPreview,
  fetchVerifiedCuratorVisualCatalogue,
} from "./babylonCuratorVisualPreview.mjs";
import { createBabylonVehicleAnchorFactory } from "./babylonVehicleVisuals.mjs";
import {
  babylonYawFromGridHeading,
  createWorldMovementSession,
  dispatchWorldMovement,
  isLocalPoseWalkable,
  movementCheckpoint,
  movementLocalPose,
  nearestNamedRoad,
  WORLD_MOVEMENT_DEFAULTS,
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
  panOverviewBetweenAnchors,
  wheelOverviewZoomFactor,
  zoomOverviewTowardAnchor,
} from "./overviewNavigation.mjs";
import { resolveScooterDriveInput } from "./scooterInput.mjs";
import {
  ambientTrafficPoses,
  createAmbientTrafficRoutes,
} from "../game/ambientTraffic.mjs";
import { createPointRunRouter, pointRunIntent } from "../game/pointRun.mjs";
import { createBabylonKenneyActors } from "./babylonKenneyActors.mjs";
import { createBabylonScenicBackdrop } from "./babylonScenicBackdrop.mjs";
import {
  playerPresentationScaleForMode,
  shadowPresentationForMotion,
} from "./motionPresentation.mjs";
import {
  createWorldProductCatalog,
  selectWorldTileProducts,
  worldTraversalResidency,
} from "./worldTileSelection.mjs";
import {
  describeWorldAsset,
  selectWorldAssetFromRay,
} from "./worldAssetSelection.mjs";
import { fetchVerifiedRequiredWorldArtifacts } from "./worldArtifactLoading.mjs";

const LABEL_EDGE_PADDING_PX = 12;
const ROAD_LABEL_HEIGHT_M = 1.35;
const PLACE_LABEL_HEIGHT_M = 4.5;
const WALKING_CAMERA_EYE_HEIGHT_M = 1.9;
const WALKING_CAMERA_FORWARD_OFFSET_M = -3.4;
const POINTER_TURN_RADIANS_PER_PX = 0.006;
const POINTER_PITCH_RADIANS_PER_PX = 0.004;
const CHECKPOINT_INTERVAL_SECONDS = 0.25;
const SOLO_RIDER_ID = "solo-player-v1";
// The city-scale overview can intersect 44 of the current 512 m products at
// its widest supported camera radius. Keep a bounded margin above that view so
// zooming out never cuts visible districts out of the miniature composition.
const MAX_RESIDENT_RENDER_TILES = 64;
const STARTUP_RENDER_TILE_COUNT = 1;
const TRAVERSAL_RESIDENCY_PRECISION_PAD_M = 0.01;
const TRAVERSAL_RETRY_DELAY_MS = 2_000;
const DEVELOPMENT_VISUAL_INSPECTION_RADIUS_M = 135;
const DEVELOPMENT_VISUAL_INSPECTION_MAX_RADIUS_M = 530;
const DEVELOPMENT_VISUAL_INSPECTION_RADIUS_PER_SPAN = 3.5;
const DEVELOPMENT_VISUAL_INSPECTION_ALPHA_RAD = -Math.PI / 4;
const DEVELOPMENT_VISUAL_INSPECTION_BETA_RAD = 1;
const PLAYER_FOCUS_RADIUS_M = 96;
const PLAYER_FOLLOW_STREAMING_DISTANCE_M = 48;
const OVERVIEW_INITIAL_ALPHA_RAD = -Math.PI / 4;
const OVERVIEW_INITIAL_BETA_RAD = 0.96;
const OVERVIEW_INITIAL_RADIUS_M = 800;
// Keep the source geometry at one metre per unit, but frame enough of the
// source-backed tabletop that buildings read as a miniature city instead of a
// street-level massing preview. The longer perspective distance also reduces
// foreground size distortion while preserving the existing interactive lens.
const KENNEY_OVERVIEW_GRID_DISTANCE = 56;
const KENNEY_OVERVIEW_INITIAL_RADIUS_M =
  KENNEY_OVERVIEW_GRID_DISTANCE * KENNEY_VISUAL_GRID_CELL_M;
const OVERVIEW_FOV_RAD = 0.35;
const OVERVIEW_STREAMING_EDGE_INSET_M = 0.001;

SceneLoaderFlags.ShowLoadingScreen = false;

const KENNEY_CITY_PRESENTATION_RECIPES = new Set([
  "compact-city-diorama@1.0.0",
  "downtown-corridor-streaming@1.0.0",
]);

function usesKenneyCityPresentation(manifest) {
  return KENNEY_CITY_PRESENTATION_RECIPES.has(
    `${manifest?.recipe?.id}@${manifest?.recipe?.version}`,
  );
}

function mergeRenderProductsByTile(primary, secondary) {
  const tileIds = new Set();
  const merged = [];
  for (const product of [...primary, ...secondary]) {
    if (tileIds.has(product.tileId)) continue;
    tileIds.add(product.tileId);
    merged.push(product);
    if (merged.length === MAX_RESIDENT_RENDER_TILES) break;
  }
  return merged;
}

function overviewHomeRadius(manifest) {
  return usesKenneyCityPresentation(manifest)
    ? KENNEY_OVERVIEW_INITIAL_RADIUS_M
    : OVERVIEW_INITIAL_RADIUS_M;
}

function kenneyOverviewTarget(semantic, fallbackBounds) {
  return (
    selectKenneyOverviewFocus(semantic?.features ?? []) ?? {
      x: (fallbackBounds.minX + fallbackBounds.maxX) / 2,
      z: (fallbackBounds.minZ + fallbackBounds.maxZ) / 2,
    }
  );
}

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
  enablePlaceSelection = false,
  productCatalog,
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

  const tileOrigin = productCatalog.coordinateSystem.origin;
  const localTileBounds = new Map(
    productCatalog.tiles.map((tile) => [
      tile.id,
      {
        minX: tile.bounds.minEastingM - tileOrigin.eastingM,
        maxX: tile.bounds.maxEastingM - tileOrigin.eastingM,
        minZ: tileOrigin.northingM - tile.bounds.maxNorthingM,
        maxZ: tileOrigin.northingM - tile.bounds.minNorthingM,
      },
    ]),
  );

  const roadCandidates = roadLabelCandidates(semantic.features ?? []);
  const directoryPlaceCandidates = placeLabelCandidates(
    semantic.features ?? [],
  );
  const placeCandidates = enablePlaceSelection
    ? directoryPlaceCandidates.filter(
        ({ featureId }) =>
          describeWorldAsset(semantic.features ?? [], featureId)?.targetKind ===
          "building",
      )
    : directoryPlaceCandidates;
  appendDirectoryItems(
    document.querySelector("[data-world-street-directory]"),
    roadCandidates,
  );
  appendDirectoryItems(
    document.querySelector("[data-world-place-directory]"),
    directoryPlaceCandidates,
  );

  const fragment = document.createDocumentFragment();
  const labels = [...roadCandidates, ...placeCandidates].map((candidate) => {
    const element = document.createElement(
      candidate.kind === "place" && enablePlaceSelection ? "button" : "span",
    );
    element.className = `world-label world-label--${candidate.kind}`;
    element.dataset.labelKind = candidate.kind;
    element.dataset.featureId = candidate.featureId;
    element.lang = candidate.name.locale;
    element.textContent = candidate.name.text;
    if (candidate.kind === "place" && enablePlaceSelection) {
      element.type = "button";
      element.setAttribute(
        "aria-label",
        `Inspect pending visual for ${candidate.name.text}`,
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
  let visibleTileIds = new Set(localTileBounds.keys());
  let overviewPresentation = null;

  function displayedPosition(position) {
    if (mode !== "overview" || !overviewPresentation) return position;
    const presented = presentOverviewPoint(position, overviewPresentation);
    return new Vector3(presented.x, presented.y, presented.z);
  }

  function anchorIsResident(anchor) {
    for (const tileId of visibleTileIds) {
      const bounds = localTileBounds.get(tileId);
      if (
        bounds &&
        anchor.position.x >= bounds.minX &&
        anchor.position.x < bounds.maxX &&
        anchor.position.z >= bounds.minZ &&
        anchor.position.z < bounds.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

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
        if (!anchorIsResident(anchor)) continue;
        const position = displayedPosition(anchor.position);
        const toLabel = position.subtract(cameraPosition);
        if (Vector3.Dot(toLabel, forward) <= 0) continue;
        hasAnchorInFront = true;
        const screen = projectPosition(position, viewport, transform);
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
          position,
          screen,
          distanceSquared: Vector3.DistanceSquared(cameraPosition, position),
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
      const kindPriority = { player: 0, road: 1, place: 2 };
      if (left.kind !== right.kind) {
        return kindPriority[left.kind] - kindPriority[right.kind];
      }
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
    const maxRoads =
      mode === "overview" ? (compact ? 3 : 6) : Number.POSITIVE_INFINITY;
    const maxPlaces =
      mode === "overview" ? (compact ? 4 : 5) : compact ? 4 : 12;
    const occupied = [];
    let shownRoads = 0;
    let shownPlaces = 0;
    for (const label of visible) {
      if (label.kind === "road" && shownRoads >= maxRoads) {
        hideLabel(label, "road-limit");
        continue;
      }
      if (label.kind === "place" && shownPlaces >= maxPlaces) {
        hideLabel(label, "place-limit");
        continue;
      }
      const estimatedWidth = Math.min(
        compact ? 135 : 185,
        24 + [...label.name.text].length * (label.kind === "road" ? 7 : 6),
      );
      const estimatedHeight = label.kind === "road" ? 20 : 24;
      const offsets =
        label.kind === "place" || label.kind === "player"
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
      if (label.kind === "road") shownRoads += 1;
      if (label.kind === "place") shownPlaces += 1;
    }
  }

  return {
    setPlayerPose(pose, visible = true) {
      if (
        !Number.isFinite(pose?.x) ||
        !Number.isFinite(pose?.y) ||
        !Number.isFinite(pose?.z) ||
        typeof visible !== "boolean"
      ) {
        throw new Error("World-label player pose is invalid.");
      }
    },
    setCamera(nextCamera) {
      camera = nextCamera;
      update();
    },
    setMode(nextMode) {
      mode = nextMode;
      layer.dataset.cameraMode = nextMode;
      update();
    },
    setOverviewPresentation(presentation) {
      if (
        presentation !== null &&
        (!Number.isFinite(presentation?.focus?.x) ||
          !Number.isFinite(presentation?.focus?.z) ||
          !Number.isFinite(presentation?.scale) ||
          presentation.scale <= 0)
      ) {
        throw new Error("World-label overview presentation is invalid.");
      }
      overviewPresentation = presentation;
      update();
    },
    setVisibleTileIds(tileIds) {
      visibleTileIds = new Set(
        Array.isArray(tileIds)
          ? tileIds.filter((tileId) => localTileBounds.has(tileId))
          : [],
      );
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
  expectedCollisionSchemaVersion,
  enableCuratorVisualPreview = false,
  enableAssetSelection = false,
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
  if (![1, 2, 4].includes(expectedCollisionSchemaVersion)) {
    throw new Error("The selected collision schema version is invalid.");
  }
  if (typeof enableCuratorVisualPreview !== "boolean") {
    throw new Error("The curator-preview capability flag is invalid.");
  }
  if (typeof enableAssetSelection !== "boolean") {
    throw new Error("The asset-selection capability flag is invalid.");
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
    OVERVIEW_INITIAL_ALPHA_RAD,
    OVERVIEW_INITIAL_BETA_RAD,
    OVERVIEW_INITIAL_RADIUS_M,
    new Vector3(0, 0, 0),
    scene,
  );
  overviewCamera.lowerRadiusLimit = OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM;
  overviewCamera.upperRadiusLimit = OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM;
  overviewCamera.minZ = 2;
  overviewCamera.maxZ = 3_200;
  overviewCamera.lowerBetaLimit = 0.04;
  overviewCamera.upperBetaLimit = Math.PI / 2.05;
  overviewCamera.panningSensibility = 80;
  overviewCamera.fov = OVERVIEW_FOV_RAD;
  overviewCamera.useInputToRestoreState = false;
  overviewCamera.inputs.removeByType("ArcRotateCameraMouseWheelInput");
  overviewCamera.inputs.removeByType("ArcRotateCameraKeyboardMoveInput");
  const overviewPointerInput = overviewCamera.inputs.attached.pointers;
  if (overviewPointerInput) {
    overviewPointerInput.pinchZoom = false;
    overviewPointerInput.multiTouchPanning = false;
    overviewPointerInput.multiTouchPanAndZoom = false;
  }

  const streetCamera = new UniversalCamera(
    "street-camera",
    new Vector3(0, WALKING_CAMERA_EYE_HEIGHT_M, 0),
    scene,
  );
  streetCamera.minZ = 0.25;
  streetCamera.maxZ = 1_600;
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

  function applyScenePresentationMode(nextMode) {
    const kenneyOverview =
      usesKenneyCityPresentation(manifest) && nextMode === "overview";
    if (kenneyOverview) {
      // Godot's filmic pipeline turns the upstream environment's linear
      // background into #b2bacc in the checked reference screenshot. Babylon
      // clears directly into the output buffer, so use that observed output
      // colour while applying a filmic-like curve to lit scene materials.
      scene.clearColor = new Color4(178 / 255, 186 / 255, 204 / 255, 1);
      scene.fogColor = new Color3(178 / 255, 186 / 255, 204 / 255);
      scene.fogStart = 1_200;
      scene.fogEnd = 2_200;
      scene.imageProcessingConfiguration.contrast = 1;
      scene.imageProcessingConfiguration.exposure = 1.8;
      scene.imageProcessingConfiguration.toneMappingEnabled = true;
      scene.imageProcessingConfiguration.toneMappingType = 0;
      ambientLight.diffuse = new Color3(0.663, 0.694, 0.773);
      ambientLight.groundColor = new Color3(0.663, 0.694, 0.773);
      ambientLight.intensity = 0.75;
      sunlight.direction = new Vector3(-0.582563, -0.766044, 0.271654);
      sunlight.intensity = 1;
      sunlight.diffuse = new Color3(1, 1, 1);
      return;
    }

    scene.clearColor = new Color4(0.69, 0.84, 0.9, 1);
    scene.fogColor = new Color3(0.69, 0.84, 0.9);
    scene.fogStart = 900;
    scene.fogEnd = 1_400;
    scene.imageProcessingConfiguration.contrast = 1.08;
    scene.imageProcessingConfiguration.exposure = 1.04;
    scene.imageProcessingConfiguration.toneMappingEnabled = false;
    ambientLight.diffuse = new Color3(1, 1, 1);
    ambientLight.groundColor = new Color3(0.34, 0.4, 0.36);
    ambientLight.intensity = 0.92;
    sunlight.direction = new Vector3(-0.35, -1, 0.28);
    sunlight.intensity = 1.35;
    sunlight.diffuse = new Color3(1, 0.94, 0.82);
  }

  let manifest;
  let semantic;
  let navigation;
  let collision;
  let tileIndex;
  let productCatalog;
  let renderCatalogBounds;
  let renderTiles;
  let kenneyCityKit = null;
  let scenicBackdrop = null;
  let overviewPresentationRoot = null;
  let overviewPresentationFocus = Object.freeze({ x: 0, y: 0, z: 0 });
  let overviewPresentationScale = 1;
  let kenneyCityKitLoadError = null;
  let renderSelectionSignature = "";
  let renderSelectionSequence = 0;
  let renderDesiredProducts = [];
  let traversalResidencyGate = null;
  let traversalRetryNotBeforeMs = 0;
  let lastPlayerFollowStreamingPosition = null;
  let movementSession;
  let pointRunRouter;
  let pointRunSession = null;
  let vehicleFleetSession;
  let vehicleAnchorFactory;
  let kenneyActors = null;
  let ambientTrafficRoutes = Object.freeze([]);
  let cosmeticElapsedSeconds = 0;
  let worldLabels;
  let buildingSamplePreview = null;
  let developmentVisualPreview = null;
  let developmentVisualLoadError = null;
  let curatorVisualPreview = null;
  let curatorVisualLoadError = null;

  function requiresPresentationTraversalResidency() {
    return (
      expectedCollisionSchemaVersion === 4 &&
      usesKenneyCityPresentation(manifest)
    );
  }

  function walkingTraversalClearanceM() {
    return (
      WORLD_MOVEMENT_DEFAULTS.playerRadiusM +
      WORLD_MOVEMENT_DEFAULTS.sprintSpeedMps *
        WORLD_MOVEMENT_DEFAULTS.fixedStepSeconds +
      TRAVERSAL_RESIDENCY_PRECISION_PAD_M
    );
  }

  function vehicleTraversalClearanceM(archetype) {
    return (
      archetype.collisionRadiusM +
      Math.max(archetype.maxForwardSpeedMps, archetype.maxReverseSpeedMps) *
        vehicleFleetSession.rules.fixedStepSeconds +
      TRAVERSAL_RESIDENCY_PRECISION_PAD_M
    );
  }

  function clearTraversalResidencyGate() {
    traversalResidencyGate = null;
    traversalRetryNotBeforeMs = 0;
    delete canvas.dataset.worldTraversalGateTileIds;
    delete canvas.dataset.worldTraversalGateState;
  }

  function publishStreamingSnapshot(snapshot) {
    canvas.dataset.worldStreamingState = snapshot.state;
    canvas.dataset.worldStreamingGeneration = String(snapshot.generation);
    canvas.dataset.worldStreamingResidentCount = String(snapshot.residentCount);
    canvas.dataset.worldStreamingPendingCount = String(snapshot.pendingCount);
    canvas.dataset.worldStreamingErrorCount = String(snapshot.errorCount);
    canvas.dataset.worldStreamingTileIds = snapshot.residentTileIds.join(",");
    canvas.dataset.worldStreamingActiveLod = snapshot.activeLodIds.join(",");
    worldLabels?.setVisibleTileIds(snapshot.residentTileIds);
    if (kenneyCityKit) {
      const kitSnapshot = kenneyCityKit.getSnapshot();
      canvas.dataset.kenneyCityKitInstanceCount = String(
        kitSnapshot.instanceCount,
      );
      canvas.dataset.kenneyStreamedBuildingInstanceCount = String(
        kitSnapshot.streamedBuildingInstanceCount ?? 0,
      );
      canvas.dataset.kenneyStreamedBuildingFeatureCount = String(
        kitSnapshot.streamedBuildingFeatureCount ?? 0,
      );
      canvas.dataset.kenneyBuildingPresentationErrorCount = String(
        kitSnapshot.buildingPresentationErrorCount ?? 0,
      );
      canvas.dataset.kenneyBuildingReplacementMode =
        kitSnapshot.buildingReplacementMode ?? "bounded-layout";
    }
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
    pointRunRouter = createPointRunRouter(navigation.roadGraph);
    collision = JSON.parse(new TextDecoder().decode(collisionBytes));
    tileIndex = JSON.parse(new TextDecoder().decode(tileIndexBytes));
    if (usesKenneyCityPresentation(manifest)) {
      const loadedOverviewBounds = createOverviewBounds(tileIndex);
      const loadedOverviewTarget = kenneyOverviewTarget(
        semantic,
        loadedOverviewBounds,
      );
      overviewPresentationFocus = Object.freeze({
        x: loadedOverviewTarget.x,
        y: 0,
        z: loadedOverviewTarget.z,
      });
      overviewPresentationRoot = new TransformNode(
        "compact-city-overview-presentation",
        scene,
      );
      overviewPresentationRoot.metadata = Object.freeze({
        vincityPresentation: "compact-city-overview",
        canonicalGeometry: false,
        streetScale: 1,
      });
      applyScenePresentationMode("overview");
      canvas.dataset.shadowStrategy = "disabled-flicker-free";
      canvas.dataset.shadowCascadeCount = "0";
      canvas.dataset.shadowStabilized = "false";
      canvas.dataset.shadowFilter = "none";
      canvas.dataset.buildingShadowState = "disabled";
      try {
        onStatus("Loading the exact Kenney CC0 city models…");
        kenneyCityKit = await createBabylonKenneyCityKit({
          scene,
          semantic,
          manifestUrl: activeManifestUrl,
          baseUrl: window.location.href,
          presentationRoot: overviewPresentationRoot,
        });
        const kitSnapshot = kenneyCityKit.getSnapshot();
        canvas.dataset.kenneyCityKitState = kitSnapshot.state;
        canvas.dataset.kenneyCityKitMode = kitSnapshot.mode;
        canvas.dataset.kenneyCityKitCommit = KENNEY_CITY_KIT_COMMIT;
        canvas.dataset.kenneyCityKitInstanceCount = String(
          kitSnapshot.instanceCount,
        );
        canvas.dataset.kenneyCityKitNatureInstanceCount = String(
          kitSnapshot.natureInstanceCount,
        );
        canvas.dataset.kenneyStreamedBuildingInstanceCount = String(
          kitSnapshot.streamedBuildingInstanceCount ?? 0,
        );
        canvas.dataset.kenneyStreamedBuildingFeatureCount = String(
          kitSnapshot.streamedBuildingFeatureCount ?? 0,
        );
        canvas.dataset.kenneyBuildingPresentationErrorCount = String(
          kitSnapshot.buildingPresentationErrorCount ?? 0,
        );
        canvas.dataset.kenneyBuildingReplacementMode =
          kitSnapshot.buildingReplacementMode ?? "bounded-layout";
        canvas.dataset.kenneySkyState = kitSnapshot.skyState;
        canvas.dataset.kenneyCityKitTemplateCount = String(
          kitSnapshot.templateCount,
        );
        canvas.dataset.kenneyVisualGridCellM = String(
          kitSnapshot.visualGridCellM,
        );
        canvas.dataset.kenneyTabletopSurfaceState = "overview-depth-separated";
        canvas.dataset.kenneyTabletopSurfaceTopM = String(
          KENNEY_DIORAMA_SURFACE_TOP_Y_M,
        );
        canvas.dataset.kenneyCameraGridDistance = String(
          KENNEY_OVERVIEW_GRID_DISTANCE,
        );
        canvas.dataset.kenneySkyVisibility =
          kitSnapshot.skyState === "ready" ? "hidden-overview" : "unavailable";
      } catch (caught) {
        kenneyCityKitLoadError = normalizedError(caught);
        if (
          expectedCollisionSchemaVersion === 4 &&
          usesKenneyCityPresentation(manifest)
        ) {
          throw kenneyCityKitLoadError;
        }
        console.error(
          "Vincity retained its canonical building shells because the Kenney presentation failed.",
          kenneyCityKitLoadError,
        );
        canvas.dataset.kenneyCityKitState = "error";
        canvas.dataset.kenneyCityKitMode = "unavailable";
        canvas.dataset.kenneyCityKitCommit = KENNEY_CITY_KIT_COMMIT;
        canvas.dataset.kenneyCityKitInstanceCount = "0";
        canvas.dataset.kenneyCityKitNatureInstanceCount = "0";
        canvas.dataset.kenneyStreamedBuildingInstanceCount = "0";
        canvas.dataset.kenneyStreamedBuildingFeatureCount = "0";
        canvas.dataset.kenneyBuildingPresentationErrorCount = "1";
        canvas.dataset.kenneyBuildingReplacementMode = "fallback-shells";
        canvas.dataset.kenneySkyState = "error";
        canvas.dataset.kenneyCityKitTemplateCount = "0";
        canvas.dataset.kenneyVisualGridCellM = "0";
        canvas.dataset.kenneyCameraGridDistance = "0";
        canvas.dataset.kenneyTabletopSurfaceState = "unavailable";
        canvas.dataset.kenneyTabletopSurfaceTopM = "0";
        canvas.dataset.kenneySkyVisibility = "unavailable";
        canvas.dataset.kenneyCityKitLastError = kenneyCityKitLoadError.message;
      }
    } else {
      canvas.dataset.kenneyCityKitState = "unavailable";
      canvas.dataset.kenneyCityKitMode = "unavailable";
      canvas.dataset.kenneyCityKitInstanceCount = "0";
      canvas.dataset.kenneyCityKitNatureInstanceCount = "0";
      canvas.dataset.kenneyStreamedBuildingInstanceCount = "0";
      canvas.dataset.kenneyStreamedBuildingFeatureCount = "0";
      canvas.dataset.kenneyBuildingPresentationErrorCount = "0";
      canvas.dataset.kenneyBuildingReplacementMode = "unavailable";
      canvas.dataset.kenneySkyState = "unavailable";
      canvas.dataset.kenneyCityKitTemplateCount = "0";
      canvas.dataset.kenneyVisualGridCellM = "0";
      canvas.dataset.kenneyCameraGridDistance = "0";
      canvas.dataset.kenneyTabletopSurfaceState = "unavailable";
      canvas.dataset.kenneyTabletopSurfaceTopM = "0";
      canvas.dataset.kenneySkyVisibility = "unavailable";
    }
    if (usesKenneyCityPresentation(manifest)) {
      try {
        scenicBackdrop = createBabylonScenicBackdrop({
          scene,
          semantic,
          presentationRoot: overviewPresentationRoot,
        });
        const scenicSnapshot = scenicBackdrop.getSnapshot();
        canvas.dataset.scenicBackdropState = scenicSnapshot.state;
        canvas.dataset.scenicSeaState = scenicSnapshot.seaState;
        canvas.dataset.scenicMountainCount = String(
          scenicSnapshot.mountainCount,
        );
        canvas.dataset.scenicGeographicTruth = String(
          scenicSnapshot.geographicTruth,
        );
      } catch (caught) {
        const scenicError = normalizedError(caught);
        console.error(
          "Vincity retained the verified city without its presentation-only scenic backdrop.",
          scenicError,
        );
        scenicBackdrop?.dispose();
        scenicBackdrop = null;
        canvas.dataset.scenicBackdropState = "error";
        canvas.dataset.scenicSeaState = "unavailable";
        canvas.dataset.scenicMountainCount = "0";
        canvas.dataset.scenicGeographicTruth = "false";
        canvas.dataset.scenicBackdropLastError = scenicError.message;
      }
    } else {
      canvas.dataset.scenicBackdropState = "unavailable";
      canvas.dataset.scenicSeaState = "unavailable";
      canvas.dataset.scenicMountainCount = "0";
      canvas.dataset.scenicGeographicTruth = "false";
    }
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
          presentationRoot: overviewPresentationRoot,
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
          presentationRoot: overviewPresentationRoot,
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
      ![2, 3].includes(tileIndex.schemaVersion) ||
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
      expectedCollisionSchemaVersion,
    });
    vehicleFleetSession = createWorldVehicleFleetSession({
      manifest,
      navigation,
      collision,
      checkpoint: initialVehicleFleetCheckpoint,
      riderId: SOLO_RIDER_ID,
      expectedCollisionSchemaVersion,
    });
    renderTiles = createBabylonRenderTileStreamer({
      scene,
      manifest,
      manifestUrl: activeManifestUrl,
      maxConcurrent: 3,
      maxResident: MAX_RESIDENT_RENDER_TILES,
      presentationRoot: overviewPresentationRoot,
      ...(kenneyCityKit
        ? {
            configureContainer: (container, product) =>
              kenneyCityKit.prepareRenderTile(container, product),
          }
        : {}),
      onChange: publishStreamingSnapshot,
    });
    canvas.dataset.worldStreamingResidentLimit = String(
      MAX_RESIDENT_RENDER_TILES,
    );
    const initialSelection = selectWorldTileProducts({
      catalog: productCatalog,
      view: {
        mode: "overview",
        focus: usesKenneyCityPresentation(manifest)
          ? {
              crs: "EPSG:32649",
              eastingM:
                manifest.coordinateSystem.origin.eastingM +
                overviewPresentationFocus.x,
              northingM:
                manifest.coordinateSystem.origin.northingM -
                overviewPresentationFocus.z,
            }
          : movementSession.state.position,
        bounds: renderCatalogBounds,
      },
    });
    // Decode the nearest complete center tile around the initial composition.
    // A single sidecar-backed tile avoids making first paint wait for several
    // hundred off-center building instances. A restored player may be in a
    // different tile, so schema-4 startup also admits every core covering its
    // next collision-query envelope before movement can begin.
    const centerProducts = initialSelection.desired.slice(
      0,
      STARTUP_RENDER_TILE_COUNT,
    );
    if (centerProducts.length === 0) {
      throw new Error(
        "Downtown preview has no render tiles at the initial composition.",
      );
    }
    let initialProducts = centerProducts;
    let initialTraversalResidency = null;
    const initialVehicle = activeWorldVehicle(vehicleFleetSession);
    const initialVehicleArchetype = initialVehicle
      ? vehicleFleetSession.rules.archetypes.find(
          ({ id }) => id === initialVehicle.archetypeId,
        )
      : null;
    if (initialVehicle && !initialVehicleArchetype) {
      throw new Error("The active vehicle has no traversal profile.");
    }
    const initialActorPosition =
      initialVehicle?.position || movementSession.state.position;
    const initialActorClearanceM = initialVehicleArchetype
      ? vehicleTraversalClearanceM(initialVehicleArchetype)
      : walkingTraversalClearanceM();
    if (requiresPresentationTraversalResidency()) {
      initialTraversalResidency = worldTraversalResidency({
        catalog: productCatalog,
        position: initialActorPosition,
        clearanceM: initialActorClearanceM,
        residentTileIds: [],
      });
      if (!initialTraversalResidency.catalogueCovered) {
        throw new Error(
          "The active player collision envelope is outside verified render tiles.",
        );
      }
      const spawnSelection = selectWorldTileProducts({
        catalog: productCatalog,
        view: {
          mode: "overview",
          focus: initialActorPosition,
          bounds: initialTraversalResidency.bounds,
        },
      });
      initialProducts = mergeRenderProductsByTile(
        spawnSelection.required,
        centerProducts,
      );
    }
    renderSelectionSignature = initialProducts
      .map(({ residencyKey }) => residencyKey)
      .join("|");
    renderDesiredProducts = initialProducts;
    canvas.dataset.worldStreamingMode = "overview";
    canvas.dataset.worldStreamingFocusTileId =
      initialSelection.focusTileId || "outside-release";
    canvas.dataset.worldStreamingSkippedCount = String(
      Math.max(0, initialSelection.desired.length - initialProducts.length),
    );
    canvas.dataset.worldStreamingStartupCount = String(initialProducts.length);
    const initialStreaming =
      await renderTiles.setDesiredProducts(initialProducts);
    if (initialStreaming.residentCount === 0) {
      throw new Error(
        initialStreaming.lastError?.message ||
          "No verified downtown render tile could be loaded.",
      );
    }
    if (
      initialTraversalResidency &&
      !worldTraversalResidency({
        catalog: productCatalog,
        position: initialActorPosition,
        clearanceM: initialActorClearanceM,
        residentTileIds: initialStreaming.residentTileIds,
      }).covered
    ) {
      throw new Error(
        initialStreaming.lastError?.message ||
          "The active player presentation tiles could not be loaded.",
      );
    }
    canvas.dataset.worldStreamingStartupResidentCount = String(
      initialStreaming.residentCount,
    );
    vehicleAnchorFactory = createBabylonVehicleAnchorFactory(scene, {
      presentationRoot: overviewPresentationRoot,
    });
    for (const vehicle of vehicleFleetSession.state.vehicles) {
      const presentationProfile = WORLD_VEHICLE_ARCHETYPES[vehicle.archetypeId];
      vehicleAnchorFactory.create({
        vehicleId: vehicle.vehicleId,
        kind: presentationProfile.presentationKind,
      });
    }
    canvas.dataset.vehiclePresentationPolicy = "registered-assets-only";
    canvas.dataset.generatedVehicleMeshCount = String(
      vehicleAnchorFactory.generatedMeshCount,
    );
    ambientTrafficRoutes = createAmbientTrafficRoutes(navigation, {
      vehicleCount: 51,
      seed: `${manifest.releaseId}:${manifest.packId}:ambient-traffic-v2`,
    });
    canvas.dataset.ambientTrafficSmallVehicleCount = String(
      ambientTrafficRoutes.filter(
        ({ trafficKind }) => trafficKind === "small-vehicle",
      ).length,
    );
    canvas.dataset.ambientTrafficCarCount = String(
      ambientTrafficRoutes.filter(({ trafficKind }) => trafficKind === "car")
        .length,
    );
    canvas.dataset.ambientTrafficRequestedCount = String(
      ambientTrafficRoutes.length,
    );
    canvas.dataset.kenneyActorState = "loading";
    canvas.dataset.kenneyPlayerState = "loading";
    canvas.dataset.ambientTrafficState = "loading";
    canvas.dataset.kenneyDrivableCarState = "loading";
    try {
      const car = vehicleFleetSession.state.vehicles.find(
        ({ archetypeId }) => archetypeId === "car",
      );
      kenneyActors = await createBabylonKenneyActors({
        scene,
        baseUrl: window.location.href,
        presentationRoot: overviewPresentationRoot,
        drivableCarAnchor: car ? vehicleAnchorFactory.get(car.vehicleId) : null,
        trafficRoutes: ambientTrafficRoutes,
      });
      const actorSnapshot = kenneyActors.getSnapshot();
      canvas.dataset.kenneyActorState = actorSnapshot.state;
      canvas.dataset.kenneyPlayerState = actorSnapshot.playerState;
      canvas.dataset.kenneyPlayerCount = String(actorSnapshot.playerCount);
      canvas.dataset.kenneyCompanionCount = String(
        actorSnapshot.companionCount,
      );
      canvas.dataset.ambientTrafficState = actorSnapshot.trafficState;
      canvas.dataset.ambientTrafficCount = String(actorSnapshot.trafficCount);
      canvas.dataset.ambientTrafficRequestedCount = String(
        actorSnapshot.trafficRequestedCount,
      );
      canvas.dataset.ambientTrafficFailedCount = String(
        actorSnapshot.trafficFailedCount,
      );
      canvas.dataset.ambientTrafficFailedModelCount = String(
        actorSnapshot.trafficFailedModelCount,
      );
      canvas.dataset.kenneyDrivableCarState = actorSnapshot.drivableCarState;
      canvas.dataset.kenneyDrivableCarAssetBacked = String(
        actorSnapshot.drivableCarAssetBacked,
      );
      canvas.dataset.kenneyOptionalActorFailureCount = String(
        actorSnapshot.optionalFailureCount,
      );
    } catch (caught) {
      const error = normalizedError(caught);
      canvas.dataset.kenneyActorState = "error";
      canvas.dataset.kenneyPlayerState = "error";
      canvas.dataset.kenneyPlayerCount = "0";
      canvas.dataset.kenneyCompanionCount = "0";
      canvas.dataset.ambientTrafficState = "unavailable";
      canvas.dataset.ambientTrafficCount = "0";
      canvas.dataset.ambientTrafficFailedCount = String(
        ambientTrafficRoutes.length,
      );
      canvas.dataset.ambientTrafficFailedModelCount = "0";
      canvas.dataset.kenneyDrivableCarState = "unavailable";
      canvas.dataset.kenneyDrivableCarAssetBacked = "false";
      canvas.dataset.kenneyOptionalActorFailureCount = "0";
      canvas.dataset.kenneyActorLastError = error.message;
      throw error;
    }
    worldLabels = createWorldLabels({
      canvas,
      camera: overviewCamera,
      engine,
      enablePlaceSelection: enableAssetSelection,
      productCatalog,
      scene,
      semantic,
      onPlaceSelected: (featureId) => {
        const selected = describeWorldAsset(semantic.features, featureId);
        if (selected) publishAssetDescriptor(selected);
      },
    });
    worldLabels.setVisibleTileIds(initialStreaming.residentTileIds);
    buildingSamplePreview = createBabylonBuildingSamplePreview({
      scene,
      semantic,
      presentationRoot: overviewPresentationRoot,
    });
    canvas.dataset.worldReleaseId = manifest.releaseId;
    canvas.dataset.worldPackId = manifest.packId;
  } catch (caught) {
    const error = normalizedError(caught);
    console.error("Vincity could not load the verified world pack.", error);
    kenneyActors?.dispose();
    vehicleAnchorFactory?.dispose();
    buildingSamplePreview?.dispose();
    developmentVisualPreview?.dispose();
    curatorVisualPreview?.dispose();
    scenicBackdrop?.dispose();
    renderTiles?.dispose();
    kenneyCityKit?.dispose();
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
  let fixedStepAccumulator = 0;

  function overviewPresentation() {
    return {
      focus: overviewPresentationFocus,
      scale: overviewPresentationScale,
    };
  }

  function canonicalLocalOverviewTarget() {
    const target = overviewCamera.getTarget();
    if (!overviewPresentationRoot || mode !== "overview") {
      return { x: target.x, y: target.y, z: target.z };
    }
    return restoreOverviewPoint(target, overviewPresentation());
  }

  function currentOverviewBounds() {
    return overviewPresentationRoot
      ? presentOverviewBounds(overviewBounds, overviewPresentation())
      : overviewBounds;
  }

  function applyOverviewPresentationScale(
    scale,
    { preserveCanonicalTarget = true } = {},
  ) {
    if (!Number.isFinite(scale) || scale < 0.1 || scale > 1) {
      throw new Error("Overview presentation scale must be from 0.1 to 1.");
    }
    if (!overviewPresentationRoot) {
      overviewPresentationScale = 1;
      return;
    }
    const canonicalTarget = preserveCanonicalTarget
      ? canonicalLocalOverviewTarget()
      : null;
    overviewPresentationScale = scale;
    overviewPresentationRoot.scaling.set(scale, scale, scale);
    overviewPresentationRoot.position.set(
      overviewPresentationFocus.x * (1 - scale),
      0,
      overviewPresentationFocus.z * (1 - scale),
    );
    worldLabels?.setOverviewPresentation(overviewPresentation());
    if (canonicalTarget && mode === "overview") {
      const presentedTarget = presentOverviewPoint(
        canonicalTarget,
        overviewPresentation(),
      );
      overviewCamera.setTarget(
        new Vector3(presentedTarget.x, 0, presentedTarget.z),
        false,
        false,
        true,
      );
    }
    canvas.dataset.overviewPresentationScale = scale.toFixed(4);
    canvas.dataset.overviewLayoutScale = scale.toFixed(4);
  }

  if (usesKenneyCityPresentation(manifest)) {
    const homeTarget = kenneyOverviewTarget(semantic, overviewBounds);
    overviewCamera.setTarget(new Vector3(homeTarget.x, 0, homeTarget.z));
    overviewCamera.radius = overviewHomeRadius(manifest);
    overviewPresentationScale = overviewPresentationScaleForRadius(
      overviewCamera.radius,
    );
    applyOverviewPresentationScale(overviewPresentationScale, {
      preserveCanonicalTarget: false,
    });
    canvas.dataset.overviewPresentationTargetScale =
      overviewPresentationScale.toFixed(4);
    canvas.dataset.overviewPresentationLod = "camera-distance-layout";
    canvas.dataset.overviewPresentationScope = "complete-city-layout";
  }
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
    const presentedOrigin = {
      x: ray.origin.x,
      y: ray.origin.y,
      z: ray.origin.z,
    };
    const origin =
      mode === "overview" && overviewPresentationRoot
        ? restoreOverviewPoint(presentedOrigin, overviewPresentation())
        : presentedOrigin;
    return {
      origin,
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
    let result;
    try {
      result = scene.pick(
        x,
        y,
        (mesh) => Boolean(mesh.metadata?.vincityVehiclePickProxy),
        false,
        scene.activeCamera,
      );
      delete canvas.dataset.vehiclePickLastError;
    } catch (caught) {
      const error = normalizedError(caught);
      canvas.dataset.vehiclePickLastError = error.message;
      console.error("Vincity vehicle picking failed.", error);
      return false;
    }
    const metadata = result?.pickedMesh?.metadata?.vincityVehiclePickProxy;
    if (!result?.hit || !metadata?.vehicleId) {
      if (selectedVehicleId) {
        clearVehicleSelection();
        syncVehicleAnchors();
        updatePlayerReadout();
      }
      return false;
    }
    selectedVehicleId = metadata.vehicleId;
    clearPointRun("selected-vehicle");
    canvas.dataset.selectedVehicleId = selectedVehicleId;
    syncVehicleAnchors();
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
    clearPointRun("selected-asset");
    if (selected.targetKind !== "building" || !selected.targetFeatureId) {
      notify(
        onStatus,
        "Choose a building or a mapped place inside a building to inspect its pending visual.",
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
    if (enableAssetSelection) {
      const ray = screenRay(clientX, clientY);
      const selected = selectWorldAssetFromRay(semantic.features, ray, {
        pointRadiusM:
          mode === "overview"
            ? Math.max(4, Math.min(18, overviewCamera.radius * 0.025))
            : 3,
      });
      if (selected) {
        canvas.dataset.lastTapAction = "asset";
        publishAssetDescriptor(selected);
        return;
      }
    }
    const target = pointRunGroundTarget(clientX, clientY);
    if (target) {
      canvas.dataset.lastTapAction = "ground";
      startPointRun(target);
    } else {
      canvas.dataset.lastTapAction = "no-ground";
    }
  }

  function publishTapSelection(event) {
    const { clientX, clientY } = event;
    try {
      publishAssetSelection(clientX, clientY);
      delete canvas.dataset.tapSelectionLastError;
    } catch (caught) {
      const error = normalizedError(caught);
      canvas.dataset.tapSelectionLastError = error.message;
      console.error("Vincity tap selection failed.", error);
    }
  }

  function clearPointRun(state = "idle") {
    pointRunSession = null;
    canvas.dataset.pointRunState = state;
    delete canvas.dataset.pointRunWaypoint;
    if (state === "idle" || state.startsWith("selected")) {
      delete canvas.dataset.pointRunTargetX;
      delete canvas.dataset.pointRunTargetZ;
      delete canvas.dataset.pointRunWaypointCount;
    }
  }

  function pointRunGroundTarget(clientX, clientY) {
    let target = null;
    if (mode === "overview") {
      const presented = overviewGroundAnchor(clientX, clientY);
      target = overviewPresentationRoot
        ? restoreOverviewPoint(presented, overviewPresentation())
        : presented;
    } else {
      const ray = screenRay(clientX, clientY);
      if (!ray || ray.direction.y >= -1e-6) return null;
      const distanceM = -ray.origin.y / ray.direction.y;
      if (!Number.isFinite(distanceM) || distanceM < 0) return null;
      target = {
        x: ray.origin.x + ray.direction.x * distanceM,
        z: ray.origin.z + ray.direction.z * distanceM,
      };
    }
    if (!Number.isFinite(target?.x) || !Number.isFinite(target?.z)) return null;
    const position = {
      eastingM: movementSession.origin.eastingM + target.x,
      northingM: movementSession.origin.northingM - target.z,
      elevationM: currentPose().y,
    };
    const bounds = movementSession.rules.safeBounds;
    if (
      position.eastingM < bounds.minEastingM ||
      position.eastingM > bounds.maxEastingM ||
      position.northingM < bounds.minNorthingM ||
      position.northingM > bounds.maxNorthingM
    ) {
      return null;
    }
    return target;
  }

  function startPointRun(target) {
    if (transport !== "walking") return false;
    const route = pointRunRouter.route({
      start: currentPose(),
      target,
    });
    if (route.status === "unreachable") {
      clearPointRun("unreachable");
      notify(
        onStatus,
        "That location is not connected by a walking route.",
        "status",
      );
      return false;
    }
    if (route.status === "arrived") {
      clearPointRun("arrived");
      return true;
    }
    pressedKeys.clear();
    pressedTouchActions.clear();
    pointRunSession = { route, waypointIndex: 0 };
    const destination = route.destination;
    canvas.dataset.pointRunState = "running";
    canvas.dataset.pointRunTargetX = destination.x.toFixed(2);
    canvas.dataset.pointRunTargetZ = destination.z.toFixed(2);
    canvas.dataset.pointRunWaypointCount = String(route.waypoints.length);
    canvas.dataset.pointRunWaypoint = "1";
    return true;
  }

  function activePointRunIntent() {
    while (pointRunSession) {
      const { route, waypointIndex } = pointRunSession;
      const target = route.waypoints[waypointIndex];
      const intent = pointRunIntent({
        pose: currentPose(),
        target,
        fixedStepSeconds: movementSession.rules.fixedStepSeconds,
        turnSpeedRadPerSecond: movementSession.rules.turnSpeedRadPerSecond,
      });
      if (intent.status !== "arrived") return intent;
      const nextIndex = waypointIndex + 1;
      if (nextIndex >= route.waypoints.length) {
        clearPointRun("arrived");
        return null;
      }
      pointRunSession = { route, waypointIndex: nextIndex };
      canvas.dataset.pointRunWaypoint = String(nextIndex + 1);
    }
    return null;
  }

  function canonicalOverviewFocus() {
    const target = canonicalLocalOverviewTarget();
    const canonicalTarget = {
      eastingM: manifest.coordinateSystem.origin.eastingM + target.x,
      northingM: manifest.coordinateSystem.origin.northingM - target.z,
    };
    return {
      crs: "EPSG:32649",
      eastingM: Math.max(
        renderCatalogBounds.minEastingM + OVERVIEW_STREAMING_EDGE_INSET_M,
        Math.min(
          renderCatalogBounds.maxEastingM - OVERVIEW_STREAMING_EDGE_INSET_M,
          canonicalTarget.eastingM,
        ),
      ),
      northingM: Math.max(
        renderCatalogBounds.minNorthingM + OVERVIEW_STREAMING_EDGE_INSET_M,
        Math.min(
          renderCatalogBounds.maxNorthingM - OVERVIEW_STREAMING_EDGE_INSET_M,
          canonicalTarget.northingM,
        ),
      ),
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
    const canonicalScale =
      mode === "overview" && overviewPresentationRoot
        ? overviewPresentationScale
        : 1;
    const halfHeightM = Math.max(
      minimumHalfExtentM,
      projectedHalfHeightM / canonicalScale,
    );
    const halfWidthM = Math.max(minimumHalfExtentM, halfHeightM * aspect);
    return {
      crs: "EPSG:32649",
      minEastingM: focus.eastingM - halfWidthM,
      minNorthingM: focus.northingM - halfHeightM,
      maxEastingM: focus.eastingM + halfWidthM,
      maxNorthingM: focus.northingM + halfHeightM,
    };
  }

  function requestTraversalPresentation(position, residency, reason) {
    const streamingSnapshot = renderTiles.getSnapshot();
    const activeResidencyKeys = streamingSnapshot.residentProducts.map(
      ({ residencyKey }) => residencyKey,
    );
    const localSelection = selectWorldTileProducts({
      catalog: productCatalog,
      view: {
        mode: "overview",
        focus: position,
        bounds: residency.bounds,
      },
      activeResidencyKeys,
    });
    const desiredProducts = mergeRenderProductsByTile(
      localSelection.required,
      renderDesiredProducts,
    );
    const signature = desiredProducts
      .map(({ residencyKey }) => residencyKey)
      .join("|");
    const nowMs = window.performance.now();
    if (
      signature === renderSelectionSignature &&
      (streamingSnapshot.pendingCount > 0 || nowMs < traversalRetryNotBeforeMs)
    ) {
      return;
    }
    renderSelectionSignature = signature;
    renderDesiredProducts = desiredProducts;
    traversalRetryNotBeforeMs = nowMs + TRAVERSAL_RETRY_DELAY_MS;
    renderSelectionSequence += 1;
    const selectionSequence = renderSelectionSequence;
    canvas.dataset.worldStreamingSelectionSequence = String(selectionSequence);
    canvas.dataset.worldStreamingSelectionReason = reason;
    void renderTiles
      .setDesiredProducts(desiredProducts)
      .then((snapshot) => {
        if (
          selectionSequence === renderSelectionSequence &&
          snapshot.state === "degraded"
        ) {
          notify(
            onStatus,
            `A required nearby tile is unavailable, so movement remains paused. ${snapshot.lastError?.message || ""}`.trim(),
            "status",
          );
        }
      })
      .catch((caught) => {
        const error = normalizedError(caught);
        console.error("Vincity traversal-tile selection failed.", error);
        if (selectionSequence === renderSelectionSequence) {
          notify(
            onStatus,
            `World streaming warning: ${error.message}`,
            "status",
          );
        }
      });
  }

  function translationHasVisiblePresentation(position, clearanceM, reason) {
    if (!requiresPresentationTraversalResidency()) return true;
    const snapshot = renderTiles.getSnapshot();
    const residency = worldTraversalResidency({
      catalog: productCatalog,
      position,
      clearanceM,
      residentTileIds: snapshot.residentTileIds,
    });
    if (residency.covered) {
      clearTraversalResidencyGate();
      return true;
    }
    const unavailable =
      traversalResidencyGate !== null &&
      snapshot.pendingCount === 0 &&
      residency.missingTileIds.length > 0;
    const state = !residency.catalogueCovered
      ? "outside-release"
      : unavailable
        ? "unavailable"
        : "loading";
    const signature = `${state}:${residency.missingTileIds.join(",")}`;
    if (traversalResidencyGate?.signature !== signature) {
      notify(
        onStatus,
        state === "loading"
          ? "Loading the verified buildings around your character before movement continues…"
          : state === "unavailable"
            ? "This city block is unavailable, so movement is paused before its unrendered collision area."
            : "You reached the edge of the verified city presentation.",
        "status",
      );
    }
    traversalResidencyGate = {
      signature,
      position: {
        crs: "EPSG:32649",
        eastingM: position.eastingM,
        northingM: position.northingM,
      },
      clearanceM,
    };
    canvas.dataset.worldTraversalGateState = state;
    canvas.dataset.worldTraversalGateTileIds =
      residency.missingTileIds.join(",");
    canvas.dataset.movementState =
      state === "loading" ? "streaming" : "limited";
    if (residency.catalogueCovered) {
      requestTraversalPresentation(position, residency, reason);
    }
    return false;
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
    const effectiveFocusTileId =
      selection.focusTileId || selection.desired[0]?.tileId || null;
    canvas.dataset.worldStreamingMode = nextMode;
    canvas.dataset.worldStreamingFocusTileId =
      effectiveFocusTileId || "outside-release";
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
    let desiredProducts = selection.desired.slice(0, MAX_RESIDENT_RENDER_TILES);
    if (traversalResidencyGate) {
      const traversalResidency = worldTraversalResidency({
        catalog: productCatalog,
        position: traversalResidencyGate.position,
        clearanceM: traversalResidencyGate.clearanceM,
        residentTileIds: renderTiles.getSnapshot().residentTileIds,
      });
      if (traversalResidency.catalogueCovered) {
        const traversalSelection = selectWorldTileProducts({
          catalog: productCatalog,
          view: {
            mode: "overview",
            focus: traversalResidencyGate.position,
            bounds: traversalResidency.bounds,
          },
          activeResidencyKeys,
        });
        desiredProducts = mergeRenderProductsByTile(
          traversalSelection.required,
          desiredProducts,
        );
      }
    }
    canvas.dataset.worldStreamingSkippedCount = String(
      Math.max(0, selection.desired.length - desiredProducts.length),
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
    renderDesiredProducts = desiredProducts;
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
    const bounds = currentOverviewBounds();
    canvas.dataset.overviewTargetXM = state.target.x.toFixed(2);
    canvas.dataset.overviewTargetZM = state.target.z.toFixed(2);
    canvas.dataset.overviewRadiusM = state.radiusM.toFixed(2);
    canvas.dataset.overviewAlphaRad = overviewCamera.alpha.toFixed(5);
    canvas.dataset.overviewBetaRad = overviewCamera.beta.toFixed(5);
    canvas.dataset.overviewFovRad = overviewCamera.fov.toFixed(5);
    canvas.dataset.overviewMinXM = bounds.minX.toFixed(2);
    canvas.dataset.overviewMaxXM = bounds.maxX.toFixed(2);
    canvas.dataset.overviewMinZM = bounds.minZ.toFixed(2);
    canvas.dataset.overviewMaxZM = bounds.maxZ.toFixed(2);
    const canonicalTarget = canonicalLocalOverviewTarget();
    canvas.dataset.overviewCanonicalTargetXM = canonicalTarget.x.toFixed(2);
    canvas.dataset.overviewCanonicalTargetZM = canonicalTarget.z.toFixed(2);
  }

  function updateOverviewPresentationLod(deltaSeconds) {
    if (!overviewPresentationRoot) return;
    const targetScale =
      mode === "overview"
        ? overviewPresentationScaleForRadius(overviewCamera.radius)
        : 1;
    const nextScale = approachOverviewPresentationScale({
      currentScale: overviewPresentationScale,
      targetScale,
      deltaSeconds,
    });
    if (Math.abs(nextScale - overviewPresentationScale) > 1e-6) {
      applyOverviewPresentationScale(nextScale);
    }
    canvas.dataset.overviewPresentationScale =
      overviewPresentationScale.toFixed(4);
    canvas.dataset.overviewLayoutScale = overviewPresentationScale.toFixed(4);
    canvas.dataset.overviewPresentationTargetScale = targetScale.toFixed(4);
  }

  function emitOverviewCameraChange(interaction, anchor) {
    overviewInteractionSequence += 1;
    syncOverviewData();
    canvas.dataset.overviewInteraction = interaction;
    canvas.dataset.overviewGesture = interaction;
    canvas.dataset.overviewFollowState = "free";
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
    const bounds = currentOverviewBounds();
    const constrained = clampOverviewState({
      ...current,
      bounds,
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
      bounds: currentOverviewBounds(),
    });
  }

  function zoomOverviewAt(clientX, clientY, zoomFactor, interaction) {
    const anchor = overviewGroundAnchor(clientX, clientY);
    const nextState = zoomOverviewTowardAnchor({
      ...overviewState(),
      anchor,
      zoomFactor,
      bounds: currentOverviewBounds(),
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
      bounds: currentOverviewBounds(),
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
    if (event.timeStamp <= overviewNativeDoubleClickSuppressedUntilMs) return;
    clearPointRun("manual-camera");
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
      suppressPanUntilLift: false,
      groundAnchor: overviewGroundAnchor(event.clientX, event.clientY),
    });
    if (overviewTouchPointers.size >= 2) {
      const [left, right] = overviewTouchPair();
      overviewPinchDistancePx = Math.hypot(right.x - left.x, right.y - left.y);
      for (const pointer of overviewTouchPointers.values()) {
        overviewSuppressedTapPointers.add(pointer.pointerId);
        pointer.suppressPanUntilLift = true;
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
    if (overviewTouchPointers.size === 1) {
      if (pointer.suppressPanUntilLift) {
        event.preventDefault();
        return;
      }
      if (!pointer.moved) return;
      const currentAnchor = overviewGroundAnchor(pointer.x, pointer.y);
      const nextState = panOverviewBetweenAnchors({
        ...overviewState(),
        previousAnchor: pointer.groundAnchor,
        currentAnchor,
        bounds: currentOverviewBounds(),
        minRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM,
        maxRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM,
      });
      applyOverviewState(nextState, "pan", currentAnchor);
      pointer.groundAnchor = overviewGroundAnchor(pointer.x, pointer.y);
      overviewSuppressedTapPointers.add(pointer.pointerId);
      event.preventDefault();
      return;
    }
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
    if (overviewTouchPointers.size === 1) {
      const [remaining] = overviewTouchPointers.values();
      remaining.groundAnchor = overviewGroundAnchor(remaining.x, remaining.y);
    }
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
      clearPointRun("manual-camera");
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
      : WALKING_CAMERA_EYE_HEIGHT_M;
  }

  function currentCameraForwardOffsetM() {
    const vehicle = currentVehicle();
    return vehicle
      ? WORLD_VEHICLE_ARCHETYPES[vehicle.archetypeId].cameraForwardOffsetM
      : WALKING_CAMERA_FORWARD_OFFSET_M;
  }

  function nearestVehicleForPlayer() {
    return currentVehicle()
      ? null
      : nearestWorldVehicle(
          vehicleFleetSession,
          movementSession.state.position,
        );
  }

  function syncVehicleAnchors(deltaSeconds = 0) {
    const nearest = nearestVehicleForPlayer();
    for (const vehicle of vehicleFleetSession.state.vehicles) {
      const anchor = vehicleAnchorFactory.get(vehicle.vehicleId);
      const pose = movementLocalPose(vehicle, vehicleFleetSession.origin);
      const spawn = vehicleFleetSession.rules.spawns.find(
        ({ vehicleId }) => vehicleId === vehicle.vehicleId,
      );
      const parked = vehicle.occupancy.mode === "parked";
      anchor.update({
        x: pose.x,
        y: pose.y - spawn.position.elevationM,
        z: pose.z,
        yawRad: babylonYawFromGridHeading(pose.headingRad),
        speedMps: vehicle.speedMps,
        deltaSeconds,
        parked,
        interactionAvailable: parked,
      });
      anchor.setHighlighted(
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

  function syncOverviewCameraToPlayer({ radiusM = null } = {}) {
    if (mode !== "overview") return null;
    const pose = currentPose();
    const position = currentPosition();
    const wasFollowingPlayer = canvas.dataset.overviewFollowState === "player";
    const target = overviewPresentationRoot
      ? presentOverviewPoint(pose, overviewPresentation())
      : pose;
    overviewCamera.inertialPanningX = 0;
    overviewCamera.inertialPanningY = 0;
    overviewCamera.setTarget(
      new Vector3(target.x, 0, target.z),
      false,
      false,
      true,
    );
    if (Number.isFinite(radiusM)) overviewCamera.radius = radiusM;
    constrainOverviewCamera();
    syncOverviewData();
    canvas.dataset.overviewFollowState = "player";
    const streamingDistanceM = lastPlayerFollowStreamingPosition
      ? Math.hypot(
          position.eastingM - lastPlayerFollowStreamingPosition.eastingM,
          position.northingM - lastPlayerFollowStreamingPosition.northingM,
        )
      : Number.POSITIVE_INFINITY;
    if (
      !wasFollowingPlayer ||
      streamingDistanceM >= PLAYER_FOLLOW_STREAMING_DISTANCE_M
    ) {
      scheduleRenderSelection("overview", position, "player-follow");
      lastPlayerFollowStreamingPosition = position;
    }
    return target;
  }

  function syncActivePlayerCamera() {
    if (mode === "overview") syncOverviewCameraToPlayer();
    else syncStreetCamera();
  }

  function syncCosmeticActors(deltaSeconds = 0) {
    const walkingPose = movementLocalPose(
      movementSession.state,
      movementSession.origin,
    );
    worldLabels?.setPlayerPose(walkingPose, transport === "walking");
    const playerPresentationScale = playerPresentationScaleForMode(mode);
    canvas.dataset.playerPresentationScale = playerPresentationScale.toFixed(2);
    if (!kenneyActors) return;
    cosmeticElapsedSeconds += Math.max(0, Math.min(deltaSeconds, 0.1));
    const player = {
      ...walkingPose,
      headingRad: movementSession.state.headingRad,
      motion: movementSession.state.movement.mode,
    };
    kenneyActors.update({
      player,
      traffic: ambientTrafficPoses(
        ambientTrafficRoutes,
        cosmeticElapsedSeconds,
      ),
      walking: transport === "walking",
      playerPresentationScale,
    });
  }

  function syncMotionShadowPresentation() {
    const presentation = shadowPresentationForMotion({
      transport,
      motion: movementSession.state.movement.mode,
    });
    canvas.dataset.shadowMotionState = presentation.state;
    canvas.dataset.shadowDarkness = presentation.darkness.toFixed(2);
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
    if (
      ["player.walk", "player.sprint"].includes(command.type) &&
      !translationHasVisiblePresentation(
        movementSession.state.position,
        walkingTraversalClearanceM(),
        "walking-residency-gate",
      )
    ) {
      const stopped = dispatchWorldMovement(movementSession, {
        schemaVersion: 1,
        type: "player.stop",
      });
      if (stopped.ok) {
        movementSession = stopped.session;
        checkpointDirty = checkpointDirty || stopped.events.length > 0;
      }
      return false;
    }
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
    if (command.type === "vehicle.drive") {
      const vehicle = currentVehicle();
      const archetype = vehicle
        ? vehicleFleetSession.rules.archetypes.find(
            ({ id }) => id === vehicle.archetypeId,
          )
        : null;
      if (
        vehicle &&
        archetype &&
        !translationHasVisiblePresentation(
          vehicle.position,
          archetype.collisionRadiusM +
            Math.max(
              archetype.maxForwardSpeedMps,
              archetype.maxReverseSpeedMps,
            ) *
              vehicleFleetSession.rules.fixedStepSeconds +
            TRAVERSAL_RESIDENCY_PRECISION_PAD_M,
          "vehicle-residency-gate",
        )
      ) {
        const stopped = dispatchWorldVehicleFleet(vehicleFleetSession, {
          schemaVersion: 1,
          type: "vehicle.stop",
          playerId: SOLO_RIDER_ID,
        });
        if (stopped.ok) {
          vehicleFleetSession = stopped.session;
          checkpointDirty = checkpointDirty || stopped.events.length > 0;
        }
        syncVehicleAnchors();
        return false;
      }
    }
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
      syncVehicleAnchors();
      syncActivePlayerCamera();
      updatePlayerReadout();
      return false;
    }
    vehicleFleetSession = result.session;
    transport = currentVehicle()?.archetypeId || "walking";
    checkpointDirty = checkpointDirty || result.events.length > 0;
    canvas.dataset.movementState =
      Math.abs(currentVehicle()?.speedMps || 0) > 1e-6 ? "riding" : "idle";
    syncVehicleAnchors(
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
      if (
        !insideBounds ||
        !isLocalPoseWalkable(localPose, movementSession.collision)
      ) {
        continue;
      }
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
    clearPointRun("vehicle-action");
    if (transport === "walking") {
      const selected = selectedEntryVehicle();
      const nearest = selected ? null : nearestVehicleForPlayer();
      const entryVehicle =
        selected ||
        (nearest?.canEnter
          ? vehicleFleetSession.state.vehicles.find(
              ({ vehicleId }) => vehicleId === nearest.vehicleId,
            )
          : null);
      const entryArchetype = entryVehicle
        ? vehicleFleetSession.rules.archetypes.find(
            ({ id }) => id === entryVehicle.archetypeId,
          )
        : null;
      if (
        entryVehicle &&
        entryArchetype &&
        !translationHasVisiblePresentation(
          entryVehicle.position,
          vehicleTraversalClearanceM(entryArchetype),
          "vehicle-entry-residency-gate",
        )
      ) {
        return false;
      }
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
      const archetype = vehicleFleetSession.rules.archetypes.find(
        ({ id }) => id === vehicle.archetypeId,
      );
      if (
        !translationHasVisiblePresentation(
          vehicle.position,
          archetype.exitClearanceM +
            WORLD_MOVEMENT_DEFAULTS.playerRadiusM +
            TRAVERSAL_RESIDENCY_PRECISION_PAD_M,
          "vehicle-exit-residency-gate",
        )
      ) {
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
        expectedCollisionSchemaVersion,
      });
      transport = "walking";
    }
    checkpointDirty = true;
    clearInput();
    syncVehicleAnchors();
    syncActivePlayerCamera();
    updatePlayerReadout({ checkpoint: true });
    checkpointDirty = false;
    checkpointAccumulator = 0;
    return true;
  }

  function resetPlayer() {
    clearPointRun("reset");
    if (
      !translationHasVisiblePresentation(
        movementSession.rules.spawn.position,
        walkingTraversalClearanceM(),
        "player-reset-residency-gate",
      )
    ) {
      const vehicle = currentVehicle();
      if (vehicle) {
        const stopped = dispatchWorldVehicleFleet(vehicleFleetSession, {
          schemaVersion: 1,
          type: "vehicle.stop",
          playerId: SOLO_RIDER_ID,
        });
        if (stopped.ok) {
          vehicleFleetSession = stopped.session;
          checkpointDirty = checkpointDirty || stopped.events.length > 0;
        }
      } else {
        const stopped = dispatchWorldMovement(movementSession, {
          schemaVersion: 1,
          type: "player.stop",
        });
        if (stopped.ok) {
          movementSession = stopped.session;
          checkpointDirty = checkpointDirty || stopped.events.length > 0;
        }
      }
      clearInput();
      syncVehicleAnchors();
      return false;
    }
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
    syncVehicleAnchors();
    syncActivePlayerCamera();
    updatePlayerReadout({
      checkpoint: walkingChanged || fleetChanged || transportChanged,
    });
    checkpointDirty = false;
    checkpointAccumulator = 0;
    return true;
  }

  function editableTarget(target) {
    return (
      ["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(target?.tagName) ||
      target?.isContentEditable === true ||
      Boolean(target?.closest?.("dialog[open]"))
    );
  }

  function keyDown(event) {
    if (editableTarget(event.target)) return;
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
    clearPointRun("manual-input");
    pressedKeys.add(event.code);
  }

  function keyUp(event) {
    if (!pressedKeys.has(event.code)) return;
    pressedKeys.delete(event.code);
    const mapped = mapPressedCodesToActions(activeControls, pressedKeys, mode);
    if (mapped.ok && !mapped.actions.includes("reverse-brake")) {
      reverseBrakeNeedsRelease = false;
    }
    event.preventDefault();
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
    clearOverviewInput();
  }

  function pointerDown(event) {
    if (event.button === 0 && event.isPrimary !== false) {
      selectionGesture = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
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
      clearPointRun("manual-camera");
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
      event.type !== "pointercancel";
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
          publishTapSelection(event);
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
      publishTapSelection(event);
    }
  }

  function movementAxis(actions, positiveAction, negativeAction) {
    const positive = actions.includes(positiveAction);
    const negative = actions.includes(negativeAction);
    return Number(positive) - Number(negative);
  }

  function simulateMovementStep() {
    let changed = false;
    const mapped = mapPressedCodesToActions(activeControls, pressedKeys, mode);
    const actions = [
      ...(mapped.ok ? mapped.actions : []),
      ...pressedTouchActions,
    ];
    const hasManualMovement = actions.some((action) =>
      ["forward", "reverse-brake", "turn-left", "turn-right"].includes(action),
    );
    if (hasManualMovement && pointRunSession) {
      clearPointRun("manual-input");
    }
    const pointIntent =
      transport === "walking" && !hasManualMovement
        ? activePointRunIntent()
        : null;
    const keyboardTurn = movementAxis(actions, "turn-right", "turn-left");
    let turnAxis = pointIntent?.turnAxis || keyboardTurn;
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
      const walkAxis =
        pointIntent?.runAxis ||
        movementAxis(actions, "forward", "reverse-brake");
      if (walkAxis !== 0) {
        const moved = applyMovement({
          schemaVersion: 1,
          type:
            walkAxis > 0 && (pointIntent || actions.includes("sprint"))
              ? "player.sprint"
              : "player.walk",
          axis: walkAxis,
        });
        changed = moved || changed;
        if (
          pointIntent &&
          !moved &&
          canvas.dataset.movementState === "blocked"
        ) {
          clearPointRun("blocked");
        }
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
      syncActivePlayerCamera();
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
    const deltaSeconds = Math.min(
      Math.max(engine.getDeltaTime() / 1_000, 0),
      0.1,
    );
    updateMovement();
    updateOverviewPresentationLod(deltaSeconds);
    syncCosmeticActors(deltaSeconds);
    syncMotionShadowPresentation();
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
  await scene.whenReadyAsync();
  await new Promise((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
  });
  canvas.dataset.firstCityFrameState = "ready";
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
    if (pressed) clearPointRun("manual-input");
    if (pressed) pressedTouchActions.add(action);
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
    const presentationTarget = overviewPresentationRoot
      ? presentOverviewPoint(target, overviewPresentation())
      : target;
    const nextState = clampOverviewState({
      target: presentationTarget,
      radiusM: Math.max(
        DEVELOPMENT_VISUAL_INSPECTION_RADIUS_M,
        Math.min(
          DEVELOPMENT_VISUAL_INSPECTION_MAX_RADIUS_M,
          buildingSpanM * DEVELOPMENT_VISUAL_INSPECTION_RADIUS_PER_SPAN,
        ),
      ),
      bounds: currentOverviewBounds(),
      minRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM,
      maxRadiusM: OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM,
    });
    overviewCamera.inertialAlphaOffset = 0;
    overviewCamera.inertialBetaOffset = 0;
    overviewCamera.alpha = DEVELOPMENT_VISUAL_INSPECTION_ALPHA_RAD;
    overviewCamera.beta = DEVELOPMENT_VISUAL_INSPECTION_BETA_RAD;
    applyOverviewState(nextState, interaction, presentationTarget);
    return true;
  }

  function focusDevelopmentVisual(featureId) {
    if (!developmentVisualPreview?.getDevelopmentVisualForFeature(featureId)) {
      return false;
    }
    return focusBuilding(featureId, "development-visual-focus");
  }

  function focusPlayer() {
    const target = syncOverviewCameraToPlayer({
      radiusM: PLAYER_FOCUS_RADIUS_M,
    });
    if (!target) return false;
    emitOverviewCameraChange("player-focus", target);
    canvas.dataset.overviewFollowState = "player";
    return true;
  }

  function setMode(nextMode) {
    if (!["overview", "street"].includes(nextMode)) {
      throw new Error(`Unknown camera mode: ${nextMode}.`);
    }
    if (mode !== nextMode && checkpointDirty) {
      updatePlayerReadout({ checkpoint: true });
      checkpointDirty = false;
      checkpointAccumulator = 0;
    }
    mode = nextMode;
    const kenneySnapshot = kenneyCityKit?.setMode(mode);
    if (kenneySnapshot) {
      canvas.dataset.kenneyCityKitMode = kenneySnapshot.mode;
      canvas.dataset.kenneyTabletopSurfaceState =
        mode === "street" ? "hidden-street" : "overview-depth-separated";
      canvas.dataset.kenneySkyVisibility =
        kenneySnapshot.skyState === "ready"
          ? mode === "street"
            ? "street-background"
            : "hidden-overview"
          : "unavailable";
    }
    applyScenePresentationMode(mode);
    clearInput();
    if (mode === "street") {
      applyOverviewPresentationScale(1, {
        preserveCanonicalTarget: false,
      });
      overviewCamera.detachControl();
      streetCamera.fov = canvas.clientWidth < 520 ? 1.08 : 0.88;
      syncStreetCamera();
      scene.activeCamera = streetCamera;
      worldLabels.setCamera(streetCamera);
      canvas.dataset.overviewFollowState = "inactive";
    } else {
      const pose = currentPose();
      const kenneyTarget = kenneyOverviewTarget(semantic, overviewBounds);
      const target = usesKenneyCityPresentation(manifest)
        ? new Vector3(kenneyTarget.x, 0, kenneyTarget.z)
        : new Vector3(pose.x, 0, pose.z);
      overviewCamera.inertialAlphaOffset = 0;
      overviewCamera.inertialBetaOffset = 0;
      overviewCamera.alpha = OVERVIEW_INITIAL_ALPHA_RAD;
      overviewCamera.beta = OVERVIEW_INITIAL_BETA_RAD;
      overviewCamera.setTarget(target);
      overviewCamera.radius = overviewHomeRadius(manifest);
      constrainOverviewCamera();
      if (overviewPresentationRoot) {
        overviewPresentationScale = overviewPresentationScaleForRadius(
          overviewCamera.radius,
        );
        applyOverviewPresentationScale(overviewPresentationScale, {
          preserveCanonicalTarget: false,
        });
        canvas.dataset.overviewPresentationTargetScale =
          overviewPresentationScale.toFixed(4);
      }
      scene.activeCamera = overviewCamera;
      overviewCamera.attachControl(canvas, true);
      worldLabels.setCamera(overviewCamera);
      canvas.dataset.overviewFollowState = "free";
      lastPlayerFollowStreamingPosition = currentPosition();
    }
    canvas.dataset.shadowCameraMode = mode;
    canvas.dataset.cameraMode = mode;
    canvas.dataset.transport = transport;
    canvas.dataset.movementState = "idle";
    worldLabels.setMode(mode);
    syncOverviewData();
    scheduleRenderSelection(
      mode,
      mode === "street" ? currentPosition() : canonicalOverviewFocus(),
      "camera-mode",
    );
    updatePlayerReadout();
  }

  canvas.dataset.overviewCanonicalMinXM = overviewBounds.minX.toFixed(2);
  canvas.dataset.overviewCanonicalMaxXM = overviewBounds.maxX.toFixed(2);
  canvas.dataset.overviewCanonicalMinZM = overviewBounds.minZ.toFixed(2);
  canvas.dataset.overviewCanonicalMaxZM = overviewBounds.maxZ.toFixed(2);
  canvas.dataset.overviewMinRadiusM =
    OVERVIEW_NAVIGATION_DEFAULTS.minRadiusM.toFixed(2);
  canvas.dataset.overviewMaxRadiusM =
    OVERVIEW_NAVIGATION_DEFAULTS.maxRadiusM.toFixed(2);
  syncOverviewData();
  syncVehicleAnchors();
  syncCosmeticActors();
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
      buildings:
        manifest.coverage?.normalizedFeatureCounts?.building ??
        semantic.features.filter(({ kind }) => kind === "building").length,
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
    focusPlayer,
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
      kenneyActors?.dispose();
      vehicleAnchorFactory.dispose();
      buildingSamplePreview?.dispose();
      developmentVisualPreview?.dispose();
      curatorVisualPreview?.dispose();
      scenicBackdrop?.dispose();
      renderTiles.dispose();
      kenneyCityKit?.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
