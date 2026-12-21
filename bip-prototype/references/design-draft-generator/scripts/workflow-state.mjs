import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STAGES = ["requirement", "wireframe", "production", "interaction-spec"];
const PRE_PRODUCTION_STAGES = STAGES.slice(0, 2);

function hashFile(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function stageRecord() {
  return { status: "pending", artifactPath: "", contentHash: "", confirmedAt: "", invalidatedReason: "" };
}

export function initState({ requestId }) {
  if (!requestId) throw new Error("requestId is required");
  return {
    version: 3,
    decisions: [],
    requestId,
    currentStage: "requirement",
    updatedAt: new Date().toISOString(),
    stages: Object.fromEntries(STAGES.map((stage) => [stage, stageRecord()])),
  };
}

function ensureStage(stage) {
  if (!STAGES.includes(stage)) throw new Error(`unknown workflow stage: ${stage}`);
}

function assertConfirmed(state, stage) {
  const record = state?.stages?.[stage];
  if (state?.version !== 3 || record?.status !== "confirmed" || !record.reviewId || !record.decision?.sourceMessageId) {
    throw new Error(`${stage} is not confirmed with a current user receipt`);
  }
  if (hashFile(record.artifactPath) !== record.contentHash) throw new Error(`${stage} artifact hash changed`);
}

export function requestReview({ state, stage, artifactPath }) {
  ensureStage(stage);
  if (stage === "production") throw new Error("production is asserted, not manually confirmed");
  if (stage === "wireframe") assertConfirmed(state, "requirement");
  if (stage === "interaction-spec" && state.stages.production.status !== "completed") throw new Error("production is not completed");
  if (!fs.existsSync(artifactPath)) throw new Error("artifact not found");
  const next = invalidateFrom({state, stage, reason: "new review"});
  next.stages[stage] = { ...stageRecord(), status: "review_required", artifactPath: path.resolve(artifactPath), contentHash: hashFile(artifactPath), reviewId: crypto.randomUUID(), presentedAt: new Date().toISOString() };
  next.currentStage = stage;
  return next;
}

export function confirmStage({ state, stage, artifactPath, reviewId, message }) {
  ensureStage(stage);
  if (stage === "production") throw new Error("production is asserted, not manually confirmed");
  if (stage === "interaction-spec" && state?.stages?.production?.status !== "completed") throw new Error("production is not completed");
  if (stage === "wireframe") assertConfirmed(state, "requirement");
  const record = state?.stages?.[stage];
  if (state.version !== 3 || record?.status !== "review_required" || !reviewId || record.reviewId !== reviewId) throw new Error("matching pending review required");
  if (artifactPath && path.resolve(artifactPath) !== record.artifactPath) throw new Error("review artifact mismatch");
  if (hashFile(record.artifactPath) !== record.contentHash) throw new Error(`${stage} artifact hash changed`);
  if (!message || message.role !== "user" || !message.id || !message.actor || !message.text?.trim() || message.decision !== "confirm" || message.reviewId !== reviewId || !Number.isFinite(Date.parse(message.createdAt)) || Date.parse(message.createdAt) < Date.parse(record.presentedAt)) throw new Error("current user confirmation evidence required");
  if (message.id === state.requestId || (state.decisions || []).some(d => d.sourceMessageId === message.id)) throw new Error("user message cannot be reused");
  const next = structuredClone(state);
  const decision = { sourceMessageId: message.id, actor: message.actor, text: message.text, createdAt: message.createdAt, reviewId };
  next.decisions.push(decision);
  next.stages[stage] = { ...record, status: "confirmed", confirmedAt: new Date().toISOString(), decision };
  next.currentStage = STAGES[Math.min(STAGES.indexOf(stage) + 1, STAGES.length - 1)];
  next.updatedAt = new Date().toISOString();
  return next;
}

export function completeProduction({ state, artifactPath }) {
  ensureStage("production");
  if (!artifactPath || !fs.existsSync(artifactPath)) throw new Error(`artifact not found: ${artifactPath}`);
  assertReadyForProduction({ state });
  const next = structuredClone(state);
  next.stages.production = {
    status: "completed",
    artifactPath: path.resolve(artifactPath),
    contentHash: hashFile(artifactPath),
    confirmedAt: "",
    invalidatedReason: "",
  };
  next.currentStage = "interaction-spec";
  next.updatedAt = new Date().toISOString();
  return next;
}

export function invalidateFrom({ state, stage, reason = "upstream artifact changed" }) {
  ensureStage(stage);
  const next = structuredClone(state);
  const start = STAGES.indexOf(stage);
  for (const item of STAGES.slice(start)) {
    next.stages[item] = { ...stageRecord(), status: "invalidated", invalidatedReason: reason };
  }
  next.currentStage = stage;
  next.updatedAt = new Date().toISOString();
  return next;
}

export function assertReadyForProduction({ state }) {
  for (const stage of PRE_PRODUCTION_STAGES) assertConfirmed(state, stage);
  return true;
}

export function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

export function writeState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const tempPath = `${statePath}.tmp-${process.pid}`;
  fs.writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tempPath, statePath);
  return statePath;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index].startsWith("--")) options[rest[index].slice(2)] = rest[index + 1];
  }
  return { command, options };
}

function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  const statePath = path.resolve(options.state || "workflow-state.json");
  if (command === "init") {
    if (fs.existsSync(statePath)) throw new Error("state already exists; do not overwrite approvals");
    writeState(statePath, initState({ requestId: options.request }));
  } else if (command === "status") {
    console.log(JSON.stringify(readState(statePath), null, 2));
  } else if (command === "review") {
    writeState(statePath, requestReview({state: readState(statePath), stage: options.stage, artifactPath: options.artifact}));
  } else if (command === "complete-production") {
    writeState(statePath, completeProduction({state: readState(statePath), artifactPath: options.artifact}));
  } else if (command === "confirm") {
    const state = readState(statePath);
    writeState(statePath, confirmStage({ state, stage: options.stage, artifactPath: options.artifact, reviewId: options.review, message: options.message ? readState(options.message) : null }));
  } else if (command === "invalidate") {
    const state = readState(statePath);
    writeState(statePath, invalidateFrom({ state, stage: options.from, reason: options.reason }));
  } else if (command === "assert-ready-for-production") {
    assertReadyForProduction({ state: readState(statePath) });
    console.log("[OK] workflow ready for production");
  } else {
    throw new Error("Usage: init|status|confirm|invalidate|assert-ready-for-production");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
