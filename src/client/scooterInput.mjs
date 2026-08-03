// @ts-check

/**
 * Converts held street controls into one deterministic scooter drive input.
 * A reverse/brake press that starts while the scooter is moving is a brake
 * until that control is released, even after speed reaches zero.
 *
 * @param {{
 *   forward: boolean,
 *   reverseBrake: boolean,
 *   speedMps: number,
 *   reverseBrakeNeedsRelease: boolean,
 * }} input
 */
export function resolveScooterDriveInput(input) {
  const { forward, reverseBrake, speedMps } = input;
  let reverseBrakeNeedsRelease = input.reverseBrakeNeedsRelease;
  let throttleAxis = 0;
  let brakeAxis = 0;

  if (!reverseBrake) reverseBrakeNeedsRelease = false;

  if (forward && reverseBrake) {
    brakeAxis = 1;
    reverseBrakeNeedsRelease = true;
  } else if (forward) {
    if (speedMps < 0) brakeAxis = 1;
    else throttleAxis = 1;
  } else if (reverseBrake) {
    if (speedMps > 0 || reverseBrakeNeedsRelease) {
      brakeAxis = speedMps === 0 ? 0 : 1;
      reverseBrakeNeedsRelease = true;
    } else {
      throttleAxis = -1;
    }
  }

  return Object.freeze({
    throttleAxis,
    brakeAxis,
    reverseBrakeNeedsRelease,
  });
}
