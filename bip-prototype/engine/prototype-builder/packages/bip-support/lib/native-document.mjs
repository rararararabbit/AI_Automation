// Public typed source adapter for the current-template native pipeline.
// Format construction is handled only by the explicitly bound RP 11 writer.
export {
  validateCurrentDocumentSource,
  validateCurrentDocumentSource as planNativeDocuments,
  validateCaptureAgainstSource,
  validateSceneRecordIsolation,
  currentValueState,
} from './current-template-document-contract.mjs';
