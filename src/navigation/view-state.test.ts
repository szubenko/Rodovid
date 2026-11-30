import { describe, expect, it } from 'vitest'
import { initialView, portraitMapBaseZoom, viewReducer, type ViewAction, type MapScreen } from './view-state'

const visit = (key: string, screen: MapScreen | 'person', personId: string, navigationType: 'POP' | 'PUSH' | 'REPLACE' = 'PUSH'): ViewAction =>
  ({ type: 'visit', key, route: { screen, personId }, navigationType })

describe('view history', () => {
  it('keeps Усі and Усі 2 cameras and branches independent', () => {
    let state = initialView('I1', 3, 'one', { screen: 'isi-relatives', personId: 'I1' }, .6)
    state = viewReducer(state, { type: 'map', settings: { zoom: .7, collapsedAncestorIds: ['I2'] } })
    const original = state.current.map
    state = viewReducer(state, visit('two', 'isi-relatives-2', 'I1'))
    expect(state.current.map).toMatchObject({ zoom: portraitMapBaseZoom })
    expect(state.current.map.collapsedAncestorIds).toBeUndefined()
    state = viewReducer(state, { type: 'map', settings: { zoom: .2, expandedChildPersonIds: ['I1'] } })
    const copy = state.current.map
    state = viewReducer(state, visit('one-again', 'isi-relatives', 'I1'))
    expect(state.current.map).toEqual(original)
    state = viewReducer(state, visit('two-again', 'isi-relatives-2', 'I1'))
    expect(state.current.map).toEqual(copy)
  })
  it('keeps old and new relatives cameras and folds independent when switching tabs', () => {
    let state = initialView('I1', 3, 'old', { screen: 'relatives', personId: 'I1' })
    state = viewReducer(state, { type: 'map', settings: { zoom: .7, collapsedSiblingIds: ['I32'] } })
    const oldMap = state.current.map
    state = viewReducer(state, visit('new', 'relatives-2', 'I1'))
    expect(state.current.map.collapsedSiblingIds).toBeUndefined()
    state = viewReducer(state, { type: 'map', settings: { zoom: .15, collapsedAncestorIds: ['I2'] } })
    const newMap = state.current.map
    state = viewReducer(state, visit('old-again', 'relatives', 'I1'))
    expect(state.current.map).toEqual(oldMap)
    state = viewReducer(state, visit('new-again', 'relatives-2', 'I1'))
    expect(state.current.map).toEqual(newMap)
  })
  it.each(['vertical-design', 'vertical-minimal'] as const)('restores %s and density independently of the original vertical diagram', screen => {
    let state = initialView('I1', 3, 'original', { screen: 'vertical', personId: 'I1' }, .6)
    const original = state.current
    state = viewReducer(state, visit('portrait', screen, 'I1'))
    state = viewReducer(state, { type: 'map', settings: { compactCards: true, zoom: 1.25, generations: 5, expandedSiblingIds: ['I12'] } })
    const portrait = state.current
    state = viewReducer(state, visit('parent', screen, 'I2'))
    expect(state.current).toMatchObject({ mapScreen: screen, map: { compactCards: true, zoom: .3 } })
    expect(state.current.map.expandedSiblingIds).toBeUndefined()
    state = viewReducer(state, visit('portrait', screen, 'I1', 'POP'))
    expect(state.current).toEqual(portrait)
    state = viewReducer(state, visit('original', 'vertical', 'I1', 'POP'))
    expect(state.current).toEqual(original)
  })
  it('starts portrait diagrams at 30% and other atlas diagrams at 60%, and restores saved cameras on tab switches', () => {
    for (const screen of ['tree', 'horizontal', 'vertical', 'vertical-design', 'vertical-minimal', 'relatives', 'relatives-2'] as const) {
      const initial = initialView('I1', 3, 'direct', { screen, personId: 'I1' }, 0.6)
      const portrait = screen === 'vertical-design' || screen === 'vertical-minimal' || screen === 'relatives' || screen === 'relatives-2'
      const pan = portrait ? .35 : .2
      expect(initial.current.map).toMatchObject({ zoom: portrait ? .3 : .6, pan: { x: pan, y: pan } })
      const changed = viewReducer(initial, { type: 'map', settings: { zoom: 2, pan: { x: -0.1, y: 0.4 } } })
      expect(viewReducer(changed, { type: 'reset-map' }).current.map).toEqual(initial.current.map)
      expect(viewReducer(changed, visit('relative', screen, 'I2')).current.map).toEqual(initial.current.map)
    }
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I1' }, 0.6)
    expect(state.current.map.zoom).toBe(0.6)
    expect(state.current.map.pan.x).toBeCloseTo(0.2)
    state = viewReducer(state, { type: 'map', settings: { zoom: 2, pan: { x: 0.2, y: 0.3 } } })
    const circle = state.current
    state = viewReducer(state, visit('b', 'horizontal', 'I1'))
    expect(state.current.map).toMatchObject({ zoom: 0.6, pan: { x: 0.2, y: 0.2 } })
    state = viewReducer(state, visit('c', 'tree', 'I1'))
    expect(state.current.map).toEqual(circle.map)
    state = viewReducer(state, visit('a', 'tree', 'I1', 'POP'))
    expect(state.current).toEqual(circle)
    state = viewReducer(state, visit('d', 'tree', 'I2'))
    expect(state.current.map.zoom).toBe(0.6)
  })

  it('keeps the same diagram separate for different centers and honors explicit resets', () => {
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I1' }, .6)
    state = viewReducer(state, { type: 'map', settings: { zoom: 2 } })
    state = viewReducer(state, visit('b', 'horizontal', 'I1'))
    state = viewReducer(state, visit('c', 'horizontal', 'I2'))
    state = viewReducer(state, visit('d', 'tree', 'I2'))
    expect(state.current.map.zoom).toBe(.6)
    state = viewReducer(state, { type: 'map', settings: { zoom: 3 } })
    state = viewReducer(state, visit('e', 'person', 'I1'))
    state = viewReducer(state, visit('f', 'tree', 'I1'))
    expect(state.current.map.zoom).toBe(2)
    state = viewReducer(state, visit('g', 'horizontal', 'I1'))
    state = viewReducer(state, { type: 'visit', key: 'h', route: { screen: 'tree', personId: 'I1' }, navigationType: 'PUSH', resetMap: true })
    expect(state.current.map.zoom).toBe(.6)
  })
  it('starts in vertical mode and restores its camera and evidence after rooms or other maps', () => {
    let state = initialView('I1', 3, 'vertical', { screen: 'vertical', personId: 'I2' })
    expect(state.current).toMatchObject({ mapScreen: 'vertical', centerPersonId: 'I2' })
    state = viewReducer(state, { type: 'map', settings: { zoom: 1.5, pan: { x: -0.2, y: 0.3 }, generations: 5 } })
    state = viewReducer(state, { type: 'relationship', id: 'evidence' })
    const vertical = state.current
    state = viewReducer(state, visit('room', 'person', 'I2'))
    expect(state.current.mapScreen).toBe('vertical')
    state = viewReducer(state, visit('horizontal', 'horizontal', 'I2'))
    expect(state.current).toMatchObject({ mapScreen: 'horizontal', map: { zoom: 1, pan: { x: 0, y: 0 }, generations: 5 } })
    state = viewReducer(state, visit('vertical', 'vertical', 'I2', 'POP'))
    expect(state.current).toEqual(vertical)
    state = viewReducer(state, visit('relative', 'vertical', 'I3'))
    expect(state.current).toMatchObject({ centerPersonId: 'I3', mapScreen: 'vertical', map: { zoom: 1, generations: 3 } })
    expect(state.homePersonId).toBe('I1')
  })
  it('keeps the full-family tab separate from the original vertical tab and restores branches with history', () => {
    let state = initialView('I1', 3, 'vertical', { screen: 'vertical', personId: 'I1' })
    state = viewReducer(state, { type: 'map', settings: { zoom: 1.25 } })
    const original = state.current
    state = viewReducer(state, visit('full', 'relatives', 'I1'))
    expect(state.current).toMatchObject({ mapScreen: 'relatives', map: { zoom: portraitMapBaseZoom } })
    state = viewReducer(state, { type: 'map', settings: { collapsedSiblingIds: ['I69'], collapsedAncestorIds: ['I2'], zoom: 0.15 } })
    const full = state.current
    state = viewReducer(state, visit('room', 'person', 'I1'))
    expect(state.current.mapScreen).toBe('relatives')
    state = viewReducer(state, visit('full', 'relatives', 'I1', 'POP'))
    expect(state.current).toEqual(full)
    state = viewReducer(state, visit('vertical', 'vertical', 'I1', 'POP'))
    expect(state.current).toEqual(original)
    state = viewReducer(state, visit('full', 'relatives', 'I1', 'POP'))
    expect(state.current).toEqual(full)
    state = viewReducer(state, visit('relative', 'relatives', 'I3'))
    expect(state.current.map.collapsedSiblingIds).toBeUndefined()
    expect(state.current.map.collapsedAncestorIds).toBeUndefined()
    state = viewReducer(state, visit('another', 'vertical', 'I3'))
    expect(state.current.map.collapsedSiblingIds).toBeUndefined()
  })
  it('separates map cameras, retains horizontal mode through rooms and restores snapshots', () => {
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I1' })
    state = viewReducer(state, { type: 'map', settings: { zoom: 2, pan: { x: 0.2, y: -0.1 }, generations: 5 } })
    const radial = state.current
    state = viewReducer(state, visit('b', 'horizontal', 'I1'))
    expect(state.current).toMatchObject({ mapScreen: 'horizontal', map: { zoom: 1, pan: { x: 0, y: 0 }, generations: 5 } })
    state = viewReducer(state, { type: 'map', settings: { zoom: 1.5 } })
    state = viewReducer(state, { type: 'relationship', id: 'evidence' })
    const horizontal = state.current
    state = viewReducer(state, visit('c', 'person', 'I1'))
    expect(state.current.mapScreen).toBe('horizontal')
    state = viewReducer(state, visit('b', 'horizontal', 'I1', 'POP'))
    expect(state.current).toEqual(horizontal)
    state = viewReducer(state, visit('a', 'tree', 'I1', 'POP'))
    expect(state.current).toEqual(radial)
    state = viewReducer(state, visit('d', 'horizontal', 'I2'))
    expect(state.current).toMatchObject({ centerPersonId: 'I2', map: { generations: 3, zoom: 1 } })
    expect(state.homePersonId).toBe('I1')
  })
  it('resets the home view from its room and restores that room snapshot on Back', () => {
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I1' })
    state = viewReducer(state, { type: 'map', settings: { generations: 5, zoom: 2, pan: { x: 70, y: -30 }, collapsedAppearanceIds: ['branch'] } })
    state = viewReducer(state, visit('b', 'person', 'I1'))
    const room = state.current
    state = viewReducer(state, { type: 'visit', key: 'c', route: { screen: 'tree', personId: 'I1' }, navigationType: 'PUSH', resetMap: true })
    expect(state.current.map).toEqual({ generations: 3, zoom: 1, pan: { x: 0, y: 0 }, collapsedAppearanceIds: [] })
    state = viewReducer(state, visit('b', 'person', 'I1', 'POP'))
    expect(state.current).toEqual(room)
    state = viewReducer(state, visit('c', 'tree', 'I1', 'POP'))
    expect(state.current.map.zoom).toBe(1)
  })

  it('resets in place without adding a Back step and keeps the reset on Forward', () => {
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I2' })
    state = viewReducer(state, visit('b', 'tree', 'I1'))
    state = viewReducer(state, { type: 'map', settings: { zoom: 2, generations: 6, pan: { x: 10, y: 50 }, collapsedAppearanceIds: ['branch'] } })
    state = viewReducer(state, { type: 'relationship', id: 'relation' })
    state = viewReducer(state, { type: 'reset-map' })
    expect(state.trail).toEqual(['a', 'b'])
    expect(state.current.map).toEqual({ generations: 3, zoom: 1, pan: { x: 0, y: 0 }, collapsedAppearanceIds: [] })
    expect(state.current.selectedRelationshipId).toBeNull()
    state = viewReducer(state, visit('a', 'tree', 'I2', 'POP'))
    state = viewReducer(state, visit('b', 'tree', 'I1', 'POP'))
    expect(state.current.map.zoom).toBe(1)
  })

  it('keeps home independent of the center and room person, resetting new centers', () => {
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I1' })
    state = viewReducer(state, { type: 'map', settings: { zoom: 2, generations: 4 } })
    state = viewReducer(state, visit('b', 'person', 'I2'))
    expect(state.current).toMatchObject({ screen: 'person', personId: 'I2', centerPersonId: 'I1', map: { zoom: 2 } })
    state = viewReducer(state, visit('c', 'tree', 'I2'))
    expect(state.homePersonId).toBe('I1')
    expect(state.current).toMatchObject({ centerPersonId: 'I2', map: { zoom: 1, generations: 3 } })
  })

  it('restores each appearance of the same URL and its full map/relationship state on back and forward', () => {
    let state = initialView('I1', 3, 'a', { screen: 'tree', personId: 'I2' })
    state = viewReducer(state, { type: 'map', settings: { zoom: 2, pan: { x: 50, y: -10 }, collapsedAppearanceIds: ['branch-a'] } })
    state = viewReducer(state, { type: 'relationship', id: 'relation-a' })
    const first = state.current
    state = viewReducer(state, visit('b', 'tree', 'I3'))
    state = viewReducer(state, visit('c', 'tree', 'I2'))
    expect(state.current.map.zoom).toBe(1)
    state = viewReducer(state, visit('a', 'tree', 'I2', 'POP'))
    expect(state.current).toEqual(first)
    expect(state.position).toBe(0)
    state = viewReducer(state, visit('c', 'tree', 'I2', 'POP'))
    expect(state.current.map.zoom).toBe(1)
    expect(state.current.selectedRelationshipId).toBeNull()
  })

  it('replaces the root entry and discards forward navigation when branching', () => {
    let state = initialView('I1', 3, 'root', { screen: 'missing', personId: null })
    state = viewReducer(state, visit('a', 'tree', 'I1', 'REPLACE'))
    expect(state.trail).toEqual(['a'])
    state = viewReducer(state, visit('b', 'person', 'I2'))
    state = viewReducer(state, visit('a', 'tree', 'I1', 'POP'))
    state = viewReducer(state, visit('c', 'person', 'I3'))
    expect(state.trail).toEqual(['a', 'c'])
    expect(state.position).toBe(1)
  })

  it('starts direct rooms and unknown history entries without a back target', () => {
    let state = initialView('I1', 3, 'direct', { screen: 'person', personId: 'I2' })
    expect(state.current.centerPersonId).toBe('I2')
    expect(state.position).toBe(0)
    state = viewReducer(state, visit('old-session', 'tree', 'I3', 'POP'))
    expect(state.trail).toEqual(['old-session'])
    expect(state.current.personId).toBe('I3')
  })
})
