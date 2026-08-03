const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

function dockerStage(source, name) {
  const marker = ` AS ${name}`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `Dockerfile is missing the ${name} stage.`);
  const stageStart = source.lastIndexOf("FROM ", start);
  const nextStage = source.indexOf("\nFROM ", start);
  return source.slice(stageStart, nextStage === -1 ? undefined : nextStage);
}

test("world-builder image contains its local runtime dependencies and stays base-only", () => {
  const source = fs.readFileSync("Dockerfile", "utf8");
  const stage = dockerStage(source, "world-builder");

  for (const copy of [
    "src/ ./src/",
    "scripts/build-world.js ./scripts/build-world.js",
    "scripts/validate-data-sources.js ./scripts/validate-data-sources.js",
    "scripts/run-foundry-job.js ./scripts/run-foundry-job.js",
    "data/foundry/ ./data/foundry/",
    "data/world/ ./data/world/",
  ]) {
    assert.match(stage, new RegExp(`^COPY .*${copy}$`, "m"));
  }
  assert.match(stage, /^USER node$/m);
  assert.match(stage, /^CMD \["node", "scripts\/build-world\.js"\]$/m);
  assert.doesNotMatch(stage, /--development-visual-preview/);
});
