import fs from "node:fs";

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function validatePair(coreManifestPath, runtimeManifestPath) {
  const core = readJson(coreManifestPath);
  const runtime = readJson(runtimeManifestPath);
  const expectedSkill = core.skill || core.name;
  if (expectedSkill !== "yonbip-ue-design-draft-generator") {
    throw new Error(`unsupported skill: ${expectedSkill}`);
  }
  if (core.runtimeVersion !== runtime.version) {
    throw new Error(`runtime version mismatch: expected ${core.runtimeVersion}, got ${runtime.version}`);
  }
  return {
    skill: expectedSkill,
    skillVersion: core.skillVersion,
    runtimeVersion: runtime.version,
    valid: true,
  };
}

if (process.argv[1] && process.argv[1].endsWith("preflight-runtime.mjs")) {
  const [coreManifest, runtimeManifest] = process.argv.slice(2);
  if (!coreManifest || !runtimeManifest) {
    console.error("Usage: node scripts/preflight-runtime.mjs <package_manifest.json> <bip-runtime.manifest.json>");
    process.exit(2);
  }
  console.log(JSON.stringify(validatePair(coreManifest, runtimeManifest), null, 2));
}
