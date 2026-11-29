// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { EXDB } from './lib/exercises.js'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { exConfigSheet } from './sheets.jsx'

// The exercise settings' number fields with a floor (a drop-set's drops and weight drop, a
// rest-pause's reps and rest) or a range (the Epley deload) were clamped on every keystroke, like
// the workout duration was: an emptied field snapped back to its minimum and the digits typed next
// landed after it, so a weight drop retyped as 20 read 520 and a deload typed as 80 read 95.
const ex = EXDB.find(e => e.id === '0009')   // a weighted machine exercise: Epley deload applies
const mounted = []

function renderConfig(cfg) {
  const onSave = vi.fn()
  exConfigSheet(ex, { sets: 3, reps: 10, weight: 40, mode: 'reps', ...cfg }, onSave)
  const sheet = useUI.getState().sheets.at(-1)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  return { host, onSave }
}
// The last field so labelled: "Rest (s)" is also the exercise's own rest, further up the sheet.
const field = (host, label) => [...host.querySelectorAll('.stp-w')].filter(w => w.querySelector('.stp-l')?.textContent === label).at(-1).querySelector('input.num')
function type(el, value) {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
const leave = el => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
const save = host => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save').click()

describe('exercise settings: typing into a field with a minimum', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    useUI.setState({ sheets: [] })
    useStore.setState(s => ({ S: { ...s.S, unit: 'kg' } }))
    document.body.innerHTML = ''
  })
  afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })

  it('lets a drop-set field be emptied and retyped, and saves what was typed', () => {
    const { host, onSave } = renderConfig({ intensifier: { type: 'dropset', count: 2, pct: 10 } })
    const pct = field(host, 'Weight drop (%)')
    act(() => type(pct, ''))
    expect(pct.value).toBe('')
    act(() => type(pct, '20'))
    expect(pct.value).toBe('20')
    const drops = field(host, 'Drops')
    act(() => type(drops, ''))
    act(() => type(drops, '3'))
    expect(drops.value).toBe('3')
    act(() => save(host))
    expect(onSave.mock.calls[0][0].intensifier).toEqual({ type: 'dropset', count: 3, pct: 20 })
  })

  it('holds a field left below its minimum to it, on leaving it or on saving straight from it', () => {
    const { host, onSave } = renderConfig({ intensifier: { type: 'restpause', totalReps: 8, restSec: 15 } })
    const rest = field(host, 'Rest (s)')
    act(() => type(rest, '2'))
    expect(rest.value).toBe('2')
    act(() => leave(rest))
    expect(rest.value).toBe('5')
    act(() => type(field(host, 'Rest-pause reps'), ''))   // saved without leaving the field
    act(() => save(host))
    expect(onSave.mock.calls[0][0].intensifier).toEqual({ type: 'restpause', totalReps: 1, restSec: 5 })
  })

  it('lets the deload percentage be retyped, held to 50–95 on leaving the field', () => {
    const { host, onSave } = renderConfig({ prog: 'linear' })
    const deload = field(host, 'Deload 1RM (%)')
    expect(deload.value).toBe('90')
    act(() => type(deload, ''))
    expect(deload.value).toBe('')
    act(() => type(deload, '8'))
    expect(deload.value).toBe('8')
    act(() => type(deload, '80'))
    expect(deload.value).toBe('80')
    act(() => leave(deload))
    expect(deload.value).toBe('80')
    act(() => type(deload, '99'))
    act(() => leave(deload))
    expect(deload.value).toBe('95')
    act(() => type(deload, '85'))
    act(() => save(host))
    expect(onSave.mock.calls[0][0].deloadFactor).toBe(0.85)
  })
})

describe('exercise settings: one weight per set', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    useUI.setState({ sheets: [] })
    useStore.setState(s => ({ S: { ...s.S, unit: 'kg' } }))
    document.body.innerHTML = ''
  })
  afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })
  const labels = host => [...host.querySelectorAll('.stp-l')].map(l => l.textContent)
  const setRows = host => [...host.querySelectorAll('.plan-set-table .setrow')]

  it('uses the workout set layout with weight, reps and completion for each planned set', () => {
    const { host } = renderConfig({ mode: 'time', sec: 45, weight: 10, bodyweight: true, side: true, warmupSets: 2 })
    expect(setRows(host)).toHaveLength(3)
    expect(host.querySelector('.plan-set-table .sethead .w-sp').textContent).toBe('Weight (kg)')
    expect(host.querySelectorAll('.plan-set-table [role="checkbox"]')).toHaveLength(3)
    expect(labels(host)).not.toContain('Warm-up sets')
    expect(labels(host)).not.toContain('Added (kg)')
    expect(host.textContent).not.toContain('Bodyweight')
    expect(host.textContent).not.toContain('Reps per side')
    expect(host.textContent).not.toContain('No weight to enter')
  })

  it('saves each set weight and drops the retired flags', () => {
    const { host, onSave } = renderConfig({ mode: 'reps', sets: 2, reps: 8, weight: 40, bodyweight: true, side: true, warmupSets: 2, repsMax: 20 })
    const rows = setRows(host)
    expect(host.querySelector('.plan-set-table .sethead .r-sp').textContent).toBe('Reps')
    expect(rows[0].querySelectorAll('input.num')).toHaveLength(2)
    act(() => type(rows[0].querySelector('.stp.w input.num'), '50'))
    act(() => type(rows[0].querySelector('.stp.r input.num'), '12'))
    // Each set's reps are its own: the second row keeps its 8.
    expect(rows[1].querySelector('.stp.r input.num').value).toBe('8')
    act(() => rows[0].querySelector('[role="checkbox"]').click())
    expect(rows[0].classList.contains('done')).toBe(true)
    act(() => save(host))
    const saved = onSave.mock.calls[0][0]
    expect(saved.setWeights).toEqual([50, 40])
    expect(saved.setReps).toEqual([12, 8])
    expect(saved.reps).toBe(8)   // the last set's, like `weight`
    expect(saved.weight).toBe(40)
    expect(saved.sets).toBe(2)
    expect(saved.bodyweight).toBeUndefined()
    expect(saved.side).toBeUndefined()
    expect(saved.warmupSets).toBeUndefined()
    expect(saved.repsMax).toBeUndefined()
  })
})

// The bug report: editing one set's weight or reps changed the sets after it. In the plan each
// row is its own set, for reps as much as for weight.
describe('exercise settings: one set edited on its own', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    useUI.setState({ sheets: [] })
    useStore.setState(s => ({ S: { ...s.S, unit: 'kg' } }))
    document.body.innerHTML = ''
  })
  afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })
  const setRows = host => [...host.querySelectorAll('.plan-set-table .setrow')]
  const repsOf = host => setRows(host).map(r => r.querySelector('.stp.r input.num')?.value)
  const weightsOf = host => setRows(host).map(r => r.querySelector('.stp.w input.num').value)
  const button = (host, label) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)

  it('changes only set 1 when its reps are typed or stepped, and saves the reps of every set', () => {
    const { host, onSave } = renderConfig({ sets: 3, reps: 10, weight: 40 })
    expect(repsOf(host)).toEqual(['10', '10', '10'])
    act(() => type(setRows(host)[0].querySelector('.stp.r input.num'), '12'))
    expect(repsOf(host)).toEqual(['12', '10', '10'])
    act(() => setRows(host)[1].querySelector('.stp.r button[aria-label="Decrease"]').click())
    expect(repsOf(host)).toEqual(['12', '9', '10'])
    expect(weightsOf(host)).toEqual(['40', '40', '40'])
    act(() => save(host))
    expect(onSave.mock.calls[0][0]).toMatchObject({ sets: 3, reps: 10, setReps: [12, 9, 10], setWeights: [40, 40, 40] })
  })

  it('changes only set 1 when its weight is typed or stepped', () => {
    const { host, onSave } = renderConfig({ sets: 3, reps: 10, weight: 40 })
    act(() => type(setRows(host)[0].querySelector('.stp.w input.num'), '50'))
    act(() => setRows(host)[0].querySelector('.stp.w button[aria-label="Increase"]').click())
    expect(weightsOf(host)).toEqual(['52.5', '40', '40'])
    expect(repsOf(host)).toEqual(['10', '10', '10'])
    act(() => save(host))
    expect(onSave.mock.calls[0][0]).toMatchObject({ setWeights: [52.5, 40, 40], setReps: [10, 10, 10] })
  })

  it('opens a saved pyramid at each set\'s reps, and keeps the lists in step when sets are added or removed', () => {
    const { host, onSave } = renderConfig({ sets: 3, reps: 8, setReps: [12, 10, 8], setWeights: [40, 45, 50], weight: 50 })
    expect(repsOf(host)).toEqual(['12', '10', '8'])
    act(() => button(host, 'Add set').click())
    expect(repsOf(host)).toEqual(['12', '10', '8', '8'])
    expect(weightsOf(host)).toEqual(['40', '45', '50', '50'])
    act(() => setRows(host)[1].querySelector('button.n').click())   // removes set 2
    expect(repsOf(host)).toEqual(['12', '8', '8'])
    expect(weightsOf(host)).toEqual(['40', '50', '50'])
    act(() => save(host))
    expect(onSave.mock.calls[0][0]).toMatchObject({ sets: 3, reps: 8, setReps: [12, 8, 8], setWeights: [40, 50, 50] })
  })

  it('shows a double-progression range on every row and saves no per-set list', () => {
    const { host, onSave } = renderConfig({ sets: 2, reps: 12, repsMin: 8, setReps: [12, 9], prog: 'double' })
    expect(setRows(host).map(r => r.querySelector('.stp.r').textContent)).toEqual(['8–12', '8–12'])
    expect(setRows(host)[0].querySelector('.stp.r input')).toBeNull()
    act(() => save(host))
    const saved = onSave.mock.calls[0][0]
    expect(saved).toMatchObject({ reps: 12, repsMin: 8 })
    expect(saved.setReps).toBeUndefined()
  })

  it('keeps a double-progression range when a set is removed, whatever per-set list is left over', () => {
    // A pyramid saved under linear, its routine since moved to double progression: the stale
    // list must not hand the range a new top when a set goes.
    const { host, onSave } = renderConfig({ sets: 3, reps: 12, repsMin: 8, setReps: [12, 10, 8], prog: 'double' })
    act(() => setRows(host)[2].querySelector('button.n').click())   // removes set 3
    expect(setRows(host).map(r => r.querySelector('.stp.r').textContent)).toEqual(['8–12', '8–12'])
    act(() => save(host))
    const saved = onSave.mock.calls[0][0]
    expect(saved).toMatchObject({ sets: 2, reps: 12, repsMin: 8 })
    expect(saved.setReps).toBeUndefined()
  })
})
