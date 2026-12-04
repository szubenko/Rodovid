import { useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import type { Media } from '../data/schema'
import { useFamily } from '../navigation/context'
import { PhotoLightbox } from './PhotoLightbox'
import { PhotoViewer } from './PhotoViewer'
import { AlbumIcon, PhotoDescription } from './PhotoDecoration'
import { sortPhotosChronologically } from './photo-chronology'
import { collectFamilyPhotos, photoCollectionCaption, portraitFilter } from './photo-collection'
import { photoPersonMentionMatcher } from './photo-person-mentions'
import styles from './Room.module.css'

function Thumbnail({ item }: { item: Media }) {
  const [failed, setFailed] = useState(false)
  return !failed ? <img src={`/${item.thumbnail?.path ?? item.path}`} alt="" loading="lazy" onError={() => setFailed(true)} /> : <span className={styles.empty}>Зображення недоступне</span>
}

export function ImageGallery({ items, primaryId, layout = 'grid' }: { items: Media[]; primaryId?: string; layout?: 'grid' | 'details' }) {
  const family = useFamily()
  const collected = useMemo(() => collectFamilyPhotos(family), [family])
  const matchNames = useMemo(() => photoPersonMentionMatcher(family), [family])
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [opened, setOpened] = useState<number | null>(null)
  const [selectedId, setSelectedId] = useState(items[0]?.id)
  const photos = items.map(item => collected.find(photo => (photo.media.sha256 ?? photo.media.path) === (item.sha256 ?? item.path)) ?? { media: item, descriptions: item.description ? [item.description] : [], personIds: [] })
  const lightboxIndex = layout === 'details' ? photos.findIndex(photo => photo.media.id === params.get('photo')) : -1
  const updatePhoto = (id?: string) => {
    const next = new URLSearchParams(params)
    if (id) next.set('photo', id)
    else next.delete('photo')
    setParams(next, { state: location.state, preventScrollReset: true })
  }
  const viewable = useMemo(() => items.filter(item => item.dimensions), [items])
  const showCaptions = layout === 'grid'
  const selectedIndex = Math.max(0, items.findIndex(item => item.id === selectedId))
  const visibleItems = layout === 'details' ? items.slice(selectedIndex, selectedIndex + 1) : items
  const selectPhoto = (offset: number) => setSelectedId(items[(selectedIndex + offset + items.length) % items.length]!.id)
  const canNavigate = layout === 'details' && items.length > 1
  return <>
    <div className={`${styles.photos}${layout === 'details' ? ` ${styles.photoDetails}` : ''}`}>{visibleItems.map(item => <figure key={layout === 'details' ? 'current-photo' : item.id} data-media-id={item.id}>
      {layout === 'details'
        ? <div className={styles.photoColumn}>
          <div className={styles.photoStage} role={canNavigate ? 'group' : undefined} aria-label={canNavigate ? 'Перемикання фотографій' : undefined} tabIndex={canNavigate ? 0 : undefined} onKeyDown={event => {
            if (!canNavigate || event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
            event.preventDefault()
            selectPhoto(event.key === 'ArrowLeft' ? -1 : 1)
          }}>
            <div className={styles.photoFrame}>
              <button className={styles.photoAdvance} type="button" aria-label={`Збільшити фото: ${item.title}`} onClick={() => updatePhoto(photos[selectedIndex]?.media.id)}><Thumbnail key={item.id} item={item} /></button>
            </div>
            {canNavigate && <>
              <button className={`${styles.photoArrow} ${styles.photoPrevious}`} type="button" aria-label="Попередня фотографія" onClick={() => selectPhoto(-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg></button>
              <button className={`${styles.photoArrow} ${styles.photoNext}`} type="button" aria-label="Наступна фотографія" onClick={() => selectPhoto(1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg></button>
            </>}
          </div>
          {canNavigate && <div className={styles.photoCounter} role="status" aria-live="polite" aria-atomic="true" aria-label={`Фото ${selectedIndex + 1} з ${items.length}`}>{selectedIndex + 1} / {items.length}</div>}
        </div>
        : item.dimensions ? <button aria-label={`Відкрити: ${item.title}`} onClick={() => setOpened(viewable.findIndex(m => m.id === item.id))}><Thumbnail item={item} /></button> : <Thumbnail item={item} />}
      {layout === 'details' && <PhotoDescription caption={photoCollectionCaption(collected.find(photo => (photo.media.sha256 ?? photo.media.path) === (item.sha256 ?? item.path)) ?? { media: item, descriptions: item.description ? [item.description] : [], personIds: [] })} matchNames={matchNames} personIds={collected.find(photo => (photo.media.sha256 ?? photo.media.path) === (item.sha256 ?? item.path))?.personIds ?? []} />}
      {showCaptions && <>
        <figcaption>{item.id === primaryId && <strong>Основне фото · </strong>}{item.title}{item.description && <p>{item.description}</p>}</figcaption>
        <a href={`/${item.path}`} target="_blank" rel="noopener noreferrer">Відкрити файл: {item.title}</a>
      </>}
    </figure>)}</div>
    {lightboxIndex >= 0 && <PhotoLightbox showFilters={false} photos={photos} index={lightboxIndex} onSelectionChange={photo => updatePhoto(photo?.media.id)} onClose={() => updatePhoto()} />}
    {opened !== null && <PhotoViewer items={viewable} index={opened} showCaptions={showCaptions} onClose={() => setOpened(null)} />}
  </>
}

export function PhotoGallery({ personId }: { personId: string }) {
  const family = useFamily()
  const person = family.people.find(p => p.id === personId)!
  const ids = [...new Set(person.photoIds)]
  const isGalleryPhoto = portraitFilter(family)
  const items = sortPhotosChronologically(ids.flatMap(id => { const media = family.media.find(m => m.id === id && m.mimeType.startsWith('image/') && !m.unidentifiedPhotoBranch && isGalleryPhoto(m)); return media ? [media] : [] }))
  if (!items.length) return null
  return <section className={`${styles.paper} ${styles.photoAlbum}`} id="photos" aria-label="Фотографії">
    <div className={styles.photoAlbumHeading}>
      <h2><AlbumIcon kind="camera" />Фотографії</h2>
    </div>
    <ImageGallery key={personId} items={items} primaryId={person.portraitId} layout="details" />
  </section>
}
