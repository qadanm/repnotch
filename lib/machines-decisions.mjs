// Pure decision rules shared by the standalone walkthrough and the production
// app adapter (lib/machines-decisions.ts). Machine loads must all use one unit.
// No imports, no DOM, no Date.now(): the callers pass timestamps.
// @ts-check
/** @typedef {{machine:string,load:number,reps:number,reserve:boolean|undefined|null}} Work */
/** @typedef {{id:string,sets:Work[]}} Slot */

// Conservative next-pin rule:
// - no previous comparable sets for this machine -> null (new-machine)
// - previous load is not a real pin on this stack -> null (check-stack)
// - exactly two work sets at the same load, each with 12+ reps and explicit
//   reserve (at least two reps left) -> offer the next higher real pin, but
//   never an increase above 10 percent; otherwise repeat the last load.
// @param {string} machine
// @param {readonly number[]} stack
// @param {readonly Work[]} previous
export function nextPin(machine, stack, previous) {
  const pins = [...new Set(stack.filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  const last = previous.at(-1);
  if (!machine || !last || previous.some((s) => s.machine !== machine))
    return { load: null, reason: 'new-machine' };
  if (!pins.includes(last.load)) return { load: null, reason: 'check-stack' };
  if (
    previous.length !== 2 ||
    previous.some(
      (s) => s.load !== last.load || !Number.isInteger(s.reps) || s.reps < 12 || s.reserve !== true,
    )
  )
    return { load: last.load, reason: 'repeat' };
  const next = pins.find((n) => n > last.load);
  if (!next) return { load: last.load, reason: 'top' };
  if (next * 10 > last.load * 11 + 1e-8) return { load: last.load, reason: 'gap' };
  return { load: next, reason: 'one-notch' };
}

// Rotates an incomplete slot behind the remaining work. A slot with two sets
// is already finished and stays put; the input queue is never mutated.
// @param {readonly Slot[]} queue
// @param {string} id
export function defer(queue, id) {
  const active = queue.find((x) => x.id === id);
  if (!active || active.sets.length >= 2) return [...queue];
  return [...queue.filter((x) => x.id !== id), active];
}

// A circuit is complete only when every planned slot appears exactly once with
// two valid work sets on one physical machine.
// @param {readonly Slot[]} queue
// @param {readonly string[]} plan
export function isComplete(queue, plan) {
  return (
    plan.length > 0 &&
    queue.length === plan.length &&
    new Set(plan).size === plan.length &&
    plan.every((id) => {
      const row = queue.find((s) => s.id === id);
      return (
        !!row &&
        row.sets.length === 2 &&
        row.sets.every(
          (s) =>
            !!s.machine &&
            s.machine === row.sets[0]?.machine &&
            Number.isFinite(s.load) &&
            s.load > 0 &&
            Number.isInteger(s.reps) &&
            s.reps > 0,
        )
      );
    })
  );
}

// Whole seconds left on a rest deadline; never negative. Derived from an
// absolute deadline so a suspended tab has no intervals to drift.
// @param {number} end
// @param {number} now
export function restLeft(end, now) {
  return Math.max(0, Math.ceil((end - now) / 1000));
}
