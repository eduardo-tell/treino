// @vitest-environment happy-dom
// The "deload routine" switch is gone. A routine an older build saved with it on loses the flag
// when the saved copy is loaded, so no profile keeps a setting that no screen shows any more.
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), setRemoteAuth: () => {} }))
vi.mock('./useUI.js', () => ({ useUI: { getState: () => ({ toast: () => {} }) } }))

afterEach(() => { localStorage.clear() })

describe('loading a saved copy', () => {
  it('drops a stale excludeFromProgression from its routines and keeps the rest', async () => {
    localStorage.setItem('gym_state_v1', JSON.stringify({
      routines: [
        { id: 'old', name: 'Old deload', prog: 'off', excludeFromProgression: true, ex: [{ id: '0025', sets: 2, reps: 8, weight: 40 }] },
        { id: 'main', name: 'Main', ex: [] },
      ],
      workouts: [{ id: 'w', d: '2026-09-01', start: 1, excludeFromProgression: true, entries: [] }],
    }))
    vi.resetModules()
    const { useStore } = await import('./useStore.js')
    const { routines, workouts } = useStore.getState().S
    expect(routines.map(r => 'excludeFromProgression' in r)).toEqual([false, false])
    expect(routines[0]).toMatchObject({ id: 'old', name: 'Old deload', prog: 'off', ex: [{ id: '0025', sets: 2, reps: 8, weight: 40 }] })
    // A past workout kept out of progression is history, and stays as it was saved.
    expect(workouts[0].excludeFromProgression).toBe(true)
  })
})
