import assert from "node:assert/strict";
import test from "node:test";
import { shellViewports, validateStandardShell } from "./standard-shell-geometry.mjs";
const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const fixture = ({width, height}) => ({ viewport: {width, height}, parentWidth: width,
  frame: box(0, 0, width, height), top: box(0, 0, width, 64), rail: box(0, 64, 48, height - 64),
  art: box(-24, 40, 96, 848), body: box(48, 64, width - 48, height - 64), main: box(56, 72, width - 64, height - 80),
  tab: box(79, 40, 94, 24), topArt: box(-15, -13, 1470, 88), utility: box(width - 440, 0, 440, 40),
  utilityDisplay: width >= 1471 ? "block" : "none", imageLoaded: true, transform: "none" });
test("accepts adaptive shell geometry at all supported viewport checkpoints", () => {
  for (const viewport of shellViewports) assert.deepEqual(validateStandardShell(fixture(viewport)), []);
});
test("rejects short-window clipping, fixed widths, navigation gaps and stretched icons", () => {
  for (const mutate of [m => {m.frame.height = 720;}, m => {m.frame.width = 1440;}, m => {m.rail.top += 4;}, m => {m.rail.bottom -= 80;}, m => {m.art.height = 1016;}, m => {m.body.right += 40;}, m => {m.main.width = 0;}, m => {m.transform = "matrix(0.8,0,0,0.8,0,0)";}]) {
    const m = fixture({width:1024,height:600}); mutate(m); assert.ok(validateStandardShell(m).length);
  }
});
test("uses the frame width for the wide-navigation breakpoint", () => {
  const m=fixture({width:1280,height:900}); m.viewport.width=1920;
  assert.deepEqual(validateStandardShell(m), []);
  m.utilityDisplay="block"; assert.ok(validateStandardShell(m).length);
});
