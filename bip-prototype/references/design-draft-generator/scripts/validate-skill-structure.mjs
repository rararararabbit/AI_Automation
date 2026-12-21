import fs from "node:fs";
import path from "node:path";

function parseFrontmatter(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  if (!content.startsWith("---\n")) return { data: {}, error: "missing YAML frontmatter" };
  const end = content.indexOf("\n---", 4);
  if (end < 0) return { data: {}, error: "unterminated YAML frontmatter" };
  const data = {};
  for (const line of content.slice(4, end).split("\n")) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/);
    if (!match) continue;
    data[match[1]] = match[2].replace(/^['"]|['"]$/g, "").trim();
  }
  return { data, error: "" };
}

function skillFiles(root) {
  const files = [path.join(root, "SKILL.md")];
  for (const directory of ["skills"]) {
    const base = path.join(root, directory);
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      const candidate = path.join(base, entry.name, "SKILL.md");
      if (entry.isDirectory() && fs.existsSync(candidate)) files.push(candidate);
    }
  }
  return files;
}

export function validateSkillStructure(root) {
  const errors = [];
  for (const filePath of skillFiles(path.resolve(root))) {
    if (!fs.existsSync(filePath)) {
      errors.push(`${path.relative(root, filePath)} missing`);
      continue;
    }
    const { data, error } = parseFrontmatter(filePath);
    const relative = path.relative(root, filePath);
    if (error) errors.push(`${relative}: ${error}`);
    for (const field of ["name", "description"]) {
      if (!data[field]) errors.push(`${relative}: missing required frontmatter field: ${field}`);
    }
    if (data.name && !/^[a-z0-9-]+$/.test(data.name)) {
      errors.push(`${relative}: name must contain lowercase letters, digits, and hyphens only`);
    }
  }
  return { valid: errors.length === 0, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const result = validateSkillStructure(process.argv[2] || process.cwd());
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exit(1);
}
