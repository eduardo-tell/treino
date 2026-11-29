import { describe, it, expect } from 'vitest'
import { matchExercise, normalizeStr, searchExercises, EXIDX, CATALOGUE, imgSrc, gifSrc } from './exercises.js'
import { _setLangState } from './i18n-core.js'
import ptBR from '../exercise-names/pt-BR.js'

describe('normalizeStr', () => {
  it('handles null, undefined and empty strings', () => {
    expect(normalizeStr(null)).toBe('')
    expect(normalizeStr(undefined)).toBe('')
    expect(normalizeStr('')).toBe('')
  })

  it('lowercases text and removes diacritics / accents', () => {
    expect(normalizeStr('Elevação Lateral')).toBe('elevacao lateral')
    expect(normalizeStr('SUPINO INCLINADO COM HALTERES')).toBe('supino inclinado com halteres')
    expect(normalizeStr('Tríceps & Panturrilhas')).toBe('triceps & panturrilhas')
    expect(normalizeStr('Quadríceps / Glúteos')).toBe('quadriceps / gluteos')
  })
})

describe('matchExercise', () => {
  const benchPress = {
    id: '0025',
    n: 'barbell bench press',
    bp: 'chest',
    tg: 'pectorals',
    eq: 'barbell',
    sm: ['triceps', 'deltoids'],
    desc: 'Classic chest exercise using a barbell on a flat bench.'
  }

  const lateralRaise = {
    id: '0283',
    n: 'dumbbell lateral raise',
    bp: 'shoulders',
    tg: 'delts',
    eq: 'dumbbell',
    sm: ['traps'],
    desc: 'Shoulder isolation movement.'
  }

  it('returns true for empty or whitespace-only query', () => {
    expect(matchExercise(benchPress, '')).toBe(true)
    expect(matchExercise(benchPress, '   ')).toBe(true)
    expect(matchExercise(benchPress, null)).toBe(true)
  })

  it('matches exact and partial words in exercise name regardless of case', () => {
    expect(matchExercise(benchPress, 'bench')).toBe(true)
    expect(matchExercise(benchPress, 'BENCH')).toBe(true)
    expect(matchExercise(benchPress, 'barbell')).toBe(true)
    expect(matchExercise(benchPress, 'press')).toBe(true)
    expect(matchExercise(benchPress, 'squat')).toBe(false)
  })

  it('matches multiple tokens in ANY order (not just sequential)', () => {
    // "bench barbell" is reversed order compared to "barbell bench press"
    expect(matchExercise(benchPress, 'bench barbell')).toBe(true)
    expect(matchExercise(benchPress, 'press bench barbell')).toBe(true)
    expect(matchExercise(benchPress, 'barbell press chest')).toBe(true)
    expect(matchExercise(benchPress, 'bench squat')).toBe(false)
  })

  it('matches target muscle, equipment, secondary muscles and description', () => {
    expect(matchExercise(benchPress, 'pectorals')).toBe(true)
    expect(matchExercise(benchPress, 'triceps barbell')).toBe(true)
    expect(matchExercise(benchPress, 'flat bench')).toBe(true)
    expect(matchExercise(lateralRaise, 'dumbbell shoulder')).toBe(true)
  })

  it('matches accent-insensitively', () => {
    const customEx = {
      id: 'custom-1',
      n: 'Elevação de Panturrilha',
      bp: 'lower legs',
      tg: 'calves',
      eq: 'body weight',
      desc: 'Exercício para panturrilhas em pé.'
    }

    expect(matchExercise(customEx, 'elevacao')).toBe(true)
    expect(matchExercise(customEx, 'elevação')).toBe(true)
    expect(matchExercise(customEx, 'panturrilha elevacao')).toBe(true)
    expect(matchExercise(customEx, 'ELEVACAO PE')).toBe(true)
  })

  it('matches translated UI terms when a language is active', () => {
    _setLangState('pt', {
      chest: 'peito',
      barbell: 'barra',
      dumbbell: 'halteres',
      shoulders: 'ombros'
    }, null)

    // "peito" is the translated bp, "barra" is the translated eq
    expect(matchExercise(benchPress, 'peito')).toBe(true)
    expect(matchExercise(benchPress, 'barra')).toBe(true)
    expect(matchExercise(benchPress, 'peito barra bench')).toBe(true)
    expect(matchExercise(lateralRaise, 'halteres ombros')).toBe(true)
  })

  // The pt-BR exercise-name pack (!16) renames the catalogue in the UI. Searching has to reach
  // that name as well as the canonical English one, or the library goes dark for pt-BR profiles
  // the moment they type what they see on screen.
  it('matches the localized exercise name as well as the English one', () => {
    _setLangState('pt-BR', {}, null, { '0025': 'supino reto com barra' })

    expect(matchExercise(benchPress, 'supino')).toBe(true)
    expect(matchExercise(benchPress, 'supino barra')).toBe(true)
    expect(matchExercise(benchPress, 'bench press')).toBe(true)   // English still reaches it
    expect(matchExercise(lateralRaise, 'supino')).toBe(false)     // untranslated entry unaffected
  })

  it('rebuilds the cached haystack when the language changes', () => {
    _setLangState('pt-BR', {}, null, { '0025': 'supino reto com barra' })
    expect(matchExercise(benchPress, 'supino')).toBe(true)

    _setLangState('en', null, null, null)
    expect(matchExercise(benchPress, 'supino')).toBe(false)
    expect(matchExercise(benchPress, 'bench')).toBe(true)
  })
})

// Four sled press names came in from the dataset with the degree sign's UTF-8 bytes read as
// cp1251 ("45в°"): they showed that way everywhere, and a search for 45° missed them.
describe('the exercise dataset', () => {
  it('has no names garbled by a wrong text encoding', async () => {
    const { EXDB } = await import('./exercises-data.js')
    const garbled = EXDB.filter(e => /в°|Ã|Â|â€/.test(e.n)).map(e => e.id + ' ' + e.n)
    expect(garbled).toEqual([])
    expect(EXDB.find(e => e.id === '0739').n).toBe('sled 45° leg press')
  })

  it('finds the sled presses by their angle', async () => {
    const { EXDB } = await import('./exercises-data.js')
    const found = EXDB.filter(e => matchExercise(e, '45° leg press')).map(e => e.id)
    expect(found).toEqual(expect.arrayContaining(['0739', '1464', '0740']))
  })

  it('includes the plate-loaded machine row and its still', () => {
    const ex = EXIDX['9001']
    expect(ex).toMatchObject({ n: 'machine row', bp: 'back', eq: 'leverage machine', tg: 'lats' })
    expect(ptBR['9001']).toBe('remada máquina')
    expect(imgSrc(ex)).toBe('/exercises/remada-maquina.png')
    expect(gifSrc(ex)).toBe('/exercises/remada-maquina.png')
  })

  it('includes the articulated row, the high-pulley pulldown and the pec deck', () => {
    expect(EXIDX['9002']).toMatchObject({ n: 'lever articulated row', bp: 'back', eq: 'leverage machine', tg: 'upper back' })
    expect(EXIDX['9003']).toMatchObject({ n: 'cable high pulley pulldown', bp: 'back', eq: 'cable', tg: 'lats' })
    expect(EXIDX['9004']).toMatchObject({ n: 'pec deck fly', bp: 'chest', eq: 'leverage machine', tg: 'pectorals' })
    expect(ptBR['9002']).toBe('remada articulada')
    expect(ptBR['9003']).toBe('pull down na polia alta')
    expect(ptBR['9004']).toBe('peck deck (voador)')
    for (const id of ['9002', '9003', '9004']) {
      expect(imgSrc(EXIDX[id])).toMatch(/\.jpg$/)
      expect(gifSrc(EXIDX[id])).toMatch(/\.gif$/)
    }
  })

  it('finds the new machines by their Portuguese gym names', () => {
    _setLangState('pt-BR', {}, null, ptBR)
    try {
      const ids = query => CATALOGUE.filter(e => matchExercise(e, query)).map(e => e.id)
      expect(ids('remada articulada')).toContain('9002')
      expect(ids('pull down')).toContain('9003')
      expect(ids('polia alta')).toContain('9003')
      expect(ids('peck deck')).toContain('9004')
      expect(ids('voador')).toContain('9004')
      // A phrase puts the name that holds it ahead of names with the words scattered around.
      expect(searchExercises(CATALOGUE, 'pull down')[0].id).toBe('9003')
      expect(searchExercises(CATALOGUE, 'remada articulada')[0].id).toBe('9002')
      expect(searchExercises(CATALOGUE, 'peck deck')[0].id).toBe('9004')
    } finally {
      _setLangState('en')
    }
  })
})
