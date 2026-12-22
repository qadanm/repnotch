// Public entry point for the Phase 3 read-model tests. The canonical module
// lives in lib/machines-read-model.mjs and is imported by the production app.
export {
  todayAction,
  syncStatus,
  correctionMode,
  normalizeTrainingDays,
  isTrainingDay,
  nextPlannedDay,
} from '../../lib/machines-read-model.mjs';
