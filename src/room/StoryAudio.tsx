import { useRef, useState } from 'react'
import type { Media } from '../data/schema'
import styles from './Room.module.css'

export function StoryAudio({ item }: { item: Media }) {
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
    <button type="button" onClick={toggle} aria-pressed={playing}><span aria-hidden="true">{playing ? '❚❚' : '▶'}</span> Аудіоверсія</button>
    <audio ref={audio} preload="none" src={`${import.meta.env.BASE_URL}${item.path}`} aria-label={item.title}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onError={() => setError(true)} />
    {error && <p role="alert">Не вдалося відтворити аудіо. Спробуйте ще раз.</p>}
  </div>
}
