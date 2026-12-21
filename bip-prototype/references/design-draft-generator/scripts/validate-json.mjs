import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function valueType(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function validateValue(schema, value, pointer = "$") {
  const errors = [];
  if (schema.type && valueType(value) !== schema.type) {
    errors.push(`${pointer} must be ${schema.type}, received ${valueType(value)}`);
    return errors;
  }
  if (schema.enum && !schema.enum.some((candidate) => Object.is(candidate, value))) {
    errors.push(`${pointer} must equal one of: ${schema.enum.map(String).join(", ")}`);
  }
  if (Object.hasOwn(schema, "const") && !Object.is(schema.const, value)) {
    errors.push(`${pointer} must equal ${JSON.stringify(schema.const)}`);
  }
  if (typeof value === "string" && schema.minLength && value.length < schema.minLength) {
    errors.push(`${pointer} must contain at least ${schema.minLength} characters`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) {
      errors.push(`${pointer} must contain at least ${schema.minItems} items`);
    }
    if (schema.items) {
      value.forEach((item, index) => errors.push(...validateValue(schema.items, item, `${pointer}[${index}]`)));
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const required of schema.required || []) {
      if (!Object.hasOwn(value, required)) errors.push(`${pointer} missing required property ${required}`);
    }
    for (const [key, child] of Object.entries(value)) {
      if (schema.properties?.[key]) {
        errors.push(...validateValue(schema.properties[key], child, `${pointer}.${key}`));
      } else if (schema.additionalProperties === false) {
        errors.push(`${pointer} contains unsupported property ${key}`);
      }
    }
  }
  return errors;
}

export function validateDocument(schema, document) {
  return validateValue(schema, document);
}

function main() {
  const [schemaFile, dataFile] = process.argv.slice(2);
  if (!schemaFile || !dataFile) {
    console.error("Usage: node scripts/validate-json.mjs <schema.json> <data.json>");
    process.exit(2);
  }
  const schemaPath = path.resolve(schemaFile);
  const dataPath = path.resolve(dataFile);
  const errors = validateDocument(
    JSON.parse(fs.readFileSync(schemaPath, "utf8")),
    JSON.parse(fs.readFileSync(dataPath, "utf8"))
  );
  if (errors.length) {
    console.error("JSON schema validation failed:");
    errors.forEach((error) => console.error(`- ${error}`));
    process.exit(1);
  }
  console.log(JSON.stringify({ valid: true, schema: path.basename(schemaPath), data: path.basename(dataPath) }));
}

const currentFile = fileURLToPath(import.meta.url);
const invokedFile = process.argv[1] && fs.existsSync(process.argv[1]) ? fs.realpathSync(process.argv[1]) : "";
if (invokedFile === fs.realpathSync(currentFile)) main();
