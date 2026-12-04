import { expect, it } from 'vitest'
import fixture from '../../tests/fixtures/data-contract/full.json'
import familyData from '../../generated/family.json'
import { familyDataSchema } from '../data/schema'
import { collectFamilyPhotos, collectUnidentifiedPhotos, countFamilyPhotos } from './photo-collection'

it('includes an explicitly linked portrait photo, including a matching media copy', () => {
  const family = familyDataSchema.parse(fixture)
  const photo = family.media.find(item => item.id === 'media-photo')!
  const portrait = { ...photo, id: 'portrait', path: 'assets/photos/portrait.jpg', sha256: 'a'.repeat(64) }
  const copy = { ...portrait, id: 'portrait-copy', path: 'assets/photos/portrait-copy.jpg' }
  family.media.push(portrait, copy)
  family.people.forEach(person => { person.photoIds = []; delete person.portraitId })
  family.people[0]!.portraitId = portrait.id
  family.people[0]!.photoIds = [photo.id, copy.id]
  expect(countFamilyPhotos(family)).toBe(2)
  expect(collectFamilyPhotos(family).some(item => item.media.id === copy.id)).toBe(true)
})

it('keeps portrait-only avatars and their copies out of gallery categories', () => {
  const family = familyDataSchema.parse(fixture)
  const photo = family.media.find(item => item.id === 'media-photo')!
  const avatar = { ...photo, id: 'avatar', path: 'assets/photos/avatar.jpg', sha256: 'a'.repeat(64) }
  const copy = { ...avatar, id: 'avatar-copy', path: 'assets/photos/avatar-copy.jpg', identifiedPhotoBranch: 'kernytski' as const, photoCategories: ['zubenko-selected' as const] }
  const unidentified = { ...copy, id: 'avatar-unknown', identifiedPhotoBranch: undefined, unidentifiedPhotoBranch: 'zubenko' as const }
  family.media.push(avatar, copy, unidentified)
  family.people[0]!.portraitId = avatar.id
  for (const branch of [undefined, 'kernytski', 'zubenko', 'zubenko-selected'] as const) {
    expect(collectFamilyPhotos(family, branch).some(item => item.media.sha256 === avatar.sha256)).toBe(false)
  }
  expect(collectUnidentifiedPhotos(family, 'zubenko').some(item => item.media.sha256 === avatar.sha256)).toBe(false)
})

it('includes both explicitly linked portrait photos in the current family', () => {
  const family = familyDataSchema.parse(familyData)
  const photos = collectFamilyPhotos(family)
  for (const id of ['media-i43-mariia-photo', 'media-i105-kateryna-photo-1']) {
    expect(photos.some(photo => photo.media.id === id)).toBe(true)
  }
  expect(countFamilyPhotos(family)).toBe(416)
})
