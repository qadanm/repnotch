// Pure decision rules shared by the standalone walkthrough and the production
// app. The canonical implementation lives in lib/machines-decisions.mjs so
// there is exactly one algorithm; this module is the public entry point used
// by the kit's Node tests and any external reader.
export { nextPin, defer, isComplete, restLeft } from '../../lib/machines-decisions.mjs';
