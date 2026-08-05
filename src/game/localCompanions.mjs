// @ts-check

const TAU = Math.PI * 2;

function finitePose(pose) {
  return (
    pose &&
    typeof pose === "object" &&
    Number.isFinite(pose.x) &&
    Number.isFinite(pose.y) &&
    Number.isFinite(pose.z) &&
    Number.isFinite(pose.headingRad)
  );
}

function normalizedHeading(value) {
  return ((value % TAU) + TAU) % TAU;
}

function companionPose(player, behindM, rightM, phase, elapsedSeconds) {
  const sway = Math.sin(elapsedSeconds * 0.7 + phase) * 0.38;
  const breathing = Math.sin(elapsedSeconds * 1.4 + phase) * 0.025;
  const forwardX = Math.sin(player.headingRad);
  const forwardZ = -Math.cos(player.headingRad);
  const rightX = Math.cos(player.headingRad);
  const rightZ = Math.sin(player.headingRad);
  const lateral = rightM + sway;
  const x = player.x - forwardX * behindM + rightX * lateral;
  const z = player.z - forwardZ * behindM + rightZ * lateral;
  const headingRad = normalizedHeading(
    Math.atan2(player.x - x, -(player.z - z)),
  );
  return Object.freeze({ x, y: player.y + breathing, z, headingRad });
}

/**
 * Deterministic cosmetic companion targets. These poses are deliberately not
 * authoritative gameplay state and are never persisted or sent online.
 */
export function localCompanionPoses({ player, elapsedSeconds }) {
  if (!finitePose(player) || !Number.isFinite(elapsedSeconds)) {
    throw new TypeError(
      "Local companion input must contain a finite pose and time.",
    );
  }
  return Object.freeze([
    Object.freeze({
      id: "dog",
      ...companionPose(player, 1.9, 1.05, 0.35, elapsedSeconds),
    }),
    Object.freeze({
      id: "cat",
      ...companionPose(player, 2.75, -1.25, 2.1, elapsedSeconds),
    }),
  ]);
}
