import { describe, it, expect } from 'vitest'
import { buildSessionEntries, buildPlannedEntry, plannedConfigOf } from './session-start.js'
import { readSession } from './progression.js'
import { isWarmupRow } from './workout-model.js'

// The session builder used by the live start and by "log a past workout".
describe('buildSessionEntries', () => {
  const st = { unit: 'kg', workouts: [], exWeights: {}, routines: [] }

  it('ignores a planned warm-up count and opens the work sets at the plan weight', () => {
    const r = { id: 'r', prog: 'off', ex: [{ id: '0025', sets: 3, reps: 5, weight: 60, inc: 1.25, warmupSets: 2 }] }
    const entries = buildSessionEntries(st, r)
    expect(entries[0].sets.filter(isWarmupRow)).toHaveLength(0)
    expect(entries[0].sets).toHaveLength(3)
    expect(entries[0].sets.every(s => s.w === 60)).toBe(true)
    expect(entries[0].target.warmupSets).toBeUndefined()
  })

  it('keeps the unit default for timed exercises, whose inc is seconds', () => {
    const r = { id: 'r', prog: 'off', ex: [{ id: '0025', mode: 'time', sets: 2, sec: 30, inc: 10, weight: 0 }] }
    const entries = buildSessionEntries(st, r)
    expect(entries[0].sets.every(s => s.sec === 30)).toBe(true)
  })

  it('persists the effective deload target so completing the opened rows reads as a hit', () => {
    const cfg = { id: '0025', sets: 3, reps: 8, weight: 60, prog: 'linear' }
    const st = {
      unit: 'kg', exWeights: {}, routines: [],
      workouts: [1, 2, 3].map((n) => ({
        d: `2026-01-0${n}`, routineIds: ['r'],
        entries: [{
          id: cfg.id,
          target: { sets: 3, reps: 8, weight: 60 },
          sets: [6, 6, 6].map(r => ({ w: 60, r, done: true }))
        }]
      }))
    }
    const r = { id: 'r', prog: 'linear', ex: [cfg] }
    const entries = buildSessionEntries(st, r)
    const entry = entries[0]
    const work = entry.sets.filter(s => !isWarmupRow(s))

    expect(entry.plan.kind).toBe('deload')
    expect(entry.target).toMatchObject({ reps: entry.plan.reps, weight: entry.plan.weight })
    expect(readSession({ ...entry, sets: entry.sets.map(s => ({ ...s, done: true })) }, cfg).ok).toBe(true)
    expect(work.every(s => s.r === entry.target.reps && s.w === entry.target.weight)).toBe(true)
  })

  // The same invariant for every other way a loaded rep policy opens a session: what the rows
  // say is the target the session is judged by, so doing exactly what is on the screen is a hit.
  // Linear and Greyskull used to open at last session's reps while the stamped target kept the
  // plan's, so a routine edited from 15 to 10 opened at 15 and read 15 ≥ 10 as a hit forever.
  const history = (reps, extra = {}) => ({
    unit: 'kg', exWeights: {}, routines: [],
    workouts: [{ d: '2026-01-01', routineIds: ['r'], entries: [{ id: '0025', target: { sets: 2, reps: 15, weight: 40 }, sets: reps.map(r => ({ w: 40, r, done: true })) }] }],
    ...extra,
  })
  // Greyskull has no hold: one failure resets it, so its miss case is a (non-Epley) deload.
  for (const [prog, kind, reps] of [['linear', 'up', [15, 15]], ['linear', 'hold', [15, 9]], ['greyskull', 'up', [15, 15]], ['greyskull', 'deload', [15, 9]]]) {
    it(`opens ${prog} ${kind} at the plan's reps, and completing the rows reads as a hit`, () => {
      const cfg = { id: '0025', sets: 2, reps: 10, weight: 40, prog }
      const [entry] = buildSessionEntries(history(reps), { id: 'r', prog, ex: [cfg] })
      const work = entry.sets.filter(s => !isWarmupRow(s))
      expect(entry.plan.kind).toBe(kind)
      expect(entry.target.reps).toBe(10)
      expect(work.map(s => s.r)).toEqual([10, 10])
      expect(work.every(s => s.r === entry.target.reps && s.w === entry.target.weight)).toBe(true)
      expect(readSession({ ...entry, sets: entry.sets.map(s => ({ ...s, done: true })) }, cfg).ok).toBe(true)
    })
  }

  it('carries last session\'s reps instead when the profile starts from the last session', () => {
    const cfg = { id: '0025', sets: 2, reps: 10, weight: 40, prog: 'linear' }
    const [entry] = buildSessionEntries(history([15, 15], { startFrom: 'last' }), { id: 'r', prog: 'linear', ex: [cfg] })
    expect(entry.sets.map(s => [s.w, s.r])).toEqual([[42.5, 15], [42.5, 15]])
    expect(entry.target.reps).toBe(10)
    // …and marks the entry, so the workout card can say where the 15 came from.
    expect(entry.carried).toBe(true)
    expect(buildSessionEntries(history([15, 15]), { id: 'r', prog: 'linear', ex: [cfg] })[0].carried).toBeUndefined()
    expect(buildSessionEntries(history([10, 10], { startFrom: 'last' }), { id: 'r', prog: 'linear', ex: [cfg] })[0].carried).toBeUndefined()
  })

  it('does not add a warm-up row from a leftover warmup count', () => {
    const cfg = { id: '0025', sets: 2, reps: 10, weight: 40, warmupSets: 1 }
    const [entry] = buildSessionEntries(history([15, 15]), { id: 'r', prog: 'linear', ex: [cfg] })
    expect(entry.sets.map(s => s.r)).toEqual([10, 10])
    expect(entry.sets.some(isWarmupRow)).toBe(false)
  })

  it('splits the plan\'s reps evenly per side', () => {
    const cfg = { id: '0025', sets: 1, reps: 16, weight: 20, side: true, prog: 'linear' }
    const side = (w, r) => ({ w, r, done: true })
    const st = {
      unit: 'kg', exWeights: {}, routines: [],
      workouts: [{ d: '2026-01-01', routineIds: ['r'], entries: [{ id: '0025', target: { sets: 1, reps: 10, weight: 20, side: true }, sets: [
        { w: 22.5, r: 10, done: true, sides: { L: side(22.5, 5), R: side(20, 5) } },
      ] }] }],
    }
    const [entry] = buildSessionEntries(st, { id: 'r', ex: [cfg] })
    const row = entry.sets[0]
    expect(entry.plan.kind).toBe('up')
    expect([row.sides.L.r, row.sides.R.r]).toEqual([8, 8])
    expect(row.r).toBe(entry.target.reps)
  })

  it('stamps what the routine asked for on every entry, apart from the target it progressed', () => {
    const cfg = { id: '0025', sets: 2, reps: 10, weight: 40, prog: 'linear' }
    const [entry] = buildSessionEntries(history([15, 15]), { id: 'r', prog: 'linear', ex: [cfg] })
    expect(entry.planned).toEqual({ sets: 2, reps: 10, weight: 40 })
    expect(entry.target.weight).toBe(42.5)
  })

  it('opens an edited plan at its new numbers, and completing them reads as a hit', () => {
    const st = history([15, 15])
    st.workouts[0].entries[0].planned = { sets: 2, reps: 15, weight: 40 }
    const cfg = { id: '0025', sets: 3, reps: 10, weight: 40, prog: 'linear' }
    const [entry] = buildSessionEntries(st, { id: 'r', prog: 'linear', ex: [cfg] })
    const work = entry.sets.filter(s => !isWarmupRow(s))
    expect(entry.plan.kind).toBe('hold')
    expect(work.map(s => [s.w, s.r])).toEqual([[40, 10], [40, 10], [40, 10]])
    expect(entry.target).toMatchObject({ sets: 3, reps: 10, weight: 40 })
    expect(readSession({ ...entry, sets: entry.sets.map(s => ({ ...s, done: true })) }, cfg).ok).toBe(true)
  })

  it('returns a bare array — no { entries, excluded } wrapper', () => {
    const r = { id: 'r', prog: 'off', ex: [{ id: '0025', sets: 3, reps: 5, weight: 60 }] }
    const out = buildSessionEntries(st, r)
    expect(Array.isArray(out)).toBe(true)
    expect(out).toHaveLength(1)
  })

  // The "deload routine" switch is gone. A routine saved by an older build may still carry its
  // flag; it must not keep the session out of progression nor drop the prescription.
  it('ignores a stale excludeFromProgression on the routine', () => {
    const cfg = { id: '0025', sets: 2, reps: 10, weight: 40, prog: 'linear' }
    const stale = buildSessionEntries(history([15, 15]), { id: 'r', prog: 'linear', excludeFromProgression: true, ex: [cfg] })
    const normal = buildSessionEntries(history([15, 15]), { id: 'r', prog: 'linear', ex: [cfg] })
    expect(stale[0].noProg).toBeUndefined()
    expect(stale[0].plan.kind).toBe('up')
    expect(stale).toEqual(normal)
    expect(buildPlannedEntry(history([15, 15]), cfg, { id: 'r', prog: 'linear', excludeFromProgression: true, ex: [cfg] }))
      .toEqual(buildPlannedEntry(history([15, 15]), cfg, { id: 'r', prog: 'linear', ex: [cfg] }))
  })

  it('does not stamp rid — that is the merge helper’s job', () => {
    const r = { id: 'r', prog: 'off', ex: [{ id: '0025', sets: 3, reps: 5, weight: 60 }] }
    expect(buildSessionEntries(st, r)[0].rid).toBeUndefined()
  })
})

// A plan can give each set its own reps (cfg.setReps, saved by the config sheet with `reps` as
// the last set's). The session opens each row at its own reps, and a policy that decides reps
// moves the whole list together instead of flattening it into one number.
describe('per-set reps', () => {
  const BENCH = '0025'
  const PUSHUP = '0662'
  const pyramid = { id: BENCH, sets: 3, reps: 8, setReps: [12, 10, 8], setWeights: [40, 45, 50], weight: 50, prog: 'linear' }
  const st = { unit: 'kg', workouts: [], exWeights: {}, routines: [] }
  const work = e => e.sets.filter(s => !isWarmupRow(s))
  // One finished session of `cfg` in routine `r`, every row done at the reps given.
  const trained = (cfg, reps, w = cfg.weight) => {
    const [entry] = buildSessionEntries({ unit: 'kg', workouts: [], exWeights: {}, routines: [] }, { id: 'r', prog: cfg.prog, ex: [cfg] })
    return {
      unit: 'kg', exWeights: {}, routines: [],
      workouts: [{ d: '2026-01-01', routineIds: ['r'], entries: [{ ...entry, rid: 'r', sets: reps.map(r => ({ w, r, done: true })) }] }],
    }
  }

  it('opens each row at its own reps and weight, judged set by set', () => {
    const [entry] = buildSessionEntries(st, { id: 'r', prog: 'linear', ex: [pyramid] })
    expect(work(entry).map(s => [s.w, s.r])).toEqual([[40, 12], [45, 10], [50, 8]])
    expect(entry.target.setReps).toEqual([12, 10, 8])
    expect(entry.planned).toMatchObject({ sets: 3, reps: 8, setReps: [12, 10, 8] })
    expect(readSession({ ...entry, sets: entry.sets.map(s => ({ ...s, done: true })) }).ok).toBe(true)
  })

  it('keeps the pyramid when the weight goes up', () => {
    const [entry] = buildSessionEntries(trained(pyramid, [12, 10, 8]), { id: 'r', prog: 'linear', ex: [pyramid] })
    expect(entry.plan.kind).toBe('up')
    expect(work(entry).map(s => s.r)).toEqual([12, 10, 8])
  })

  it('does not count a set that missed its own reps as a hit', () => {
    const [entry] = buildSessionEntries(trained(pyramid, [9, 10, 8]), { id: 'r', prog: 'linear', ex: [pyramid] })
    expect(entry.plan.kind).toBe('hold')
  })

  it('opens an edit of one set\'s reps at the new list, not at one number for every set', () => {
    const edited = { ...pyramid, setReps: [12, 9, 8] }
    const [entry] = buildSessionEntries(trained(pyramid, [12, 10, 8]), { id: 'r', prog: 'linear', ex: [edited] })
    expect(entry.plan.why[0]).toBe('Plan changed — starting from your new target.')
    expect(work(entry).map(s => s.r)).toEqual([12, 9, 8])
    expect(entry.target.setReps).toEqual([12, 9, 8])
  })

  it('moves every set by the same amount when a policy decides the reps', () => {
    const cfg = { id: PUSHUP, sets: 3, reps: 8, setReps: [12, 10, 8], weight: 0, prog: 'linear' }
    const [entry] = buildSessionEntries(trained(cfg, [12, 10, 8], 0), { id: 'r', prog: 'linear', ex: [cfg] })
    expect(entry.plan).toMatchObject({ kind: 'up', reps: 9 })
    expect(work(entry).map(s => s.r)).toEqual([13, 11, 9])
    expect(entry.target).toMatchObject({ reps: 9, setReps: [13, 11, 9] })
  })

  it('ignores a list under double progression, whose range is every set\'s', () => {
    const cfg = { id: BENCH, sets: 3, reps: 12, repsMin: 8, setReps: [12, 10, 8], weight: 50, prog: 'double' }
    const [entry] = buildSessionEntries(st, { id: 'r', prog: 'double', ex: [cfg] })
    expect(work(entry).map(s => s.r)).toEqual([12, 12, 12])
    expect(entry.target).not.toHaveProperty('setReps')
    expect(entry.planned).not.toHaveProperty('setReps')
  })

  it('compares each row with its own planned reps to tell reps carried from last time', () => {
    const [entry] = buildSessionEntries({ ...trained(pyramid, [12, 10, 8]), startFrom: 'last' }, { id: 'r', prog: 'linear', ex: [pyramid] })
    expect(work(entry).map(s => s.r)).toEqual([12, 10, 8])
    expect(entry.carried).toBeUndefined()
  })

  it('puts the plan\'s per-set reps back in the settings sheet, and none for a uniform plan', () => {
    expect(plannedConfigOf({ target: { sets: 3, reps: 9, setReps: [13, 11, 9] }, planned: { sets: 3, reps: 8, setReps: [12, 10, 8] } }))
      .toEqual({ sets: 3, reps: 8, setReps: [12, 10, 8] })
    expect(plannedConfigOf({ target: { sets: 2, reps: 11, setReps: [11, 11] }, planned: { sets: 2, reps: 10 } }))
      .toEqual({ sets: 2, reps: 10 })
  })
})

// The mid-session settings sheet edits the plan, so it opens at the plan's sets and reps and at
// today's weight — never at a prescription's aim, climb or added set (#275).
describe('plannedConfigOf', () => {
  it('puts the plan\'s sets, reps and range back in place of today\'s', () => {
    const entry = {
      target: { id: '0025', mode: 'reps', sets: 3, reps: 9, repsMin: 8, weight: 42.5, prog: 'double' },
      planned: { sets: 3, reps: 12, repsMin: 8, weight: 40 },
    }
    expect(plannedConfigOf(entry)).toEqual({ id: '0025', mode: 'reps', sets: 3, reps: 12, repsMin: 8, weight: 42.5, prog: 'double' })
  })

  it('drops a bottom the plan does not have, and takes a hold\'s seconds', () => {
    expect(plannedConfigOf({ target: { sets: 3, reps: 13, repsMin: 10, weight: 0 }, planned: { sets: 2, reps: 10, weight: 0 } }))
      .toEqual({ sets: 2, reps: 10, weight: 0 })
    expect(plannedConfigOf({ target: { mode: 'time', sets: 2, sec: 50, weight: 0 }, planned: { sets: 2, sec: 45, weight: 0 } }).sec).toBe(45)
  })

  it('opens an entry built before plans were stamped at its target', () => {
    const target = { sets: 2, reps: 8, weight: 60 }
    expect(plannedConfigOf({ target })).toEqual(target)
    expect(plannedConfigOf({ target })).not.toBe(target)
  })
})
