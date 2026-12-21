#!/usr/bin/env node
import { parseRequirementInputs } from '../packages/bip-support/office-input/index.mjs';

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node scripts/parse-requirement-input.mjs --input original.md|original.txt|original.docx|original.xlsx [--input file...] [--out new-parsed.json] [--policy policy.json] [--previous previous.json]');
  console.log('Reads original inputs without changing them; --out must be a new file. Use this public entry when Office content must be read before purpose assessment. It does not begin timing or create a plan; begin and prepare still use the original --requirement path.');
} else {
  const options = { inputs: [] };
  for (let i = 0; i < args.length; i++) {
    const flag = args[i], value = args[++i];
    if (!value || value.startsWith('--')) throw new Error('Missing value for ' + flag);
    if (flag === '--input') options.inputs.push(value);
    else if (['--out', '--policy', '--previous'].includes(flag)) options[flag.slice(2)] = value;
    else throw new Error('Unknown argument: ' + flag);
  }
  const result = await parseRequirementInputs(options);
  console.log(JSON.stringify(options.out ? { out: options.out, status: result.status, ...result.summary } : result, null, 2));
  if (result.status === 'ERROR') process.exitCode = 2;
}
