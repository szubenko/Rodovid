import { lazy, Suspense, useRef, useState } from 'react'
import type { Media } from '../data/schema'
import type { Memory } from '../data/schema'
import { useFamily } from '../navigation/context'
import styles from './Room.module.css'

const MemoryText = lazy(() => import('./MemoryText'))

function StoryAudio({ item }: { item: Media }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState(false)
  async function toggle() {
    if (!audio.current) return
    setError(false)
    if (!audio.current.paused) audio.current.pause()
    else try { await audio.current.play() } catch { setError(true) }
  }
  return <div className={styles.memoryAudio}>
    <button type="button" onClick={toggle} aria-pressed={playing}>{playing ? '❚❚ Пауза' : '▶ Аудіоверсія'}</button>
    <audio ref={audio} preload="none" src={`${import.meta.env.BASE_URL}${item.path}`} aria-label={item.title}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setError(true)} />
    {error && <p role="alert">Не вдалося відтворити аудіо. Спробуйте ще раз.</p>}
  </div>
}

export function FamilyStory({ story }: { story: Memory }) {
  const family = useFamily()
  const media = family.media.filter(item => story.mediaIds.includes(item.id))
  const audio = media.filter(item => item.mimeType.startsWith('audio/'))
  return <section className={`${styles.paper} ${styles.memorySection}`} aria-label={story.title}>
    <header className={styles.familyStoryHeading}>
      <h2>{story.title}</h2>
      {audio.map(item => <StoryAudio item={item} key={item.id} />)}
    </header>
    <article className={`${styles.memory} ${styles.memoryStory} ${styles.familyStory}`}>
      <Suspense fallback={<p>Відкриваємо історію…</p>}><MemoryText markdown={story.markdown} media={media} /></Suspense>
    </article>
  </section>
}
