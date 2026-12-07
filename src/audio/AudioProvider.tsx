import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useFamily } from '../navigation/context'
import { readAudioPreferences, saveAudioPreferences } from './preferences'
import { AudioContext } from './context'
import catalog from './catalog.json'
import styles from './Audio.module.css'

const stateKey = 'rodovid.library.v1'
function saved() {
  try {
    const data = JSON.parse(localStorage.getItem(stateKey) || '{}')
    return { id: typeof data.id === 'string' ? data.id : 'family-theme', position: typeof data.position === 'number' && Number.isFinite(data.position) ? Math.max(0, data.position) : 0, repeat: ['off', 'track', 'list'].includes(data.repeat) ? data.repeat as 'off' | 'track' | 'list' : 'track' as const, shuffle: data.shuffle === true }
  } catch { return { id: 'family-theme', position: 0, repeat: 'track' as const, shuffle: false } }
}
function time(value: number) {
  if (!Number.isFinite(value)) return '–:––'
  const seconds = Math.floor(value)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
function randomOffset(length: number) {
  return 1 + Math.floor(Math.random() * (length - 1))
}

export function AudioProvider({ children, showControls = true }: { children?: ReactNode; showControls?: boolean }) {
  const family = useFamily()
  const tracks = [...catalog].sort((a, b) => a.sortOrder - b.sortOrder)
  const audio = useRef<HTMLAudioElement>(null)
  const panel = useRef<HTMLElement>(null)
  const pendingRestore = useRef<{ path: string; position: number } | null>(null)
  const [initial] = useState(saved)
  const touchY = useRef(0)
  const [preferences, setPreferences] = useState(readAudioPreferences)
  const [open, setOpen] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [status, setStatus] = useState<'off' | 'starting' | 'playing' | 'error'>('off')
  const [selectedId, setSelectedId] = useState(() => tracks.some(track => track.id === initial.id) ? initial.id : tracks[0]?.id)
  const selected = tracks.find(track => track.id === selectedId)
  const [position, setPosition] = useState(initial.position)
  const [duration, setDuration] = useState(0)
  const [repeat, setRepeat] = useState(initial.repeat)
  const [shuffle, setShuffle] = useState(initial.shuffle)
  const [error, setError] = useState('')
  useEffect(() => {
    try { localStorage.setItem(stateKey, JSON.stringify({ id: selectedId, position, repeat, shuffle })) } catch { /* Storage is optional. */ }
  }, [selectedId, position, repeat, shuffle])
  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    const closeOutside = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || panel.current?.contains(target) || target.closest('[aria-controls="audio-library"]')) return
      setOpen(false)
    }
    window.addEventListener('keydown', close)
    document.addEventListener('click', closeOutside)
    return () => {
      window.removeEventListener('keydown', close)
      document.removeEventListener('click', closeOutside)
    }
  }, [open])
  const updateVolume = (volume: number) => {
    const next = { ...preferences, musicVolume: volume }
    setPreferences(next)
    saveAudioPreferences(next)
    if (audio.current) audio.current.volume = volume
  }
  const playTrack = async (id: string, restore = false) => {
    const player = audio.current
    const track = tracks.find(item => item.id === id)
    if (!player || !track) return
    setError('')
    setStatus('starting')
    try {
      const file = family.media.find(media => media.id === track.mediaId && media.mimeType.startsWith('audio/'))
      const path = file ? `/${file.path}` : `/api/audio/${encodeURIComponent(id)}`
      if (player.getAttribute('src') !== path) {
        player.pause()
        setSelectedId(id)
        setPosition(restore ? initial.position : 0)
        setDuration(0)
        pendingRestore.current = restore ? { path, position: initial.position } : null
        player.src = path
        player.volume = preferences.musicVolume
      }
      await player.play()
    } catch { setStatus('error'); setError('Не вдалося відтворити запис. Перевірте з’єднання та спробуйте ще раз.') }
  }
  const toggleMusic = () => {
    if (!selected) return
    if (audio.current && !audio.current.paused) audio.current.pause()
    else void playTrack(selected.id, !audio.current?.getAttribute('src'))
  }
  const move = (direction: number, automatic = false) => {
    if (!selected) return
    const group = tracks.filter(track => track.category === selected.category)
    const index = group.findIndex(track => track.id === selected.id)
    let target = index + direction
    if (shuffle && group.length > 1) target = (index + randomOffset(group.length)) % group.length
    else if (target < 0 || target >= group.length) {
      if (automatic && repeat !== 'list') return
      target = (target + group.length) % group.length
    }
    const next = group[target]
    if (next) void playTrack(next.id)
  }
  const toggleLibrary = () => setOpen(value => !value)
  return <AudioContext value={{ musicAvailable: tracks.length > 0, musicActive: playing, status, toggleMusic, libraryOpen: open, toggleLibrary }}>
    {showControls && <button type="button" className={styles.launch} aria-controls="audio-library" aria-expanded={open} onClick={toggleLibrary}>♫ Родинна фонотека</button>}
    <audio ref={audio} data-audio="music" preload="none" loop={repeat === 'track'} onLoadedMetadata={event => { const player = event.currentTarget; const pending = pendingRestore.current; pendingRestore.current = null; if (pending && player.getAttribute('src') === pending.path && pending.position < player.duration) player.currentTime = pending.position }} onEnded={() => move(1, true)} onPlay={() => { setPlaying(true); setStatus('playing') }} onPause={() => { setPlaying(false); setStatus('off') }} onTimeUpdate={event => setPosition(event.currentTarget.currentTime)} onDurationChange={event => setDuration(event.currentTarget.duration)} onError={() => { setStatus('error'); setError('Аудіозапис недоступний, сесія завершилася або формат не підтримується.') }} />
    {children}
    <aside ref={panel} id="audio-library" className={`${styles.panel} ${open ? styles.open : ''}`} aria-hidden={!open} inert={!open} aria-label="Родинна фонотека">
      <div className={styles.handle} onTouchStart={event => { touchY.current = event.touches[0]?.clientY ?? 0 }} onTouchEnd={event => { if ((event.changedTouches[0]?.clientY ?? 0) - touchY.current > 70) setOpen(false) }}><span /></div>
      <header className={styles.header}><span className={styles.note}>♫</span><h2>Родинна фонотека</h2><button type="button" onClick={() => setOpen(false)} aria-label="Закрити фонотеку">×</button></header>
      <div className={styles.list}>{[['background', 'Музичний супровід'], ['family', 'Голоси минулого']].map(([category, label]) => <section key={category}><h3>{label}</h3>{tracks.filter(track => track.category === category).map(track => <button key={track.id} className={`${styles.track} ${selectedId === track.id ? styles.current : ''}`} onClick={() => selectedId === track.id ? toggleMusic() : void playTrack(track.id)}><span className={styles.trackPlay}>{selectedId === track.id && playing ? 'Ⅱ' : <svg aria-hidden="true" width="18" height="16" viewBox="0 0 18 16"><path fill="currentColor" d="M5 1 17 8 5 15Z" /></svg>}</span><span><strong>{track.title}</strong>{track.description && <small>{track.description}</small>}</span><span>{selectedId === track.id && Number.isFinite(duration) && duration > 0 ? time(duration) : track.duration ? time(track.duration) : '–:––'}</span></button>)}{!tracks.some(track => track.category === category) && <p>Записів поки немає.</p>}</section>)}</div>
      <section className={styles.player} aria-label="Програвач"><div className={styles.now}><span className={styles.art}>♫</span><span><strong>{selected?.title ?? 'Оберіть запис'}</strong>{selected?.description && <small>{selected.description}</small>}</span></div>
        <div className={styles.timeline}><span>{time(position)}</span><input aria-label="Позиція відтворення" type="range" min="0" max={Number.isFinite(duration) && duration > 0 ? duration : 0} step="0.1" value={Math.min(position, Number.isFinite(duration) ? duration : 0)} onChange={event => { if (audio.current) audio.current.currentTime = Number(event.target.value); setPosition(Number(event.target.value)) }} /><span>{time(Number.isFinite(duration) && duration > 0 ? duration : selected?.duration ?? NaN)}</span></div>
        <div className={styles.controls}><button type="button" aria-label="Випадковий порядок" aria-pressed={shuffle} onClick={() => setShuffle(!shuffle)}>⤨</button><button type="button" aria-label="Попередній запис" disabled={!selected} onClick={() => move(-1)}>◀|</button><button className={styles.mainPlay} type="button" aria-label={playing ? 'Пауза' : 'Відтворити'} disabled={!selected} onClick={toggleMusic}>{playing ? 'Ⅱ' : '▶'}</button><button type="button" aria-label="Наступний запис" disabled={!selected} onClick={() => move(1)}>|▶</button><button type="button" aria-label={`Повтор: ${repeat === 'off' ? 'вимкнено' : repeat === 'track' ? 'композиція' : 'список'}`} aria-pressed={repeat !== 'off'} onClick={() => setRepeat(repeat === 'off' ? 'track' : repeat === 'track' ? 'list' : 'off')}>{repeat === 'track' ? '↻¹' : '↻'}</button></div>
        <label className={styles.volume}>Гучність <input type="range" min="0" max="1" step="0.01" value={preferences.musicVolume} onChange={event => updateVolume(Number(event.target.value))} /></label>{error && <p role="status">{error}</p>}
      </section>
    </aside>
  </AudioContext>
}
