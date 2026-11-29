// How a session's exercise entries are built from a routine. Shared by the live start and by
// "log a past workout", which is the same screen pointed at another day — both must walk up
// to identical entries, or the two paths drift apart the first time a prescription rule changes.
// Imports both history.js and progression.js (which itself imports history.js); nothing in
// either imports this file, so there is no cycle.
import { buildSets, applyIntensifierPlan, modeOf, setRepsOf, variedSetReps } from './history.js'
import { isWarmupRow } from './workout-model.js'
import { nextPrescription, applyPrescription, defaultIncrement, weightIncrement, plannedOf, policyFor } from './progression.js'
import { dropGrid } from './plates.js'

/**
 * Where a planned session's reps come from (Settings → During a workout). 'plan', the default:
 * the routine's own sets × reps, with history and the progression policy deciding the weight —
 * and a policy that moves reps (double progression, bodyweight, a timed hold) still moving them
 * from there. 'last': the reps you logged last time, the way every planned session opened before
 * this setting existed. A profile saved before it, or one that never chose, reads as 'plan'.
 */
export const startsFromLast = st => st?.startFrom === 'last'

/**
 * One planned exercise, built the way a session builds it: the prescription, the rows it opens
 * with and the target it is judged against. The session start, a mid-session edit of the
 * exercise, and an exercise added to or swapped into a planned session all build through here,
 * so an entry cannot come out differently depending on where it was made. `routine` is the one
 * the exercise is planned in: its own history comes first (#216) and its policy applies.
 */
export function buildPlannedEntry(st, rawCfg, routine) {
  const cfg = { ...rawCfg }
  delete cfg.bodyweight
  delete cfg.warmupSets
  delete cfg.repsMax
  // Reps per set (cfg.setReps) only mean something for rep work outside double progression: a
  // range is every set's at once, and the policy aims all of them at the same count. A list left
  // over from before the rule (or the mode) changed is dropped here, so nothing below reads it.
  if (modeOf(cfg) !== 'reps' || policyFor(cfg, routine, 'reps') === 'double') delete cfg.setReps
  // `plan` is kept on the entry purely so the workout can explain the number it chose.
  const plan = nextPrescription(st, cfg, routine)
  // Sets planned at different reps (12/10/8) move together: a policy that decides the reps
  // decides them for the anchor set `cfg.reps` stands for (the last one, see setRepsOf), and every
  // other set shifts by the same amount — a plan restarting at its own target shifts by nothing.
  // Without this one number would flatten the pyramid on the first prescription.
  const varied = variedSetReps(cfg)
  const shifted = varied && plan.reps != null
    ? varied.map(r => Math.max(1, r + plan.reps - (Number(cfg.reps) || 0)))
    : null
  // The warm-up ramp and the prescription snap to the exercise's own increment (1.25 kg
  // plates exist), not the unit default; a timed exercise's `inc` is seconds, so it keeps the
  // default for its optional load.
  const step = modeOf(cfg) === 'reps' ? weightIncrement(cfg, st.unit) : defaultIncrement(cfg.id, st.unit)
  const planReps = !startsFromLast(st)
  const rows = applyPrescription(buildSets(st, cfg, { step, rid: routine?.id, useTarget: plan.kind === 'off', planReps }), shifted ? { ...plan, setReps: shifted } : plan, step)
  const sets = applyIntensifierPlan(rows, cfg, dropGrid(st, cfg))
  const target = { ...cfg }
  // The target carries the per-set reps only when they differ, already moved with the plan, so
  // the session is judged set by set against what each one asked for (readSession).
  delete target.setReps
  if (varied) target.setReps = shifted || varied
  if (plan.weight != null) target.weight = plan.weight
  if (plan.reps != null) target.reps = plan.reps
  if (plan.sec != null) target.sec = plan.sec
  if (plan.sets != null) target.sets = plan.sets
  // Rows that opened at last session's reps rather than the plan's ("Your last session", and no
  // policy that decided reps), so the workout card can say where the number came from. Written
  // only when true, and never saved with the finished workout.
  const plannedReps = setRepsOf(cfg)
  const carried = !planReps && plan.kind !== 'off' && plan.reps == null && modeOf(cfg) === 'reps'
    && rows.filter(s => !isWarmupRow(s)).some((s, k) => s.r !== (plannedReps[k] > 0 ? plannedReps[k] : cfg.reps))
  // `planned` is what the routine asked for, kept apart from the target the prescription moved,
  // so the next session can tell an edited plan from a progressed one (nextPrescription).
  return { target, plan, sets, planned: plannedOf(cfg), ...(carried ? { carried: true } : {}) }
}

/**
 * What an exercise's settings sheet opens with in a running session: the entry's target with the
 * sets and reps (the range, the seconds) its routine planned put back in place of today's.
 *
 * The sheet edits the plan. Today's target is the prescription, and a double-progression aim, a
 * bodyweight climb or a set the rep ceiling added has moved it off the plan. Opened at those
 * numbers, a save that changed nothing stamped them as the plan, and the next build read that as
 * an edit: "Plan changed", the raise undone within the session, the climb started again the next
 * time (#275). The weight stays today's, the one on the bar. An entry built before plans were
 * stamped has only its target.
 */
export function plannedConfigOf(entry) {
  const out = { ...(entry?.target || {}) }
  const planned = entry?.planned
  if (!planned) return out
  for (const key of ['sets', 'reps', 'repsMin', 'sec']) {
    if (planned[key] != null) out[key] = planned[key]
    // A plan with no range has no bottom to keep.
    else if (key === 'repsMin') delete out.repsMin
  }
  // The per-set reps are the plan's too (stamped only when they differ); without them every set
  // asked for `reps`, whatever today's target moved them to.
  if (Array.isArray(planned.setReps)) out.setReps = [...planned.setReps]
  else delete out.setReps
  return out
}

// Returns a bare array of session entries. "Excluded from progression" is per-entry
// (`entry.noProg`, written only when true) and set only by hand during the session (an
// exercise's ⋯ menu, or the whole workout from the header ⋮ — lib/session-noprog.js); a
// routine never starts its exercises kept out. A routine saved by an older build may still
// carry `excludeFromProgression` (the removed "deload routine" switch); it is ignored here.
// The merge helper (lib/session-merge.js) stamps `entry.rid`, so the single-routine and
// combined paths share this builder unchanged; it only reads the routine's id, to start each
// exercise from that routine's own history (#216).
export function buildSessionEntries(st, r) {
  // The prescription is applied as the session is built, so you walk up to the bar with the
  // right weight already on the screen instead of being told about it afterwards.
  return (r ? r.ex : []).map(cfg => ({ id: cfg.id, sg: cfg.sg, ...buildPlannedEntry(st, cfg, r) }))
}
