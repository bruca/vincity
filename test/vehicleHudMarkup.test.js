const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(projectRoot, "index.html"), "utf8");
const styles = fs.readFileSync(
  path.join(projectRoot, "src/client/styles.css"),
  "utf8",
);

test("vehicle HUD exposes generic entry and nearest-vehicle status hooks", () => {
  assert.match(html, /id="nearest-vehicle-hint"/);
  assert.match(html, /id="toggle-vehicle-button"/);
  assert.match(html, /id="toggle-vehicle-label"/);
  assert.match(html, /aria-describedby="nearest-vehicle-hint"/);
  assert.match(html, /aria-controls="transport-state"/);
  assert.doesNotMatch(html, /toggle-scooter-(?:button|label)/);
});

test("vehicle HUD publishes a complete touch-control action contract", () => {
  assert.match(
    html,
    /id="vehicle-touch-controls"[\s\S]*?role="group"[\s\S]*?hidden/,
  );
  const actions = [...html.matchAll(/data-vehicle-control="([^"]+)"/g)].map(
    ([, action]) => action,
  );
  assert.deepEqual(actions, [
    "left",
    "forward",
    "brake-reverse",
    "right",
    "enter-exit",
  ]);
  for (const id of [
    "vehicle-touch-left",
    "vehicle-touch-forward",
    "vehicle-touch-brake-reverse",
    "vehicle-touch-right",
    "vehicle-touch-enter-exit",
  ]) {
    assert.match(html, new RegExp(`id="${id}"[\\s\\S]*?aria-label="[^"]+"`));
  }
});

test("vehicle touch controls retain hidden semantics and touch-size styling", () => {
  assert.match(
    styles,
    /\.vehicle-touch-controls\[hidden\]\s*{[^}]*display:\s*none/s,
  );
  assert.match(
    styles,
    /\.vehicle-touch-button\s*{[^}]*min-height:\s*3rem[^}]*touch-action:\s*manipulation/s,
  );
  assert.match(styles, /\.vehicle-touch-button\[data-active="true"\]/);
  assert.match(
    styles,
    /@media \(max-width:\s*520px\)[\s\S]*\.vehicle-touch-button--enter/,
  );
});

test("top-down view exposes character movement, location, and compact view controls", () => {
  assert.match(
    html,
    /id="overview-movement-controls"[\s\S]*?aria-label="Top-down character movement"[\s\S]*?hidden/,
  );
  for (const action of [
    "turn-left",
    "forward",
    "reverse-brake",
    "turn-right",
  ]) {
    assert.match(
      html,
      new RegExp(
        `id="overview-movement-controls"[\\s\\S]*?data-touch-movement="${action}"`,
      ),
    );
  }
  assert.match(
    html,
    /id="locate-player-button"[\s\S]*?aria-label="Find my character on the map"/,
  );
  assert.match(html, /class="map-action-dock"/);
  assert.match(
    html,
    /id="overview-button"[\s\S]*?>[\s\S]*?<small>Map<\/small>/,
  );
  assert.match(html, /id="street-button"[\s\S]*?>[\s\S]*?<small>3D<\/small>/);
  assert.match(html, /id="world-summary"[\s\S]*?hidden/);
  assert.match(styles, /\.world-summary\[hidden\]\s*{[^}]*display:\s*none/s);
  assert.match(styles, /\.map-action-dock\s*{[^}]*bottom:\s*0\.8rem/s);
  assert.match(styles, /\.game-panel\s*{[^}]*background:\s*transparent/s);
});
