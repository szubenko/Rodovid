import { expect, it } from 'vitest'
import { familyDataSchema } from '../data/schema'
import fixture from '../../tests/fixtures/data-contract/full.json'
import { areaBoundary, formatPlaceYear, groupPlaceEntries, personPlaces, placeEventYear } from './places-data'
import actualFamily from '../../generated/family.json'
import { biographyTimeline } from '../graph/person-tooltip-data'

it('groups event places by shared IDs without inventing coordinates or dropping alternatives', () => {
  const family = familyDataSchema.parse(fixture)
  const place = family.claims.find(c => c.field === 'place')!
  family.claims.push({ ...place, id: 'second-place-link', target: { kind: 'event', id: 'event-birth' }, isPrimary: false })
  const entries = personPlaces(family, 'I1')
  expect(entries).toHaveLength(1)
  expect(entries[0]!.events).toHaveLength(2)
  expect(entries[0]!.place.coordinates).toEqual({ latitude: 0, longitude: 0 })
  delete family.places[0]!.coordinates
  expect(personPlaces(family, 'I1')[0]!.place.coordinates).toBeUndefined()
})

it('groups prepared shared locations without mutating or merging the original records', () => {
  const family = familyDataSchema.parse(fixture)
  const entry = personPlaces(family, 'I1')[0]!
  const duplicate = { place: { ...entry.place, id: 'another-place' }, events: entry.events.map(item => ({ ...item, primary: false })) }
  const groups = groupPlaceEntries([entry, duplicate])
  expect(groups).toHaveLength(1)
  expect(groups[0]!.events).toHaveLength(entry.events.length)
  expect(duplicate.place.id).toBe('another-place')
  delete duplicate.place.coordinates
  expect(groupPlaceEntries([entry, duplicate])).toHaveLength(1)
})

it('merges an unlocated short name only with an unambiguous mapped place', () => {
  const family = familyDataSchema.parse(fixture)
  const entry = personPlaces(family, 'I1')[0]!
  const mapped = { ...entry, place: { ...entry.place, displayName: 'Стара Сіль, Львівщина' } }
  const unlocated = { ...entry, place: { ...entry.place, id: 'short', displayName: 'Стара Сіль', coordinates: undefined } }
  expect(groupPlaceEntries([unlocated, mapped])).toHaveLength(1)
  const other = { ...mapped, place: { ...mapped.place, id: 'other', coordinates: { latitude: 1, longitude: 1 } } }
  expect(groupPlaceEntries([unlocated, mapped, other])).toHaveLength(3)
  expect(groupPlaceEntries([mapped, { ...unlocated, place: { ...unlocated.place, displayName: 'Стара Сіль, інша область' } }])).toHaveLength(2)
})

it('shows Stara Sil once for I107', () => {
  const family = familyDataSchema.parse(actualFamily)
  const places = groupPlaceEntries(personPlaces(family, 'I107'))
  expect(places.filter(entry => (entry.place.displayName ?? entry.place.originalName).startsWith('Стара Сіль'))).toHaveLength(1)
})

it('shows Omsk once for I108 while retaining the events', () => {
  const family = familyDataSchema.parse(actualFamily)
  const entries = personPlaces(family, 'I108').filter(entry => (entry.place.displayName ?? entry.place.originalName).startsWith('Омськ'))
  const grouped = groupPlaceEntries(entries)
  expect(entries.length).toBeGreaterThan(1)
  expect(grouped).toHaveLength(1)
  expect(grouped[0]!.place.coordinates).toEqual({ latitude: 54.99244, longitude: 73.36859 })
  expect(new Set(grouped[0]!.events.map(entry => entry.event.id))).toEqual(new Set(entries.flatMap(entry => entry.events.map(event => event.event.id))))
})

it('groups identical full names without coordinates while retaining all events', () => {
  const family = familyDataSchema.parse(fixture)
  const entry = personPlaces(family, 'I1')[0]!
  const first = { ...entry, place: { ...entry.place, displayName: 'Харківська губернія, Російська імперія', coordinates: undefined }, events: entry.events.slice(0, 1) }
  const second = { ...first, place: { ...first.place, id: 'another-place' }, events: entry.events.slice(1) }
  const grouped = groupPlaceEntries([first, second])
  expect(grouped).toHaveLength(1)
  expect(grouped[0]!.events).toHaveLength(entry.events.length)
  expect(groupPlaceEntries([first, { ...second, place: { ...second.place, displayName: 'Харківська губернія, інша країна' } }])).toHaveLength(2)
})

it('shows the governorate as an area for I78 without turning corrected places into governorates', () => {
  const family = familyDataSchema.parse(actualFamily)
  const places = personPlaces(family, 'I78')
  const governorate = places.find(entry => entry.place.displayName === 'Харківська губернія, Російська імперія')
  expect(governorate?.place.coordinates).toBeUndefined()
  expect(governorate && areaBoundary(governorate.place)).toBe('kharkiv-governorate')
  const corrected = family.places.find(place => place.originalName === 'Kharkiv Guberniya, Russian Empire' && place.displayName?.startsWith('Чапліївка'))
  expect(corrected).toBeDefined()
  expect(areaBoundary(corrected!)).toBeUndefined()
})

it('uses regional boundaries for records naming only Lviv or Ivano-Frankivsk oblast', () => {
  const family = familyDataSchema.parse(actualFamily)
  for (const [personId, name, boundary] of [
    ['I259', 'Львівська область', 'lviv'],
    ['I273', 'Івано-Франківська область', 'ivano-frankivsk'],
  ]) {
    const place = personPlaces(family, personId!).find(entry => entry.place.originalName === name)?.place
    expect(place).toBeDefined()
    expect(place!.coordinates).toBeUndefined()
    expect(areaBoundary(place!)).toBe(boundary)
    expect(areaBoundary({ ...place!, coordinates: { latitude: 1, longitude: 1 } })).toBeUndefined()
  }
})

it('keeps uncertainty, ranges and missing years instead of inventing an exact year', () => {
  const date = { kind: 'point' as const, raw: 'ABT 1918', calendar: 'gregorian', qualifier: 'about' as const, value: { precision: 'day' as const, year: 1918, month: 10, day: 7 } }
  expect(formatPlaceYear(date)).toBe('близько 1918')
  expect(formatPlaceYear({ kind: 'range', raw: 'BET 1918 AND 1920', calendar: 'gregorian', from: date.value, to: { precision: 'year', year: 1920 } })).toBe('між 1918 і 1920')
  expect(formatPlaceYear()).toBe('рік невідомий')
  const family = familyDataSchema.parse(fixture)
  expect(placeEventYear(family, 'missing-event')).toBe('рік невідомий')
})

it('includes the places of children’s births shown in every person’s biography', () => {
  const family = familyDataSchema.parse(actualFamily)
  const vasyl = personPlaces(family, 'I183')
  const ropa = vasyl.find(entry => entry.place.displayName?.startsWith('Стара Ропа'))
  expect(ropa?.place.coordinates).toEqual({ latitude: 49.49168, longitude: 22.98076 })
  expect(ropa?.events.some(entry => entry.label?.startsWith('Народження доньки:'))).toBe(true)
  for (const person of family.people) {
    const places = personPlaces(family, person.id)
    for (const entry of biographyTimeline(family, person.id)) {
      if (!entry.event) continue
      for (const claim of entry.claims.filter(claim => claim.field === 'place')) {
        expect(places.some(place => place.place.id === claim.value && place.events.some(event => event.event.id === entry.event!.id)), `${person.id}: ${entry.id}`).toBe(true)
      }
    }
  }
})
