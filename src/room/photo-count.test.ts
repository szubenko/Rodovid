import { expect, it } from 'vitest'
import fixture from '../../tests/fixtures/data-contract/full.json'
import familyData from '../../generated/family.json'
import { familyDataSchema } from '../data/schema'
import { collectFamilyPhotos, collectUnidentifiedPhotos, countFamilyPhotos } from './photo-collection'

it('excludes portraits from the total even when they are also linked as photos', () => {
  const family = familyDataSchema.parse(fixture)
  const photo = family.media.find(item => item.id === 'media-photo')!
  const portrait = { ...photo, id: 'portrait', path: 'assets/photos/portrait.jpg', sha256: 'a'.repeat(64) }
  const duplicate = { ...portrait, id: 'portrait-copy', path: 'assets/photos/portrait-copy.jpg' }
  const unknown = { ...photo, id: 'unknown', path: 'assets/photos/unknown.jpg', sha256: 'b'.repeat(64), unidentifiedPhotoBranch: 'zubenko' as const }
  family.media.push(portrait, duplicate, unknown)
  family.people.forEach(person => { person.photoIds = []; delete person.portraitId })
  family.people[0]!.portraitId = portrait.id
  family.people[0]!.photoIds = [photo.id, duplicate.id]
  expect(countFamilyPhotos(family)).toBe(2)
})

it('omits portraits and their copies from every gallery category', () => {
  const family = familyDataSchema.parse(fixture)
  const photo = family.media.find(item => item.id === 'media-photo')!
  const portrait = { ...photo, id: 'portrait', path: 'assets/photos/portrait.jpg', sha256: 'a'.repeat(64) }
  const copy = { ...portrait, id: 'portrait-copy', path: 'assets/photos/portrait-copy.jpg', identifiedPhotoBranch: 'kernytski' as const, photoCategories: ['zubenko-selected' as const] }
  const unidentified = { ...copy, id: 'portrait-unknown', identifiedPhotoBranch: undefined, unidentifiedPhotoBranch: 'zubenko' as const }
  family.media.push(portrait, copy, unidentified)
  family.people[0]!.portraitId = portrait.id
  family.people[0]!.photoIds.push(copy.id)
  for (const branch of [undefined, 'kernytski', 'zubenko', 'zubenko-selected'] as const) {
    expect(collectFamilyPhotos(family, branch).some(item => item.media.sha256 === portrait.sha256)).toBe(false)
  }
  expect(collectUnidentifiedPhotos(family, 'zubenko').some(item => item.media.sha256 === portrait.sha256)).toBe(false)
})

it('excludes the two portraits present among the current family photos', () => {
  expect(countFamilyPhotos(familyDataSchema.parse(familyData))).toBe(414)
})
