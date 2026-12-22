// Production entry point for the native contract tests. The canonical pure
// implementation lives in lib/native/health-contract.mjs and is imported by
// the server API and tests.
export {
  validateHealthEvent as validateEvent,
  classifyHealthEvent as classifyEvent,
  canonicalHealthEvent as canonicalEvent,
  healthReceiptDecision as receiptDecision,
} from '../lib/native/health-contract.mjs';
