import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const index = argv.indexOf("--file");
  if (index < 0 || !argv[index + 1]) throw new Error("Usage: node scripts/validate-structure-wireframe-html.mjs --file <wireframe.html>");
  return path.resolve(argv[index + 1]);
}

export function validateStructureWireframeHtml(html) {
  const errors = [];
  const requirePattern = (pattern, message) => { if (!pattern.test(html)) errors.push(message); };
  requirePattern(/<!doctype\s+html/i, "missing HTML doctype");
  requirePattern(/<main\b[^>]*data-wireframe-root/i, "missing wireframe root");
  requirePattern(/data-wireframe-panel/i, "missing switchable wireframe panel");
  requirePattern(/data-wireframe-target=/i, "missing wireframe navigation target");
  requirePattern(/\bPH-[A-Za-z0-9_-]+\b/, "missing PH-* phase ID");
  requirePattern(/\bLANE-[A-Za-z0-9_-]+\b/, "missing LANE-* lane ID");
  requirePattern(/\bP-[A-Za-z0-9_-]+\b/, "missing P-* page ID");
  requirePattern(/\bA-[A-Za-z0-9_-]+\b/, "missing A-* action ID");
  requirePattern(/\bS-[A-Za-z0-9_-]+\b/, "missing S-* state ID");
  requirePattern(/\bF-[A-Za-z0-9_-]+\b/, "missing F-* feedback ID");
  requirePattern(/待确认|pending/i, "missing explicit pending boundary");
  if (/<script\s+[^>]*src\s*=/i.test(html)) errors.push("external script dependency is not allowed");
  if (/<link\s+[^>]*rel=["']stylesheet["']/i.test(html)) errors.push("external stylesheet dependency is not allowed");
  if (/(?:https?:\/\/|file:\/\/|localhost|127\.0\.0\.1|\/Users\/)/i.test(html)) errors.push("external URL, local server, or machine path is not allowed");
  return { valid: errors.length === 0, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const file = parseArgs(process.argv.slice(2));
    const result = validateStructureWireframeHtml(fs.readFileSync(file, "utf8"));
    if (!result.valid) {
      console.error(`Structure wireframe HTML validation failed: ${file}`);
      for (const error of result.errors) console.error(`- ${error}`);
      process.exit(1);
    }
    console.log(`[OK] structure wireframe HTML valid: ${file}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
