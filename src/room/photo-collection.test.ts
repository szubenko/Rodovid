import { expect, it } from 'vitest'
import fixture from '../../tests/fixtures/data-contract/full.json'
import { familyDataSchema } from '../data/schema'
import { collectFamilyPhotos, collectUnidentifiedPhotos, photoCollectionCaption } from './photo-collection'
import { photoPersonMentionMatcher } from './photo-person-mentions'
import familyData from '../../generated/family.json'

it('collects gallery photos across people, combines shared images and retains distinct descriptions', () => {
  const family = familyDataSchema.parse(fixture)
  const photo = family.media.find(item => item.id === 'media-photo')!
  photo.title = 'Фото 1958'
  photo.description = 'Оригінальний опис 1958'
  photo.sha256 = 'a'.repeat(64)
  const sameImage = { ...photo, id: 'shared-copy', path: 'assets/photos/shared.jpg', description: 'Інший збережений опис 1958' }
  const older = { ...photo, id: 'older', path: 'assets/photos/older.jpg', sha256: 'b'.repeat(64), title: 'Фото 1956', description: 'Копейськ 1956' }
  const avatar = { ...photo, id: 'avatar', path: 'assets/photos/avatar.jpg', sha256: 'c'.repeat(64) }
  family.media.push(sameImage, older, avatar)
  family.people[0]!.photoIds = [photo.id]
  family.people[0]!.portraitId = avatar.id
  family.people[1]!.photoIds = [sameImage.id, older.id]
  const before = structuredClone(family)
  const result = collectFamilyPhotos(family)
  expect(result.map(item => item.media.id)).toEqual([older.id, photo.id])
  expect(result[1]!.descriptions).toEqual([photo.description, sameImage.description])
  expect(result[1]!.personIds).toEqual(family.people.map(person => person.id))
  expect(family).toEqual(before)
})

it('handles empty collections', () => {
  const family = familyDataSchema.parse(fixture)
  family.people.forEach(person => { person.photoIds = [] })
  expect(collectFamilyPhotos(family)).toEqual([])
})

it('uses the people linked to a photo to distinguish identical names', () => {
  const family = familyDataSchema.parse(familyData)
  const name = family.claims.find(claim => claim.field === 'name' && claim.target.id === 'I2' && claim.isPrimary)!
  const otherName = family.claims.find(claim => claim.field === 'name' && claim.target.id === 'I45' && claim.isPrimary)!
  if (name.field !== 'name' || otherName.field !== 'name') throw new Error('Expected names')
  otherName.value = structuredClone(name.value)
  const photo = collectFamilyPhotos(family).find(item => item.media.id === 'media-unidentified-stara-ropa-teshcha-71420e1227dc')!
  const match = photoPersonMentionMatcher(family)
  expect(match('Петро Зубенко', photo.personIds)).toEqual([{ text: 'Петро Зубенко', personId: 'I2' }])
  expect(match('Петро Зубенко')).toEqual([{ text: 'Петро Зубенко' }])
  const caption = photoCollectionCaption(photo)
  expect(caption.dates).toEqual(['Богачево, приблизно 1987 рік'])
  expect(caption.descriptions[0]).not.toContain('1987')
})

it('links each identified person in the Vanivski and Patsykevychi photo caption', () => {
  const family = familyDataSchema.parse(familyData)
  const description = family.media.find(media => media.id === 'media-vanivski-patsykevychi-group-photo')!.description!
  const links = photoPersonMentionMatcher(family)(description).filter(part => part.personId)
  expect(links).toEqual([
    { text: 'Ванівський Михайло', personId: 'I206' },
    { text: 'Ванівкська (Піцикевич) Марія Михайлівна', personId: 'I205' },
    { text: 'Піцикевич Михайло Піцикевич', personId: 'I178' },
    { text: '(Чабан) Ганна Іллівна', personId: 'I106' },
  ])
  const match = photoPersonMentionMatcher(family)
  expect(match('Ванівкська (Пацикевич) Марія Михайлівна')).toEqual([{ text: 'Ванівкська (Пацикевич) Марія Михайлівна', personId: 'I205' }])
  expect(match('Пацикевич Михайло Пацикевич')).toEqual([{ text: 'Пацикевич Михайло Пацикевич', personId: 'I178' }])
})

it('omits repeated titles while preserving additional description, with or without a year', () => {
  const media = familyDataSchema.parse(fixture).media.find(item => item.id === 'media-photo')!
  const photo = { media: { ...media, title: 'Ганна та Михайло' }, descriptions: ['Ганна та Михайло.'], personIds: [] }
  expect(photoCollectionCaption(photo).descriptions).toEqual([])
  photo.descriptions = ['Ганна та Михайло.\nДодаткові відомості.']
  expect(photoCollectionCaption(photo).descriptions).toEqual(['Додаткові відомості.'])
  photo.media.title = 'Ганна та Михайло 1957'
  photo.descriptions = ['Ганна та Михайло.\n1957']
  expect(photoCollectionCaption(photo).descriptions).toEqual([])
})

it('links the confirmed name in both Kernytska photo captions to her profile', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  for (const id of ['media-kernytskyi-endzevych-stara-ropa-1957', 'media-kernytskyi-visit-after-katorha-stara-ropa-1957']) {
    const description = family.media.find(media => media.id === id)?.description
    expect(description).toBeDefined()
    expect(match(description!).some(part => part.text === 'Керницька Марія Миколайолаївна' && part.personId === 'I48')).toBe(true)
  }
})

it('links the confirmed married name in photo captions to Stefania Chaban', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  const captions = family.media.flatMap(media => [media.title, media.description ?? ''])
    .filter(text => text.includes('Гаваль Стефанія Ільківна'))
  expect(captions.length).toBeGreaterThan(0)
  for (const caption of captions) expect(match(caption)).toContainEqual({ text: 'Гаваль Стефанія Ільківна', personId: 'I55' })
})

it('links confirmed caption variants to the right people without partial names', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  const expected = [
    ['Чабан Іван Ількович', 'I34'], ['Чабан Михайло Ількович', 'I54'],
    ['Чабан Марія Іванівна', 'I43'], ['Марія Іванівна Чабан', 'I43'],
    ['Чабан Наталія Іванівна', 'I29'], ['Марія Антонівна', 'I32'],
    ['Катерина Федірівна', 'I31'], ['Микола Йосопович', 'I30'],
    ['Стефанія-Марія Ендзевич', 'I191'],
    ['Марія (Стефанія друге імя) Василівна Пихунь (Ендзевич)', 'I191'],
    ['Марії Степанівни Чабан', 'I58'],
  ] as const
  for (const [text, personId] of expected) expect(match(text)).toEqual([{ text, personId }])
})

it('links corrected names in photo captions to their profiles', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  const expected = [
    ['Марія Михайлова Піцикевич', 'I205'],
    ['Антоніною Землянською', 'I265'],
    ['Марія Землянська', 'I287'],
    ['Ольга Землянська', 'I285'],
    ['Марія (Стефанія друге імя) Василівна Пихунь (Ендзевич)', 'I191'],
  ] as const
  for (const [name, id] of expected) {
    expect(family.media.some(media => media.description?.includes(name))).toBe(true)
    expect(match(name, [id])).toContainEqual({ text: name, personId: id })
  }
  expect(match('Тетяна', ['I237'])).toEqual([{ text: 'Тетяна', personId: 'I237' }])
})

it('links the updated names of Petro and Mykolai in their photo captions', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  const expected = [['Петро Зубенко', 'I2'], ['Миколай Зубенко', 'I27']] as const
  for (const [name, id] of expected) {
    const captions = collectFamilyPhotos(family).filter(photo => photo.personIds.includes(id))
      .flatMap(photo => [photo.media.title, ...photo.descriptions].filter(text => text.includes(name)).map(text => ({ text, personIds: photo.personIds })))
    expect(captions.length).toBeGreaterThan(0)
    for (const caption of captions) expect(match(caption.text, caption.personIds)).toContainEqual({ text: name, personId: id })
  }
})

it('links the corrected and former caption names of Mykolai Zaprysa', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  for (const name of ['Миколай Заприса', 'Николай Заприса']) {
    expect(match(name, ['I80'])).toContainEqual({ text: name, personId: 'I80' })
  }
})

it('links the corrected and former Pirozhyk names to the same people', () => {
  const family = familyDataSchema.parse(familyData)
  const match = photoPersonMentionMatcher(family)
  for (const [given, id] of [['Богдан', 'I273'], ['Ярослава', 'I274'], ['Степан', 'I278']] as const) {
    for (const surname of ['Пірожик', 'Пиріжок']) {
      const name = `${given} ${surname}`
      expect(match(name, [id])).toContainEqual({ text: name, personId: id })
    }
  }
})

it('only includes explicitly marked unlinked photos for the selected family, without duplicates', () => {
  const family = familyDataSchema.parse(fixture)
  const original = family.media.find(item => item.id === 'media-photo')!
  family.people.forEach(person => { delete person.portraitId })
  family.people[0]!.photoIds = [original.id]
  const unknown = { ...original, id: 'unknown', path: 'assets/photos/unknown.jpg', unidentifiedPhotoBranch: 'zubenko' as const }
  const duplicate = { ...unknown, id: 'unknown-copy' }
  const unmarked = { ...unknown, id: 'portrait-only', path: 'assets/photos/portrait.jpg', unidentifiedPhotoBranch: undefined }
  family.media.push(unknown, duplicate, unmarked)
  expect(collectFamilyPhotos(family).map(item => item.media.id)).toEqual([original.id])
  expect(collectUnidentifiedPhotos(family, 'kernytski')).toEqual([])
  expect(collectUnidentifiedPhotos(family, 'zubenko').map(item => item.media.id)).toEqual(['unknown'])
  expect(collectUnidentifiedPhotos(family, 'zubenko', [{ media: unknown, descriptions: [], personIds: [] }])).toEqual([])
  expect(familyDataSchema.safeParse({ ...family, media: [...family.media, { ...unknown, id: 'bad', mimeType: 'application/pdf' }] }).success).toBe(false)
})


it('honors an explicit gallery branch for a photo linked across families', () => {
  const family = familyDataSchema.parse(familyData)
  const id = 'media-unidentified-stara-ropa-teshcha-71420e1227dc'
  const media = family.media.find(item => item.id === id)!
  media.identifiedPhotoBranch = 'kernytski'
  expect(collectFamilyPhotos(family, 'kernytski').some(photo => photo.media.id === id)).toBe(true)
  expect(collectFamilyPhotos(family, 'zubenko').some(photo => photo.media.id === id)).toBe(false)
  expect(family.people.find(person => person.id === 'I2')!.photoIds).toContain(id)
})

it('keeps the selected photos of Petro and Iryna out of Stara Sil', () => {
  const family = familyDataSchema.parse(familyData)
  const photos = family.media.filter(media => media.photoCategories?.includes('zubenko-selected')
    && media.description?.includes('Петро Зубенко') && media.description.includes('Ірина Іванівна Керницька'))
  expect(photos.length).toBeGreaterThan(0)
  const staraSil = new Set(collectFamilyPhotos(family, 'kernytski').map(photo => photo.media.id))
  const selected = new Set(collectFamilyPhotos(family, 'zubenko-selected').map(photo => photo.media.id))
  for (const photo of photos) {
    expect(staraSil.has(photo.id)).toBe(false)
    expect(selected.has(photo.id)).toBe(true)
  }
})


it('shows only explicitly selected photos in the Зубенко category', () => {
  const family = familyDataSchema.parse(familyData)
  family.media.forEach(media => { delete media.photoCategories })
  expect(collectFamilyPhotos(family, 'zubenko-selected')).toEqual([])
  const photo = family.media.find(item => item.id === 'media-unidentified-stara-ropa-teshcha-71420e1227dc')!
  photo.photoCategories = ['zubenko-selected']
  expect(collectFamilyPhotos(family, 'zubenko-selected').map(item => item.media.id)).toEqual([photo.id])
  expect(collectFamilyPhotos(family, 'kernytski').some(item => item.media.id === photo.id)).toBe(true)
})


it('separates unidentified photos within the selected Зубенко category', () => {
  const family = familyDataSchema.parse(familyData)
  const media = { ...family.media.find(item => item.id.startsWith('zubenko-selected-'))!, id: 'test-unidentified-selected', path: 'assets/photos/test-unidentified-selected.jpg', sha256: undefined, unidentifiedPhotoBranch: 'zubenko-selected' as const }
  family.media.push(media)
  expect(collectFamilyPhotos(family, 'zubenko-selected').some(item => item.media.id === media.id)).toBe(false)
  expect(collectUnidentifiedPhotos(family, 'zubenko-selected').some(item => item.media.id === media.id)).toBe(true)
})


it('keeps explicitly exclusive Зубенко photos out of Чапліївка while retaining person links', () => {
  const family = familyDataSchema.parse(familyData)
  const ids = ['chapliivka-added-29a68567896b230eaca4', 'zubenko-selected-920f3615699f849f70e4', 'zubenko-selected-e8c60471d88948805adc']
  const selected = collectFamilyPhotos(family, 'zubenko-selected')
  const chapliivka = collectFamilyPhotos(family, 'zubenko')
  for (const id of ids) {
    expect(selected.some(photo => photo.media.id === id)).toBe(true)
    expect(chapliivka.some(photo => photo.media.id === id)).toBe(false)
  }
  expect(family.people.find(person => person.id === 'I2')!.photoIds).toContain(ids[0])
})
