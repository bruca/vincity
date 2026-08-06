// @ts-check

import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader.js";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode.js";
import "@babylonjs/loaders/glTF/index.js";
import { createVerifiedKenneyDependencyUrlResolver } from "./babylonKenneyCityKit.mjs";
import { loadVerifiedKenneyAssetCatalogue } from "./kenneyAssetCatalogue.mjs";

const MODEL_IDS = Object.freeze({
  player: "characters:variant-b",
  drivableCar: "cars:sedan",
});
const TRAFFIC_MODEL_IDS = new Set([
  "cars:sedan",
  "cars:taxi",
  "cars:hatchback-sports",
]);
const TARGET_DIMENSIONS = Object.freeze({
  player: { width: 0.95, height: 1.72, length: 0.82 },
  car: { width: 1.72, height: 1.48, length: 3.72 },
});

function normalizedError(value) {
  return value instanceof Error
    ? value
    : new Error(typeof value === "string" ? value : "Kenney actors failed.");
}

async function sha256Hex(bytes, cryptoImpl) {
  const digest = await cryptoImpl.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function defaultFetchAsset(descriptor, fetchImpl) {
  const response = await fetchImpl(descriptor.url, {
    cache: "no-cache",
    credentials: "same-origin",
    redirect: "error",
  });
  if (!response.ok)
    throw new Error(`${descriptor.id} returned ${response.status}.`);
  if (response.url && response.url !== descriptor.url) {
    throw new Error(`${descriptor.id} was redirected.`);
  }
  return response.arrayBuffer();
}

function defaultLoadContainer(bytes, scene, descriptor, dependencies) {
  return LoadAssetContainerAsync(new Uint8Array(bytes), scene, {
    rootUrl: new URL("./", descriptor.url).href,
    pluginExtension: ".glb",
    name: descriptor.id,
    pluginOptions: {
      gltf: {
        preprocessUrlAsync: createVerifiedKenneyDependencyUrlResolver({
          descriptor,
          modelUrl: descriptor.url,
          dependencyObjectUrls: dependencies,
        }),
      },
    },
  });
}

function descriptorDimensions(descriptor) {
  const { min, max } = descriptor.bounds;
  return {
    width: max[0] - min[0],
    height: max[1] - min[1],
    length: max[2] - min[2],
  };
}

function scaleFor(descriptor, target) {
  const source = descriptorDimensions(descriptor);
  return {
    x: target.width / source.width,
    y: target.height / source.height,
    z: target.length / source.length,
  };
}

function disposeBestEffort(value) {
  try {
    value?.dispose?.();
  } catch {
    // Release the remaining adapter resources.
  }
}

function animationByName(animationGroups, name) {
  return animationGroups.find(
    (group) => group.name === name || group.name.endsWith(`:${name}`),
  );
}

function instantiate({
  scene,
  container,
  descriptor,
  instanceId,
  targetDimensions,
  parent,
  vehiclePickProxy = null,
}) {
  const instance = container.instantiateModelsToScene(
    (name) => `${instanceId}:${name}`,
    false,
    { doNotInstantiate: false },
  );
  if (!Array.isArray(instance?.rootNodes) || instance.rootNodes.length < 1) {
    throw new Error(`${instanceId} could not be instantiated.`);
  }
  const wrapper = new TransformNode(instanceId, scene);
  wrapper.parent = parent;
  const scaling = scaleFor(descriptor, targetDimensions);
  wrapper.scaling.set(scaling.x, scaling.y, scaling.z);
  wrapper.metadata = Object.freeze({
    vincityCosmeticActor: {
      schemaVersion: 1,
      instanceId,
      assetId: descriptor.id,
      geographicTruth: false,
      collision: "none",
    },
  });
  for (const root of instance.rootNodes) root.parent = wrapper;
  for (const mesh of wrapper.getChildMeshes()) {
    mesh.isPickable = Boolean(vehiclePickProxy);
    if (vehiclePickProxy) {
      mesh.metadata = {
        ...(mesh.metadata && typeof mesh.metadata === "object"
          ? mesh.metadata
          : {}),
        vincityVehiclePickProxy: {
          schemaVersion: 1,
          vehicleId: vehiclePickProxy.vehicleId,
          kind: vehiclePickProxy.kind,
          presentationOnly: true,
          source: "registered-asset-mesh",
        },
      };
    }
    mesh.receiveShadows = false;
  }
  let activeAnimation = null;
  const animationGroups = instance.animationGroups ?? [];
  return {
    wrapper,
    setAnimation(name) {
      if (activeAnimation === name) return;
      for (const group of animationGroups) group.stop();
      const selected =
        animationByName(animationGroups, name) ??
        animationByName(animationGroups, "idle");
      selected?.start(true, 1);
      activeAnimation = name;
    },
    setPresentationScale(scale) {
      wrapper.scaling.set(
        scaling.x * scale,
        scaling.y * scale,
        scaling.z * scale,
      );
    },
    dispose() {
      for (const group of animationGroups) disposeBestEffort(group);
      disposeBestEffort(wrapper);
    },
  };
}

function setPose(actor, pose, { forwardAxisCorrection = Math.PI } = {}) {
  actor.wrapper.position.set(pose.x, pose.y, pose.z);
  actor.wrapper.rotationQuaternion = null;
  actor.wrapper.rotation.set(0, -pose.headingRad + forwardAxisCorrection, 0);
}

function finitePose(pose) {
  return (
    pose &&
    Number.isFinite(pose.x) &&
    Number.isFinite(pose.y) &&
    Number.isFinite(pose.z) &&
    Number.isFinite(pose.headingRad)
  );
}

/**
 * Loads the exact registered character and car models. Everything here
 * is cosmetic; movement, collision, saves, and vehicle authority stay inward.
 */
export async function createBabylonKenneyActors({
  scene,
  baseUrl = globalThis.location?.href,
  presentationRoot = null,
  drivableCarAnchor = null,
  trafficRoutes = [],
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  loadCatalogue = () =>
    loadVerifiedKenneyAssetCatalogue({ baseUrl, fetchImpl, cryptoImpl }),
  fetchAsset = null,
  loadContainer = defaultLoadContainer,
  createObjectUrl = (blob) => globalThis.URL.createObjectURL(blob),
  revokeObjectUrl = (url) => globalThis.URL.revokeObjectURL(url),
}) {
  if (
    !scene ||
    typeof baseUrl !== "string" ||
    (presentationRoot !== null && typeof presentationRoot !== "object") ||
    (drivableCarAnchor !== null &&
      (typeof drivableCarAnchor !== "object" ||
        !drivableCarAnchor.root ||
        typeof drivableCarAnchor.vehicleId !== "string" ||
        typeof drivableCarAnchor.kind !== "string")) ||
    !Array.isArray(trafficRoutes) ||
    trafficRoutes.length > 12 ||
    typeof cryptoImpl?.subtle?.digest !== "function" ||
    typeof loadCatalogue !== "function" ||
    (fetchAsset !== null && typeof fetchAsset !== "function") ||
    typeof loadContainer !== "function" ||
    typeof createObjectUrl !== "function" ||
    typeof revokeObjectUrl !== "function"
  ) {
    throw new Error("The Kenney actor adapter ports are invalid.");
  }
  const readAsset =
    fetchAsset ?? ((descriptor) => defaultFetchAsset(descriptor, fetchImpl));
  const catalogue = await loadCatalogue({ baseUrl });
  const requestedIds = new Set(Object.values(MODEL_IDS));
  for (const route of trafficRoutes) {
    if (
      !TRAFFIC_MODEL_IDS.has(route?.modelId) ||
      typeof route.id !== "string"
    ) {
      throw new Error("Ambient traffic requested an unsupported Kenney car.");
    }
    requestedIds.add(route.modelId);
  }
  const models = [...requestedIds].map((id) => {
    const descriptor = catalogue?.assetsById?.[id];
    if (!descriptor || descriptor.mediaType !== "model/gltf-binary") {
      throw new Error(`The verified Kenney catalogue is missing ${id}.`);
    }
    return descriptor;
  });
  const dependencies = [
    ...new Set(models.flatMap(({ dependencies: values }) => values)),
  ].map((id) => {
    const descriptor = catalogue.assetsById[id];
    if (!descriptor || descriptor.mediaType !== "image/png") {
      throw new Error(`The verified Kenney catalogue is missing ${id}.`);
    }
    return descriptor;
  });

  const containers = new Map();
  const dependencyUrls = new Map();
  const ownedObjectUrls = new Set();
  const actors = new Map();
  let disposed = false;
  const disposeLoaded = () => {
    for (const actor of actors.values()) actor.dispose();
    actors.clear();
    for (const container of containers.values()) disposeBestEffort(container);
    containers.clear();
    for (const url of ownedObjectUrls) {
      try {
        revokeObjectUrl(url);
      } catch {
        // Continue revoking verified dependency URLs.
      }
    }
    ownedObjectUrls.clear();
    dependencyUrls.clear();
  };

  try {
    for (const descriptor of dependencies) {
      const bytes = await readAsset(descriptor);
      if (
        bytes.byteLength !== descriptor.bytes ||
        (await sha256Hex(bytes, cryptoImpl)) !== descriptor.sha256
      ) {
        throw new Error(`${descriptor.id} failed its integrity check.`);
      }
      const objectUrl = createObjectUrl(
        new Blob([bytes], { type: descriptor.mediaType }),
      );
      ownedObjectUrls.add(objectUrl);
      dependencyUrls.set(descriptor.id, objectUrl);
    }
    for (const descriptor of models) {
      const bytes = await readAsset(descriptor);
      if (
        bytes.byteLength !== descriptor.bytes ||
        (await sha256Hex(bytes, cryptoImpl)) !== descriptor.sha256
      ) {
        throw new Error(`${descriptor.id} failed its integrity check.`);
      }
      const admittedDependencies = new Map(
        descriptor.dependencies.map((id) => [
          catalogue.assetsById[id].url,
          dependencyUrls.get(id),
        ]),
      );
      const container = await loadContainer(
        bytes,
        scene,
        descriptor,
        admittedDependencies,
      );
      if (
        !container ||
        typeof container.instantiateModelsToScene !== "function"
      ) {
        throw new Error(`${descriptor.id} did not load as a reusable model.`);
      }
      containers.set(descriptor.id, container);
    }

    const create = (
      instanceId,
      assetId,
      targetDimensions,
      parent = presentationRoot,
      vehiclePickProxy = null,
    ) => {
      const descriptor = catalogue.assetsById[assetId];
      const actor = instantiate({
        scene,
        container: containers.get(assetId),
        descriptor,
        instanceId,
        targetDimensions,
        parent,
        vehiclePickProxy,
      });
      actors.set(instanceId, actor);
      return actor;
    };
    create(
      "local-player-character",
      MODEL_IDS.player,
      TARGET_DIMENSIONS.player,
    );
    if (drivableCarAnchor) {
      const car = create(
        "local-drivable-car-model",
        MODEL_IDS.drivableCar,
        TARGET_DIMENSIONS.car,
        drivableCarAnchor.root,
        {
          vehicleId: drivableCarAnchor.vehicleId,
          kind: drivableCarAnchor.kind,
        },
      );
      car.wrapper.rotation.y = Math.PI;
    }
    for (const route of trafficRoutes) {
      create(route.id, route.modelId, TARGET_DIMENSIONS.car, presentationRoot);
    }
  } catch (caught) {
    disposeLoaded();
    throw normalizedError(caught);
  }

  return Object.freeze({
    getSnapshot() {
      return Object.freeze({
        schemaVersion: 1,
        state: disposed ? "disposed" : "ready",
        playerCount: disposed ? 0 : 1,
        companionCount: 0,
        trafficCount: disposed ? 0 : trafficRoutes.length,
        drivableCarAssetBacked: !disposed && Boolean(drivableCarAnchor),
      });
    },
    getRoot(instanceId) {
      return actors.get(instanceId)?.wrapper ?? null;
    },
    update({ player, traffic, walking, playerPresentationScale = 1 }) {
      if (disposed) throw new Error("The Kenney actor adapter is disposed.");
      if (
        !finitePose(player) ||
        !["stopped", "turning", "walking", "sprinting"].includes(
          player.motion,
        ) ||
        !Array.isArray(traffic) ||
        traffic.length !== trafficRoutes.length ||
        traffic.some(
          (pose) =>
            !finitePose(pose) ||
            typeof pose.id !== "string" ||
            !TRAFFIC_MODEL_IDS.has(pose.modelId),
        ) ||
        typeof walking !== "boolean" ||
        !Number.isFinite(playerPresentationScale) ||
        playerPresentationScale < 0.5 ||
        playerPresentationScale > 1.25
      ) {
        throw new Error("The Kenney actor update is invalid.");
      }
      const playerActor = actors.get("local-player-character");
      setPose(playerActor, player);
      playerActor.setPresentationScale(playerPresentationScale);
      playerActor.wrapper.setEnabled(walking);
      playerActor.setAnimation(
        player.motion === "sprinting"
          ? "sprint"
          : player.motion === "stopped" || player.motion === "turning"
            ? "idle"
            : "walk",
      );
      for (const pose of traffic) {
        const actor = actors.get(pose.id);
        if (!actor) throw new Error("The Kenney traffic pose is invalid.");
        setPose(actor, pose);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeLoaded();
    },
  });
}

export const KENNEY_ACTOR_ASSET_IDS = Object.freeze({
  ...MODEL_IDS,
  traffic: Object.freeze([...TRAFFIC_MODEL_IDS]),
});
