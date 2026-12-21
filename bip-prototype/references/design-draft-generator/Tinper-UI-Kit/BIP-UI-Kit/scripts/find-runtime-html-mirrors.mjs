import fs from "node:fs";
import path from "node:path";

export function findRuntimeHtmlMirrors(runtimeRoot) {
  const runtime = path.resolve(runtimeRoot);
  const roots = ["outputs", "public/outputs", "dist/outputs", "public/generated"];
  const matches = [];

  function visit(directory) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        if (entry.name.toLowerCase().endsWith(".html")) matches.push(path.relative(runtime, fullPath));
        continue;
      }
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
        matches.push(path.relative(runtime, fullPath));
      }
    }
  }

  for (const relativeRoot of roots) visit(path.join(runtime, relativeRoot));
  return matches.sort();
}
