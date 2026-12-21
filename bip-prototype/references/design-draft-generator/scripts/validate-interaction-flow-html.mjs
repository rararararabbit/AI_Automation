import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const fileIndex = argv.indexOf("--file");
  if (fileIndex < 0 || !argv[fileIndex + 1]) throw new Error("Usage: node scripts/validate-interaction-flow-html.mjs --file <flow.html>");
  return path.resolve(argv[fileIndex + 1]);
}

export function validateInteractionFlowHtml(html) {
  const errors = [];
  const requirePattern = (pattern, message) => {
    if (!pattern.test(html)) errors.push(message);
  };

  requirePattern(/<!doctype\s+html/i, "missing HTML doctype");
  requirePattern(/<html\b/i, "missing html element");
  requirePattern(/<main\b/i, "missing main element");
  requirePattern(/<svg\b/i, "missing SVG swimlane canvas");
  requirePattern(/class=["'][^"']*(?:lane-title|swimlane|lane)[^"']*["']/i, "missing lane title or lane marker");
  requirePattern(/data-phase-id=["']PH-[A-Za-z0-9_-]+["']/i, "missing PH-* business phase metadata");
  requirePattern(/\bLANE-[A-Za-z0-9_-]+\b/, "missing LANE-* lane ID");
  requirePattern(/data-lane-type=["'][^"']+["']/i, "missing lane type metadata");
  requirePattern(/data-confirmation=["'](?:confirmed|inferred|pending|out_of_scope)["']/i, "missing confirmation metadata");
  requirePattern(/data-source-ref=["'][^"']+["']/i, "missing source reference metadata");
  requirePattern(/(?:marker-end|class=["'][^"']*(?:edge|connector|arrow)[^"']*["'])/i, "missing directed flow connector");
  requirePattern(/\bP-[A-Za-z0-9_-]+\b/, "missing P-* page ID");
  requirePattern(/\bA-[A-Za-z0-9_-]+\b/, "missing A-* action ID");
  requirePattern(/\bS-[A-Za-z0-9_-]+\b/, "missing S-* state ID");
  requirePattern(/\bF-[A-Za-z0-9_-]+\b/, "missing F-* feedback ID");
  requirePattern(/role=["']img["']/i, "SVG should expose role=img");
  requirePattern(/aria-label=["'][^"']+["']/i, "SVG or canvas should have an aria-label");

  if (/<script\s+[^>]*src\s*=/i.test(html)) errors.push("external script dependency is not allowed");
  if (/<link\s+[^>]*rel=["']stylesheet["']/i.test(html)) errors.push("external stylesheet dependency is not allowed");
  if (/(?:https?:\/\/|file:\/\/|localhost|127\.0\.0\.1|\/Users\/)/i.test(html)) errors.push("external URL, local server, or machine path is not allowed");

  return { valid: errors.length === 0, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const file = parseArgs(process.argv.slice(2));
    const result = validateInteractionFlowHtml(fs.readFileSync(file, "utf8"));
    if (!result.valid) {
      console.error(`Interaction flow HTML validation failed: ${file}`);
      for (const error of result.errors) console.error(`- ${error}`);
      process.exit(1);
    }
    console.log(`[OK] interaction flow HTML valid: ${file}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
