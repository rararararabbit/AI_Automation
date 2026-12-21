// Shared contract for real-browser shell checks and deterministic failure tests.
export const shellViewports = [
  { width: 768, height: 600 }, { width: 1024, height: 768 },
  { width: 1280, height: 800 }, { width: 1440, height: 600 },
  { width: 1440, height: 900 }, { width: 1470, height: 900 },
  { width: 1471, height: 900 }, { width: 1920, height: 1080 },
];

// Self-contained so Playwright can serialize it into the browser.
export function inspectStandardShell(pageId) {
  const frame = document.getElementById(pageId)?.querySelector(".bip-standard-frame");
  if (!frame) return null;
  const selectors = { stage: ".bip-standard-scale-stage", canvas: ".bip-standard-scale-canvas", top: ".bip-standard-shell-top", rail: ".bip-standard-shell-left-rail", art: ".bip-standard-shell-left", body: ".bip-standard-body", main: ".bip-standard-main", tab: ".bip-standard-shell-active-tab", utility: ".bip-standard-shell-top-right-slot", topArt: ".bip-standard-shell-top-left" };
  const elements = Object.fromEntries(Object.entries(selectors).map(([key, selector]) => [key, key === "stage" || key === "canvas" ? frame.closest(selector) : frame.querySelector(selector)]));
  if (Object.values(elements).some(element => !element)) return null;
  const box = element => { const r = element.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  return { viewport: { width: innerWidth, height: innerHeight }, frame: box(frame),
    ...Object.fromEntries(Object.entries(elements).map(([key, element]) => [key, box(element)])),
    parentWidth: elements.stage.parentElement.clientWidth,
    transform: getComputedStyle(elements.canvas).transform,
    utilityDisplay: getComputedStyle(elements.utility).display,
    imageLoaded: [elements.art, elements.topArt].every(img => img.complete && img.naturalWidth > 0),
    railBackground: getComputedStyle(elements.rail).backgroundImage,
  };
}

export function validateStandardShell(m) {
  if (!m) return ["Missing standard shell regions"];
  const failures = [];
  const equal = (a, b, label) => { if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > 1) failures.push(label); };
  equal(m.frame.width, m.parentWidth, "frame must follow container width");
  equal(m.frame.height, m.viewport.height, "frame must follow viewport height");
  equal(m.top.top, m.frame.top, "top navigation top gap");
  equal(m.top.left, m.frame.left, "top navigation left gap");
  equal(m.top.right, m.frame.right, "top navigation right gap");
  equal(m.top.height, 64, "top navigation height");
  equal(m.rail.top, m.top.bottom, "left navigation top gap");
  equal(m.rail.bottom, m.frame.bottom, "left navigation bottom gap");
  equal(m.rail.left, m.frame.left, "left navigation left gap");
  equal(m.rail.width, 48, "left navigation width");
  equal(m.art.width, 96, "navigation image width must not stretch");
  equal(m.art.height, 848, "navigation image height must not stretch");
  equal(m.art.left + 24, m.rail.left, "navigation image horizontal crop");
  equal(m.art.top + 24, m.rail.top, "navigation image vertical crop");
  equal(m.body.left, m.rail.right, "body must begin after navigation");
  equal(m.body.right, m.frame.right, "body must fill remaining width");
  equal(m.body.top, m.top.bottom, "body must begin below top navigation");
  equal(m.body.bottom, m.frame.bottom, "body must reach frame bottom");
  equal(m.tab.bottom, m.top.bottom, "active tab must stay in navigation");
  equal(m.topArt.width, 1470, "top navigation image must not stretch");
  if (m.main.width <= 0 || m.main.height <= 0 || m.main.right > m.body.right + 1 || m.main.bottom > m.body.bottom + 1) failures.push("main content escaped its available bounds");
  if (m.transform !== "none") failures.push("canvas must not scale the page");
  if (!m.imageLoaded) failures.push("navigation images did not load");
  if (m.frame.width >= 1471) {
    if (m.utilityDisplay === "none") failures.push("wide navigation utility crop hidden");
    equal(m.utility.right, m.frame.right, "wide navigation utility crop right gap");
  } else if (m.utilityDisplay !== "none") failures.push("duplicate utility crop on narrow container");
  return failures;
}
