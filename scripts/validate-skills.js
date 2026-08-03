#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");

const EXPECTED_SKILLS = Object.freeze([
  "vincity-backend",
  "vincity-content",
  "vincity-devops",
  "vincity-engine",
  "vincity-frontend",
  "vincity-gameplay",
  "vincity-multiplayer",
  "vincity-qa",
  "vincity-release",
  "vincity-security",
  "vincity-world-data",
]);

const skillsRoot = path.resolve(__dirname, "..", ".agents", "skills");

function readRegularFile(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`${file} must be a regular file.`);
  }
  return fs.readFileSync(file, "utf8");
}

function parseYaml(source, label) {
  try {
    return YAML.parse(source);
  } catch (error) {
    throw new Error(`${label} contains invalid YAML: ${error.message}`);
  }
}

if (!fs.existsSync(skillsRoot)) {
  throw new Error("The .agents/skills directory is required.");
}

const skillDirectories = fs
  .readdirSync(skillsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const missing = EXPECTED_SKILLS.filter(
  (skill) => !skillDirectories.includes(skill),
);
const unexpected = skillDirectories.filter(
  (skill) => !EXPECTED_SKILLS.includes(skill),
);
if (missing.length || unexpected.length) {
  throw new Error(
    `Skill inventory mismatch. Missing: ${missing.join(", ") || "none"}. Unexpected: ${unexpected.join(", ") || "none"}.`,
  );
}

for (const directory of skillDirectories) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(directory)) {
    throw new Error(`Invalid skill directory name: ${directory}`);
  }
  const skillDirectory = path.join(skillsRoot, directory);
  if (fs.lstatSync(skillDirectory).isSymbolicLink()) {
    throw new Error(`${directory} may not be a symbolic link.`);
  }

  const skillPath = path.join(skillDirectory, "SKILL.md");
  const agentPath = path.join(skillDirectory, "agents", "openai.yaml");
  if (!fs.existsSync(skillPath) || !fs.existsSync(agentPath)) {
    throw new Error(
      `${directory} must include SKILL.md and agents/openai.yaml.`,
    );
  }

  const skillSource = readRegularFile(skillPath);
  const frontmatter = skillSource.match(/^---\n([\s\S]+?)\n---\n/);
  if (!frontmatter) {
    throw new Error(`${directory}/SKILL.md has no YAML frontmatter.`);
  }
  const metadata = parseYaml(frontmatter[1], `${directory}/SKILL.md`);
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error(`${directory} frontmatter must be a YAML object.`);
  }
  if (metadata?.name !== directory) {
    throw new Error(`${directory} has a mismatched skill name.`);
  }
  if (
    typeof metadata.description !== "string" ||
    metadata.description.length < 40 ||
    metadata.description.length > 500 ||
    /\bTODO\b/i.test(metadata.description)
  ) {
    throw new Error(
      `${directory} needs a complete 40-500 character description.`,
    );
  }
  if (Object.keys(metadata).sort().join(",") !== "description,name") {
    throw new Error(
      `${directory} frontmatter may contain only name and description.`,
    );
  }
  const instructions = skillSource.slice(frontmatter[0].length).trim();
  if (instructions.length < 160 || /\bTODO\b/i.test(instructions)) {
    throw new Error(`${directory} needs complete task instructions.`);
  }

  const agent = parseYaml(
    readRegularFile(agentPath),
    `${directory}/agents/openai.yaml`,
  );
  const interfaceData = agent?.interface;
  if (
    typeof interfaceData?.display_name !== "string" ||
    !interfaceData.display_name.trim() ||
    typeof interfaceData?.short_description !== "string" ||
    interfaceData.short_description.length < 10 ||
    interfaceData.short_description.length > 120 ||
    typeof interfaceData?.default_prompt !== "string" ||
    !interfaceData.default_prompt.includes(`$${directory}`) ||
    /\bTODO\b/i.test(JSON.stringify(interfaceData))
  ) {
    throw new Error(`${directory} has incomplete agent interface metadata.`);
  }
}

console.log(`Validated ${skillDirectories.length} Vincity project skills.`);
