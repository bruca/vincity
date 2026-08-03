// @ts-check

import { EngineContractError, deepFreeze } from "../../engine/contracts.mjs";
import { localizeWgs84 } from "../build/projection.mjs";

function fail(code, message) {
  throw new EngineContractError(code, message);
}

function polygonPoints(feature) {
  if (
    feature?.kind !== "building" ||
    !Array.isArray(feature.localGeometry) ||
    feature.localGeometry.length < 4 ||
    feature.localGeometry.some(
      (point) => !Number.isFinite(point?.x) || !Number.isFinite(point?.z),
    )
  ) {
    return null;
  }
  return feature.localGeometry.slice(0, -1);
}

function closestPointOnSegment(point, start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  const ratio =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - start.x) * dx + (point.z - start.z) * dz) /
              lengthSquared,
          ),
        );
  return { x: start.x + dx * ratio, z: start.z + dz * ratio };
}

function closestBoundaryPoint(camera, points) {
  let closest = null;
  for (let index = 0; index < points.length; index += 1) {
    const candidate = closestPointOnSegment(
      camera,
      points[index],
      points[(index + 1) % points.length],
    );
    const distanceM = Math.hypot(
      candidate.x - camera.x,
      candidate.z - camera.z,
    );
    if (!closest || distanceM < closest.distanceM)
      closest = { ...candidate, distanceM };
  }
  return closest;
}

function bearingTo(camera, target) {
  const eastM = target.x - camera.x;
  const northM = camera.z - target.z;
  return ((Math.atan2(eastM, northM) * 180) / Math.PI + 360) % 360;
}

function angularDifference(left, right) {
  return Math.abs(((left - right + 540) % 360) - 180);
}

function defineScene(value) {
  if (
    value?.schemaVersion !== 1 ||
    typeof value.releaseId !== "string" ||
    typeof value.packId !== "string" ||
    value.coordinateSystem?.sourceCrs !== "EPSG:4326" ||
    value.coordinateSystem?.gameplayCrs !== "EPSG:32649" ||
    value.coordinateSystem?.origin?.crs !== "EPSG:32649" ||
    !Number.isFinite(value.coordinateSystem.origin.eastingM) ||
    !Number.isFinite(value.coordinateSystem.origin.northingM) ||
    !Array.isArray(value.features)
  ) {
    fail(
      "invalid_street_imagery_scene",
      "Street imagery matching requires a canonical semantic scene.",
    );
  }
  return value;
}

/**
 * Match each observation to at most one visible canonical building and keep at
 * most the best observation per building. The match is a review proposal, not
 * a geographic or façade fact.
 */
export function matchStreetImageryToBuildings({
  semanticScene: sceneInput,
  observations,
  maximumDistanceM = 72,
}) {
  const scene = defineScene(sceneInput);
  if (
    !Array.isArray(observations) ||
    observations.length > 100 ||
    !Number.isFinite(maximumDistanceM) ||
    maximumDistanceM < 5 ||
    maximumDistanceM > 100
  ) {
    fail(
      "invalid_street_imagery_match",
      "Street imagery matching inputs exceed their limits.",
    );
  }
  const buildings = scene.features
    .map((feature) => ({ feature, points: polygonPoints(feature) }))
    .filter(({ points }) => points);
  const bestByFeature = new Map();

  for (const observation of observations) {
    if (
      observation?.position?.crs !== "EPSG:4326" ||
      !Number.isFinite(observation.position.longitude) ||
      !Number.isFinite(observation.position.latitude) ||
      !Number.isFinite(observation.headingDeg) ||
      !Number.isFinite(observation.fieldOfViewDeg)
    ) {
      fail(
        "invalid_street_imagery_match",
        "Street imagery observations require position and view metadata.",
      );
    }
    const camera = localizeWgs84(
      [observation.position.longitude, observation.position.latitude],
      scene.coordinateSystem.origin,
    );
    let best = null;
    for (const { feature, points } of buildings) {
      const target = closestBoundaryPoint(camera, points);
      if (
        !target ||
        target.distanceM < 1.5 ||
        target.distanceM > maximumDistanceM
      )
        continue;
      const bearingDeg = bearingTo(camera, target);
      const angleDeg = angularDifference(observation.headingDeg, bearingDeg);
      const isPanorama = observation.fieldOfViewDeg >= 300;
      if (
        !isPanorama &&
        angleDeg > Math.min(80, observation.fieldOfViewDeg / 2 + 12)
      )
        continue;
      const score = Number(
        (
          target.distanceM / maximumDistanceM +
          (isPanorama
            ? 0
            : angleDeg / Math.max(20, observation.fieldOfViewDeg / 2))
        ).toFixed(6),
      );
      if (
        !best ||
        score < best.score ||
        (score === best.score && feature.id < best.featureId)
      ) {
        best = {
          featureId: feature.id,
          observation,
          cameraLocal: { x: camera.x, z: camera.z },
          targetLocal: { x: target.x, z: target.z },
          distanceM: Number(target.distanceM.toFixed(3)),
          bearingDeg: Number(bearingDeg.toFixed(3)),
          viewDeltaDeg: Number(angleDeg.toFixed(3)),
          score,
        };
      }
    }
    if (!best) continue;
    const current = bestByFeature.get(best.featureId);
    if (
      !current ||
      best.score < current.score ||
      (best.score === current.score &&
        best.observation.itemId < current.observation.itemId)
    ) {
      bestByFeature.set(best.featureId, best);
    }
  }

  return deepFreeze({
    schemaVersion: 1,
    worldReleaseId: scene.releaseId,
    packId: scene.packId,
    status:
      bestByFeature.size > 0 ? "review-proposals" : "no-licensed-imagery-match",
    assignments: [...bestByFeature.values()].sort((left, right) =>
      left.featureId.localeCompare(right.featureId),
    ),
  });
}
