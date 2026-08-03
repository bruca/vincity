const test = require("node:test");
const assert = require("node:assert/strict");

test("reverse/brake must be released after braking before reverse engages", async () => {
  const { resolveScooterDriveInput } =
    await import("../src/client/scooterInput.mjs");
  let reverseBrakeNeedsRelease = false;

  let input = resolveScooterDriveInput({
    forward: false,
    reverseBrake: true,
    speedMps: 2,
    reverseBrakeNeedsRelease,
  });
  reverseBrakeNeedsRelease = input.reverseBrakeNeedsRelease;
  assert.deepEqual(input, {
    throttleAxis: 0,
    brakeAxis: 1,
    reverseBrakeNeedsRelease: true,
  });

  input = resolveScooterDriveInput({
    forward: false,
    reverseBrake: true,
    speedMps: 0,
    reverseBrakeNeedsRelease,
  });
  assert.deepEqual(input, {
    throttleAxis: 0,
    brakeAxis: 0,
    reverseBrakeNeedsRelease: true,
  });

  input = resolveScooterDriveInput({
    forward: false,
    reverseBrake: false,
    speedMps: 0,
    reverseBrakeNeedsRelease: input.reverseBrakeNeedsRelease,
  });
  assert.equal(input.reverseBrakeNeedsRelease, false);

  input = resolveScooterDriveInput({
    forward: false,
    reverseBrake: true,
    speedMps: 0,
    reverseBrakeNeedsRelease: input.reverseBrakeNeedsRelease,
  });
  assert.deepEqual(input, {
    throttleAxis: -1,
    brakeAxis: 0,
    reverseBrakeNeedsRelease: false,
  });
});

test("a fresh reverse/brake press at rest selects reverse", async () => {
  const { resolveScooterDriveInput } =
    await import("../src/client/scooterInput.mjs");
  const input = resolveScooterDriveInput({
    forward: false,
    reverseBrake: true,
    speedMps: 0,
    reverseBrakeNeedsRelease: false,
  });

  assert.equal(input.throttleAxis, -1);
  assert.equal(input.brakeAxis, 0);
  assert.equal(input.reverseBrakeNeedsRelease, false);
  assert.equal(Object.isFrozen(input), true);
});

test("forward and overlapping controls preserve braking priority", async () => {
  const { resolveScooterDriveInput } =
    await import("../src/client/scooterInput.mjs");
  const cases = [
    [
      {
        forward: true,
        reverseBrake: false,
        speedMps: 0,
        reverseBrakeNeedsRelease: false,
      },
      { throttleAxis: 1, brakeAxis: 0, reverseBrakeNeedsRelease: false },
    ],
    [
      {
        forward: true,
        reverseBrake: false,
        speedMps: -1,
        reverseBrakeNeedsRelease: false,
      },
      { throttleAxis: 0, brakeAxis: 1, reverseBrakeNeedsRelease: false },
    ],
    [
      {
        forward: true,
        reverseBrake: true,
        speedMps: 0,
        reverseBrakeNeedsRelease: false,
      },
      { throttleAxis: 0, brakeAxis: 1, reverseBrakeNeedsRelease: true },
    ],
  ];

  for (const [input, expected] of cases) {
    assert.deepEqual(resolveScooterDriveInput(input), expected);
  }
});
