import type { FamilyData, Media } from '../data/schema'
import { sortPhotosChronologically } from './photo-chronology'
import { photoDescriptionParts, photoDisplayDescription, photoYear } from './photo-description'
import { memoryBranchPeople, type MemoryBranch } from './memory-branches'

export type PhotoBranch = MemoryBranch | 'zubenko-selected' | 'four-sisters' | 'contemporary'

export type CollectedPhoto = { media: Media; descriptions: string[]; personIds: string[] }

export function portraitFilter(family: FamilyData): (media: Media) => boolean {
  const mediaById = new Map(family.media.map(media => [media.id, media]))
  const portraits = family.people.flatMap(person => {
    const portrait = person.portraitId ? mediaById.get(person.portraitId) : undefined
    return portrait ? [portrait] : []
  })
  // A portrait also explicitly linked as a photo is a gallery photo, even if
  // a different media ID refers to the same file. Portrait-only assets are avatars.
  const photos = family.people.flatMap(person => person.photoIds.flatMap(id => {
    const photo = mediaById.get(id)
    return photo ? [photo] : []
  }))
  const photoPaths = new Set(photos.map(photo => photo.path))
  const photoHashes = new Set(photos.flatMap(photo => photo.sha256 ? [photo.sha256] : []))
  const avatars = portraits.filter(portrait => !photoPaths.has(portrait.path) && (!portrait.sha256 || !photoHashes.has(portrait.sha256)))
  const paths = new Set(avatars.map(avatar => avatar.path))
  const hashes = new Set(avatars.flatMap(avatar => avatar.sha256 ? [avatar.sha256] : []))
  return media => !paths.has(media.path) && (!media.sha256 || !hashes.has(media.sha256))
}

export function countFamilyPhotos(family: FamilyData): number {
  const identified = collectFamilyPhotos(family)
  const kernytski = collectUnidentifiedPhotos(family, 'kernytski', identified)
  const zubenko = collectUnidentifiedPhotos(family, 'zubenko', [...identified, ...kernytski])
  return identified.length + kernytski.length + zubenko.length
}

function removeRepeatedTitle(body: string, title: string): string {
  const [firstLine = '', ...rest] = body.split('\n')
  const comparable = (text: string) => text.trim().replace(/[.!?…]+$/u, '').trim()
  return comparable(firstLine) === comparable(title) ? rest.join('\n').trim() : body.trim()
}

export function photoCollectionCaption(photo: CollectedPhoto) {
  const originalTitle = photo.media.title
  const place = photo.media.photoPlace
  const year = photoYear(photo.media.photoDate ?? '') ?? photoYear([originalTitle, ...photo.descriptions].join('\n'))
  if (year === null) return {
    title: originalTitle,
    dates: place ? [place] : [],
    descriptions: [...new Set(photo.descriptions.map(description => removeRepeatedTitle(description, originalTitle)).filter(Boolean))],
  }

  const parts = photo.descriptions.map(description => photoDescriptionParts(description, place))
  const dateInBody = parts.some(({ body }) => photoYear(body) === year)
  const detailedDates = photo.media.photoDate ? [photo.media.photoPlace ? `${photo.media.photoDate} ${photo.media.photoPlace}` : photo.media.photoDate] : [...new Set(parts.flatMap(({ date }) => date && date !== String(year) ? [date] : []))]
  const fallbackDate = [place, dateInBody ? null : year].filter(Boolean).join(' ')
  const dates = detailedDates.length ? detailedDates : [fallbackDate].filter(Boolean)
  const normalizeDate = (text: string) => text.replace(/[,\s]+/g, ' ').trim().replace(/^(\d{4}) (.+)$/u, '$2 $1')
  const titlePlaceAndDate = originalTitle.match(/\s+[—–]\s+(.+)$/u)
  const title = titlePlaceAndDate && dates.some(date => normalizeDate(date) === normalizeDate(titlePlaceAndDate[1]!))
    ? originalTitle.slice(0, titlePlaceAndDate.index)
    : originalTitle.replace(/[,\s]+\d{4}(?:\s+(?:рік|року)|\s*р\.)?\.?$/u, '') || originalTitle
  const descriptions = parts.map(({ body }) => removeRepeatedTitle(body, title)).filter(Boolean)
  return { title, dates, descriptions: [...new Set(descriptions)] }
}

export function collectFamilyPhotos(family: FamilyData, branch?: PhotoBranch): CollectedPhoto[] {
  const isGalleryPhoto = portraitFilter(family)
  if (branch === 'zubenko-selected' || branch === 'four-sisters' || branch === 'contemporary') {
    const all = collectFamilyPhotos(family)
    const byId = new Map(all.map(photo => [photo.media.id, photo]))
    const categorized = family.media.filter(media => media.photoCategories?.includes(branch) && !media.unidentifiedPhotoBranch && media.mimeType.startsWith('image/') && isGalleryPhoto(media))
    const ordered = branch === 'four-sisters' ? sortPhotosChronologically(categorized) : categorized
    return ordered.map(media => byId.get(media.id) ?? { media, descriptions: media.description ? [photoDisplayDescription(media.description)] : [], personIds: [] })
  }
  const mediaById = new Map(family.media.map(item => [item.id, item]))
  const photos = new Map<string, CollectedPhoto>()
  const branchPeople = branch ? memoryBranchPeople(family, branch) : undefined
  for (const person of family.people) for (const id of person.photoIds) {
    if (branchPeople && !branchPeople.has(person.id)) continue
    const media = mediaById.get(id)
    if (!media?.mimeType.startsWith('image/') || !isGalleryPhoto(media) || media.unidentifiedPhotoBranch || (branch && media.identifiedPhotoBranch && media.identifiedPhotoBranch !== branch)) continue
    const key = media.sha256 ?? media.path
    const photo = photos.get(key) ?? { media, descriptions: [], personIds: [] }
    const description = photoDisplayDescription(media.description ?? '')
    if (description && !photo.descriptions.includes(description)) photo.descriptions.push(description)
    if (!photo.personIds.includes(person.id)) photo.personIds.push(person.id)
    photos.set(key, photo)
  }
  for (const media of family.media) {
    if (!media.identifiedPhotoBranch || (branch && media.identifiedPhotoBranch !== branch) || !media.mimeType.startsWith('image/') || !isGalleryPhoto(media)) continue
    const key = media.sha256 ?? media.path
    if (!photos.has(key)) photos.set(key, { media, descriptions: media.description ? [photoDisplayDescription(media.description)] : [], personIds: [] })
  }
  const byMedia = new Map([...photos.values()].map(photo => [photo.media, photo]))
  return sortPhotosChronologically([...byMedia.keys()]).map(media => byMedia.get(media)!)
}

/** Explicitly marked photos do not require a person and never include incidental portraits or scans. */
export function collectUnidentifiedPhotos(family: FamilyData, branch: PhotoBranch, existing: CollectedPhoto[] = []): CollectedPhoto[] {
  const isGalleryPhoto = portraitFilter(family)
  const seen = new Set(existing.map(photo => photo.media.sha256 ?? photo.media.path))
  const photos: Media[] = []
  for (const media of family.media) {
    const key = media.sha256 ?? media.path
    if (media.unidentifiedPhotoBranch !== branch || !media.mimeType.startsWith('image/') || !isGalleryPhoto(media) || seen.has(key)) continue
    seen.add(key)
    photos.push(media)
  }
  return sortPhotosChronologically(photos).map(media => ({ media, descriptions: media.description ? [photoDisplayDescription(media.description)] : [], personIds: [] }))
}
