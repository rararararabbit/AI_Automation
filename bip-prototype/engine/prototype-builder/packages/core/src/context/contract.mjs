// Schema failures inside the context layer have to arrive as a coded refusal. Core's own validator throws a
// plain Error, and a plain Error leaving this layer would be folded into `SCHEMA_INVALID` by the CLI's
// default only *after* the message lost which contract refused - so the code is attached here, where the
// label is still known.
import { PackFailure } from '../errors.mjs';
import { validateAgainst } from '../registry.mjs';

export function validateContract(name, value, label) {
  try {
    return validateAgainst(name, value, label);
  } catch (error) {
    if (error instanceof PackFailure) throw error;
    throw new PackFailure('SCHEMA_INVALID', `${label} 不满足已发布契约：${error.message}`, { schema: name, label });
  }
}
