import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  initState,
  confirmStage as rawConfirmStage,
  requestReview,
  completeProduction,
  invalidateFrom,
  assertReadyForProduction,
} from "./workflow-state.mjs";

function confirmStage(args) {
  const state = requestReview(args);
  const record = state.stages[args.stage];
  return rawConfirmStage({...args, state, reviewId: record.reviewId, message: {role: "user", id: record.reviewId, actor: "test-user", text: "确认", decision: "confirm", reviewId: record.reviewId, createdAt: new Date().toISOString()}});
}

test("blocks production until requirement and wireframe are confirmed", () => {
  const state = initState({ requestId: "approval" });
  assert.throws(() => assertReadyForProduction({ state }), /requirement.*not confirmed/);
});

test("keeps interaction specification as a post-production stage", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-stage-"));
  const files = ["requirement.md", "wireframe.md", "production.html", "interaction-spec.md"]
    .map((name) => path.join(dir, name));
  files.forEach((file) => fs.writeFileSync(file, file));
  let state = initState({ requestId: "approval" });
  assert.deepEqual(Object.keys(state.stages), ["requirement", "wireframe", "production", "interaction-spec"]);
  state = confirmStage({ state, stage: "requirement", artifactPath: files[0] });
  state = confirmStage({ state, stage: "wireframe", artifactPath: files[1] });
  assert.throws(() => confirmStage({ state, stage: "interaction-spec", artifactPath: files[3] }), /production.*not completed/);
  state = completeProduction({ state, artifactPath: files[2] });
  assert.equal(state.currentStage, "interaction-spec");
  state = confirmStage({ state, stage: "interaction-spec", artifactPath: files[3] });
  assert.equal(state.stages["interaction-spec"].status, "confirmed");
});

test("invalidating production also invalidates the interaction specification", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-stage-"));
  const files = ["requirement.md", "wireframe.md", "production.html", "interaction-spec.md"]
    .map((name) => path.join(dir, name));
  files.forEach((file) => fs.writeFileSync(file, file));
  let state = initState({ requestId: "approval" });
  state = confirmStage({ state, stage: "requirement", artifactPath: files[0] });
  state = confirmStage({ state, stage: "wireframe", artifactPath: files[1] });
  state = completeProduction({ state, artifactPath: files[2] });
  state = confirmStage({ state, stage: "interaction-spec", artifactPath: files[3] });
  state = invalidateFrom({ state, stage: "production", reason: "page behavior changed" });
  assert.equal(state.stages.production.status, "invalidated");
  assert.equal(state.stages["interaction-spec"].status, "invalidated");
  assert.equal(state.currentStage, "production");
});

test("invalidates later confirmations when wireframe changes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-stage-"));
  const artifact = path.join(dir, "stage.md");
  fs.writeFileSync(artifact, "approved");
  let state = initState({ requestId: "approval" });
  state = confirmStage({ state, stage: "requirement", artifactPath: artifact });
  state = confirmStage({ state, stage: "wireframe", artifactPath: artifact });
  state = invalidateFrom({ state, stage: "wireframe", reason: "layout changed" });
  assert.equal(state.stages.requirement.status, "confirmed");
  assert.equal(state.stages.wireframe.status, "invalidated");
});

test("rejects a confirmed artifact whose content hash changed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-stage-"));
  const files = ["requirement.md", "wireframe.md"].map((name) => path.join(dir, name));
  files.forEach((file, index) => fs.writeFileSync(file, `stage-${index}`));
  let state = initState({ requestId: "approval" });
  state = confirmStage({ state, stage: "requirement", artifactPath: files[0] });
  state = confirmStage({ state, stage: "wireframe", artifactPath: files[1] });
  fs.writeFileSync(files[1], "changed");
  assert.throws(() => assertReadyForProduction({ state }), /wireframe.*hash changed/);
});

test("rejects missing evidence and wireframe before requirement", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-receipt-"));
  try {
    const artifactPath = path.join(dir, "r.md"); fs.writeFileSync(artifactPath, "requirement");
    let state = initState({requestId:"request-message"});
    assert.throws(() => requestReview({state, stage:"wireframe", artifactPath}), /not confirmed/);
    assert.throws(() => rawConfirmStage({state, stage:"requirement", artifactPath}), /pending review/);
    state = requestReview({state, stage:"requirement", artifactPath});
    const reviewId = state.stages.requirement.reviewId;
    assert.throws(() => rawConfirmStage({state, stage:"requirement", reviewId}), /evidence/);
    const message = {role:"user",id:"request-message",actor:"user",text:"确认",decision:"confirm",reviewId,createdAt:new Date().toISOString()};
    assert.throws(() => rawConfirmStage({state,stage:"requirement",reviewId,message}), /reused/);
    message.id = "reply-1";
    state = rawConfirmStage({state,stage:"requirement",reviewId,message});
    state = requestReview({state,stage:"wireframe",artifactPath});
    message.reviewId = state.stages.wireframe.reviewId; message.createdAt = new Date().toISOString();
    assert.throws(() => rawConfirmStage({state,stage:"wireframe",reviewId:message.reviewId,message}), /reused/);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test("both export entrypoints reject missing or unconfirmed project state before building", () => {
  const skill = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const scripts = path.join(skill, "Tinper-UI-Kit/BIP-UI-Kit/scripts");
  assert.equal(fs.readFileSync(path.join(scripts,"workflow-state.mjs"),"utf8"), fs.readFileSync(path.join(skill,"scripts/workflow-state.mjs"),"utf8"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bip-export-gate-"));
  try {
    const runtime = path.join(dir,".bip-design/runtime");fs.mkdirSync(path.join(runtime,"scripts"),{recursive:true});
    for (const file of fs.readdirSync(scripts).filter(f=>f.endsWith(".mjs"))) fs.copyFileSync(path.join(scripts,file),path.join(runtime,"scripts",file));
    for (const file of ["export-page.mjs","export-standalone-html.mjs"]) {
      const run=()=>spawnSync(process.execPath,[path.join(runtime,"scripts",file),"--page-id","business-page","--out",path.join(dir,".bip-design/outputs/page.html")],{encoding:"utf8"});
      let result=run();assert.notEqual(result.status,0);assert.match(result.stderr,/Workflow confirmation blocked/);
      fs.writeFileSync(path.join(dir,".bip-design/workflow-state.json"),JSON.stringify(initState({requestId:"request"})));
      result=run();assert.notEqual(result.status,0);assert.match(result.stderr,/requirement.*not confirmed/);
      fs.unlinkSync(path.join(dir,".bip-design/workflow-state.json"));
    }
    assert.equal(fs.existsSync(path.join(dir,".bip-design/outputs/page.html")),false);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
