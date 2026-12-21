import fs from 'node:fs/promises';
import path from 'node:path';
import { reviewRequirement } from './review-requirement.mjs';

export async function loadReview(file) {
  if (!file) throw new Error('Missing --review=<review.json>; review the requirement before building');
  const location = path.resolve(file);
  const stored = JSON.parse(await fs.readFile(location, 'utf8'));
  if (!stored.requirementFile || stored.version !== 1 || stored.blocked !== false) {
    throw new Error('Requirement review is incomplete or blocked');
  }
  const text = await fs.readFile(path.resolve(path.dirname(location), stored.requirementFile), 'utf8');
  const current = reviewRequirement(text, stored.input);
  const pages = value => value.pages?.map(page => ({name: page.input, mode: page.hit, blocked: page.blocked}));
  if (current.blocked || current.inputSha256 !== stored.inputSha256 ||
      JSON.stringify(pages(current)) !== JSON.stringify(pages(stored))) {
    throw new Error('Requirement changed or review result does not match its source');
  }
  return current;
}
