const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const keys = ['mode', 'sourceQuote'];

function invalid(message, where) {
  throw Object.assign(new Error('DOCUMENT_EDIT_APPEARANCE_INVALID: ' + where + ': ' + message),
    {code:'DOCUMENT_EDIT_APPEARANCE_INVALID'});
}

/** Shape only: the native renderer cannot establish the origin of a requirement quote. */
export function validateDocumentEditAppearanceShape(value, {where = 'editAppearance'} = {}) {
  if (value === undefined) return {mode:'linear'};
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key)))
    invalid('expected an object containing only mode and sourceQuote', where);
  if (!['linear', 'boxed'].includes(value.mode))
    invalid('mode must be linear or boxed', where);
  if (Object.hasOwn(value, 'sourceQuote') && !text(value.sourceQuote))
    invalid('sourceQuote must be a nonempty contiguous requirement quotation', where);
  if (value.mode === 'boxed' && !text(value.sourceQuote))
    invalid('boxed requires its explicit requirement sourceQuote', where);
  return {mode:value.mode, ...(Object.hasOwn(value, 'sourceQuote') ? {sourceQuote:value.sourceQuote} : {})};
}

/**
 * Validate provenance against the actual current requirement. This does not
 * classify wording, infer a style, approve a finding, or alter the review.
 */
export function validateDocumentEditAppearance(value, {source, where = 'editAppearance'} = {}) {
  const appearance = validateDocumentEditAppearanceShape(value, {where});
  if (typeof source !== 'string')
    invalid('the actual current requirement text is required', where);
  if (appearance.sourceQuote !== undefined && !source.includes(appearance.sourceQuote))
    invalid('sourceQuote does not occur verbatim in the current requirement', where);
  return appearance;
}
