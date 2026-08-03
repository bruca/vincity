// @ts-check

import { randomBytes } from "node:crypto";

const CROCKFORD_BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function encode(value, length) {
  let remaining = value;
  let output = "";
  for (let index = 0; index < length; index += 1) {
    output = CROCKFORD_BASE32[Number(remaining % 32n)] + output;
    remaining /= 32n;
  }
  return output;
}

/** Creates an opaque 26-character ULID without adding a runtime dependency. */
export function createUlid({
  now = Date.now,
  randomBytesFactory = randomBytes,
} = {}) {
  const timestamp = now();
  if (
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0 ||
    timestamp > 281_474_976_710_655
  ) {
    throw new TypeError("ULID clock returned an invalid timestamp.");
  }
  const random = randomBytesFactory(10);
  if (!Buffer.isBuffer(random) || random.length !== 10) {
    throw new TypeError("ULID random source must return exactly 10 bytes.");
  }
  let randomness = 0n;
  for (const byte of random) randomness = randomness * 256n + BigInt(byte);
  return `${encode(BigInt(timestamp), 10)}${encode(randomness, 16)}`;
}
