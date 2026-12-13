import { lazy, Suspense, type ReactNode } from 'react'
import { useFamily } from '../navigation/context'
import { personFullName, personName } from '../data/person-name'
import { withoutRepeatedMemoryName } from './memory-heading'
import styles from './Room.module.css'
import { StoryAudio } from './StoryAudio'
const MemoryText = lazy(() => import('./MemoryText'))

export function Memories({ personId, headingExtra }: { personId: string; headingExtra?: ReactNode }) {
  const family = useFamily()
  const memories = family.memories.filter(memory => memory.personIds.includes(personId))
  if (memories.length === 0) return null
  const displayedPortraitPaths = new Set<string>()
  const audio = memories.flatMap(memory => memory.mediaIds.flatMap(id => {
    const item = family.media.find(media => media.id === id && media.mimeType.startsWith('audio/'))
    return item ? [item] : []
  }))
  return <section className={`${styles.paper} ${styles.memorySection}`} id="memories" aria-label="Спогади">
    {audio.length ? <header className={styles.familyStoryHeading}>
      <h2 className={headingExtra ? styles.memoryHeadingWithPerson : undefined}>{headingExtra ?? 'Спогади'}</h2>
      {audio.map(item => <StoryAudio item={item} key={item.id} />)}
    </header> : <h2 className={headingExtra ? styles.memoryHeadingWithPerson : undefined}>{headingExtra ?? 'Спогади'}</h2>}
    {memories.map(memory => {
        const portraitPersonIds = memory.id === 'biography-i103-chaban-yaroslav-ivanovych' ? [] : memory.personIds
        const imageIds = [...portraitPersonIds.flatMap(id => {
          const portraitId = family.people.find(person => person.id === id)?.portraitId
          return portraitId ? [{ id: portraitId, portrait: true }] : []
        }), ...memory.mediaIds.map(id => ({ id, portrait: false }))]
        const paths = new Set<string>()
        const images = imageIds.flatMap(({ id, portrait }) => {
          const image = family.media.find(media => media.id === id && media.mimeType.startsWith('image/'))
          if (!image || paths.has(image.path) || (portrait && displayedPortraitPaths.has(image.path))) return []
          paths.add(image.path)
          if (portrait) displayedPortraitPaths.add(image.path)
          return [{ image, portrait }]
        })
        return <article key={memory.id} className={`${styles.memory} ${styles.memoryStory} ${memory.id === 'memory-rodyna-khrystyny-sidir-vasylia-pykhun' ? styles.familyPortraits : ''}`} aria-label={memory.title}>
        {!/^біографія(?:\s|:|$)/iu.test(memory.title.trim()) && <h3>{memory.title}</h3>}{memory.author && <p>Автор: {memory.author}</p>}
        {images.map(({ image, portrait }) => <a key={image.id} className={`${styles.memoryPortrait} ${portrait ? styles.personPortrait : ''}`} href={`${import.meta.env.BASE_URL}${image.path}`} target="_blank" rel="noopener noreferrer">
            <img src={`${import.meta.env.BASE_URL}${image.path}`} alt={image.title} width={image.dimensions?.width} height={image.dimensions?.height} />
          </a>)}
        <Suspense fallback={<p>Відкриваємо спогад…</p>}><MemoryText markdown={withoutRepeatedMemoryName(memory.markdown, [personFullName(family, personId), personName(family, personId), ...(memory.personIds.length === 1 && /^біографія:\s*/iu.test(memory.title) ? [memory.title.replace(/^біографія:\s*/iu, '')] : [])], memory.personIds.length === 1)} /></Suspense>
      </article>})}
  </section>
}
