// Typed production adapter over the shared pure decision module
// (lib/machines-decisions.mjs). Both the standalone walkthrough and the app
// call the same nextPin rule: the app translates its LiftSummary history and
// physical machine key into the adapter's input and maps the answer back.
import { nextPin, type PinReason } from './machines-decisions.mjs';
import {
  MAX_STEP_PERCENT,
  roundTo,
  suggestion,
  type LiftSummary,
  type SuggestionConfig,
} from './machines';

export type LoadReason = PinReason | 'step';

export interface LoadProposal {
  // null means leave the weight input blank for a first visit or when the
  // previous load is not on this stack; history is still shown beside it.
  readonly lb: number | null;
  readonly up: boolean;
  readonly stepLb: number | null;
  readonly reason: LoadReason;
}

const NO_PROPOSAL: LoadProposal = {
  lb: null,
  up: false,
  stepLb: null,
  reason: 'new-machine',
};

function validPins(stackPinsLb: readonly number[] | null | undefined): number[] {
  return (stackPinsLb ?? []).filter((pin) => Number.isFinite(pin) && pin > 0);
}

// Production load proposal for one physical machine:
// - real stack pins configured: the shared nextPin rule is authoritative and
//   its reason is kept (new-machine, check-stack, repeat, top, gap, one-notch);
// - no stack pins: repeat the previous load or apply the machine's explicitly
//   configured manual step (never more than 10 percent). It is never labelled
//   as a stack pin.
export function loadProposal(
  history: readonly LiftSummary[],
  config: SuggestionConfig | number = {},
  machine = 'machine',
): LoadProposal {
  const last = history.at(-1);
  if (!last) return NO_PROPOSAL;
  const { stepLb = null, stackPinsLb = [] } =
    typeof config === 'number' ? { stepLb: config, stackPinsLb: [] } : config;
  const pins = validPins(stackPinsLb);
  if (pins.length > 0) {
    const decision = nextPin(
      machine,
      pins,
      history.map((set) => ({
        machine,
        load: set.lb,
        reps: set.reps,
        reserve: set.easy === true,
      })),
    );
    if (decision.reason === 'one-notch' && decision.load != null) {
      return {
        lb: decision.load,
        up: true,
        stepLb: roundTo(decision.load - last.lb, 2),
        reason: decision.reason,
      };
    }
    if (decision.reason === 'new-machine' || decision.reason === 'check-stack') {
      return { lb: null, up: false, stepLb: null, reason: decision.reason };
    }
    return { lb: decision.load ?? last.lb, up: false, stepLb: null, reason: decision.reason };
  }
  const proposal = suggestion(history, { stepLb, stackPinsLb: [] });
  if (!proposal) return NO_PROPOSAL;
  if (proposal.up) {
    return { lb: proposal.lb, up: true, stepLb: proposal.stepLb, reason: 'step' };
  }
  return { lb: proposal.lb, up: false, stepLb: null, reason: 'repeat' };
}

// True when a configured manual step exists but the 10 percent cap refuses it.
export function stepBlockedByCap(
  history: readonly LiftSummary[],
  config: SuggestionConfig | number = {},
): boolean {
  const last = history.at(-1);
  if (!last) return false;
  const { stepLb = null, stackPinsLb = [] } =
    typeof config === 'number' ? { stepLb: config, stackPinsLb: [] } : config;
  if (validPins(stackPinsLb).length > 0) return false;
  if (typeof stepLb !== 'number' || !Number.isFinite(stepLb) || stepLb <= 0) return false;
  return stepLb > last.lb * MAX_STEP_PERCENT + 1e-9;
}

// Direct-entry stepper helpers: the weight input can always be typed into, and
// the minus/plus buttons step through the machine's real pins when known or
// the configured increment otherwise. Values stay in pounds with 2 decimals.
export function stepWeightValue(
  current: string,
  direction: 1 | -1,
  config: { stackPinsLb?: readonly number[] | null; stepLb?: number | null } = {},
): string {
  const parsed = Number(current.trim());
  const value = current.trim() !== '' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  const pins = [...new Set(validPins(config.stackPinsLb))].sort((a, b) => a - b);
  if (pins.length > 0) {
    if (value === null) return direction > 0 ? formatStep(pins[0]!) : current;
    const exact = pins.find((pin) => Math.abs(pin - value) < 1e-9);
    if (exact !== undefined) {
      const index = pins.indexOf(exact) + direction;
      if (index < 0 || index >= pins.length) return formatStep(exact);
      return formatStep(pins[index]!);
    }
    const next =
      direction > 0
        ? pins.find((pin) => pin > value + 1e-9)
        : [...pins].reverse().find((pin) => pin < value - 1e-9);
    return next !== undefined ? formatStep(next) : formatStep(value);
  }
  const step =
    typeof config.stepLb === 'number' && Number.isFinite(config.stepLb) && config.stepLb > 0
      ? config.stepLb
      : 5;
  // A configured increment is not evidence of a valid initial load.
  if (value === null) return current;
  const next = Math.min(1102, Math.max(0.01, value + direction * step));
  return formatStep(roundTo(next, 2));
}

export function stepRepsValue(current: string, direction: 1 | -1): string {
  const parsed = Number(current.trim());
  const value = current.trim() !== '' && Number.isFinite(parsed) ? Math.round(parsed) : 10;
  return String(Math.min(100, Math.max(1, value + direction)));
}

function formatStep(value: number): string {
  return String(Math.round(value * 100) / 100);
}
