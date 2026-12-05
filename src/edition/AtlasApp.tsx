import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router'
import { FamilyProvider, ViewProvider } from '../navigation/Providers'
import { useFamily, useView } from '../navigation/context'
import { ViewLink as Link } from '../navigation/ViewLink'
import { personFullName, personName } from '../data/person-name'
import { buildPeopleIndex, searchPeople } from '../search/people'
import { isSocialStatus, tooltipLifeYears } from '../graph/person-tooltip-data'
import { RadialMap } from '../graph/RadialMap'
import { HorizontalTree } from '../graph/HorizontalTree'
import { FamilyTree } from '../graph/FamilyTree'
import { FamilyTreeLocal } from '../graph/FamilyTreeLocal'
import { VerticalTree } from '../graph/VerticalTree'
import { VerticalMinimalTree } from '../graph/VerticalMinimalTree'
import type { MapScreen } from '../navigation/view-state'
import { PersonRoom } from '../room/PersonRoom'
import { countFamilyPhotos } from '../room/photo-collection'
import { groupPlaceEntries } from '../room/places-data'
import { PhotoCollectionPage } from '../room/PhotoCollectionPage'
import { PhotoAlbumPage } from '../room/PhotoAlbumPage'
import { MemoryCollectionPage } from '../room/MemoryCollectionPage'
import { MotionPreferences } from '../appearance/MotionPreferences'
import { AudioProvider } from '../audio/AudioProvider'
import { AtlasNavigation } from './AtlasNavigation'
import chapliivkaArms from '../appearance/loading/chapliivka.png'
import staraSilArms from '../appearance/loading/stara-sil.svg'
import styles from './AtlasApp.module.css'

function Icon({ kind }: { kind: Exclude<MapScreen, 'isi-relatives' | 'isi-relatives-2' | 'vertical-design' | 'vertical-minimal' | 'relatives-2'> | 'book' | 'search' | 'home' | 'music' | 'photos' }) {
  const paths = {
    tree: <><circle cx="12" cy="5" r="2" /><circle cx="5" cy="19" r="2" /><circle cx="19" cy="19" r="2" /><path d="M12 7v6M5 17v-4h14v4" /></>,
    horizontal: <><rect x="2" y="9" width="6" height="6" rx="1" /><rect x="16" y="2" width="6" height="6" rx="1" /><rect x="16" y="16" width="6" height="6" rx="1" /><path d="M8 12h4V5h4M12 12v7h4" /></>,
    vertical: <><rect x="2" y="2" width="6" height="6" rx="1" /><rect x="16" y="2" width="6" height="6" rx="1" /><rect x="9" y="16" width="6" height="6" rx="1" /><path d="M5 8v4h14V8M12 12v4" /></>,
    relatives: <><rect x="9" y="2" width="6" height="5" rx="1" /><rect x="1" y="17" width="6" height="5" rx="1" /><rect x="9" y="17" width="6" height="5" rx="1" /><rect x="17" y="17" width="6" height="5" rx="1" /><path d="M12 7v5M4 17v-5h16v5M12 12v5" /></>,
    book: <><path d="M12 5v15M12 5C8 2 3 4 3 4v14s5-2 9 2c4-4 9-2 9-2V4s-5-2-9 1Z" /></>,
    search: <><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" /></>,
    home: <><path d="m3 10 9-7 9 7v10H3Zm6 10v-7h6v7" /></>,
    music: <><path d="M9 18V5l11-2v13M9 9l11-2" /><ellipse cx="6" cy="18" rx="3" ry="2" /><ellipse cx="17" cy="16" rx="3" ry="2" /></>,
    photos: <><path d="M3 7h5l2-3h4l2 3h5v13H3Z" /><circle cx="12" cy="13" r="4" /></>,
  }
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>
}

function PeopleDirectory() {
  const family = useFamily()
  const titleId = useId()
  const { state } = useView()
  const [query, setQuery] = useState('')
  const index = useMemo(() => buildPeopleIndex(family, personFullName).sort((a, b) => a.name.localeCompare(b.name, 'uk')), [family])
  const people = query.trim() ? searchPeople(index, query) : index
  return <section className={styles.directory} aria-labelledby={titleId}>
    <div className={styles.directoryHeading}><h2 id={titleId}>Люди родоводу</h2></div>
    <label className={styles.search}>
      <Icon kind="search" /><span className={styles.srOnly}>Пошук людей</span>
      <input type="search" placeholder="Пошук за ПІБ…" value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <p className={styles.resultCount} role="status">{query.trim() ? `Знайдено: ${people.length}` : 'Кожне ім’я — початок історії'}</p>
    <ul className={styles.personList}>
      {people.map(person => <li key={person.personId}>
        <Link to={`/person/${person.personId}`} aria-current={state.current.personId === person.personId ? 'page' : undefined}>
          <span className={styles.personMark} aria-hidden="true">{person.name.charAt(0)}</span>
          <span><strong>{person.name}</strong>{person.years !== 'Роки життя невідомі' && <small>{person.years}</small>}</span><span className={styles.personArrow} aria-hidden="true">↗</span>
        </Link>
      </li>)}
    </ul>
    {people.length === 0 && <p className={styles.noResults}>Нікого не знайдено. Спробуйте інше ім’я або його альтернативне написання.</p>}
  </section>
}

function Missing() {
  const family = useFamily()
  return <section className={styles.empty}><p className={styles.eyebrow}>Сімейний атлас</p>
    <h1>Сторінку не знайдено</h1><p>Перевірте адресу або виберіть людину в покажчику.</p>
    <Link className={styles.primary} to={`/tree/${family.config.homePersonId}`}><Icon kind="home" />До мене</Link>
  </section>
}

function PersonView({ screen, headerCollapsed, onToggleHeader }: { screen: MapScreen | 'person'; headerCollapsed: boolean; onToggleHeader: () => void }) {
  const family = useFamily()
  const isMap = screen !== 'person'
  const { personId } = useParams()
  const heading = useRef<HTMLHeadingElement>(null)
  const location = useLocation()
  const previousView = useRef({ key: location.key, screen })
  useEffect(() => {
    const name = personId ? personName(family, personId) : 'Родовід'
    document.title = `${name} — ${screen === 'isi-relatives-2' ? 'Всі' : screen === 'isi-relatives' ? 'Усі' : screen === 'relatives-2' ? 'Всі Родичі 2' : screen === 'relatives' ? 'Стара Всі родичі' : screen === 'vertical-minimal' ? 'Вертикальна мінімальна' : screen === 'vertical-design' ? 'Вертикальний родовід · новий дизайн' : screen === 'vertical' ? 'Вертикальний родовід' : screen === 'horizontal' ? 'Горизонтальний родовід' : screen === 'tree' ? 'Сімейний атлас' : 'Особиста кімната'}`
    if (previousView.current.key !== location.key) heading.current?.focus({ preventScroll: isMap && previousView.current.screen !== 'person' })
    previousView.current = { key: location.key, screen }
  }, [family, personId, screen, isMap, location.key])
  const person = family.people.find(entry => entry.id === personId)
  if (!person || !personId) return <Missing />
  const years = tooltipLifeYears(family, personId).replaceAll(' - ', '–')
  const eventCount = family.events.filter(event => !isSocialStatus(event) && event.participants.some(participant => participant.personId === personId)).length
  const relationCount = new Set(family.relationships.flatMap(relation => relation.fromPersonId === personId ? [relation.toPersonId]
    : relation.toPersonId === personId ? [relation.fromPersonId] : [])).size
  return <>
    <div id="person-view-header" hidden={headerCollapsed}>
    <header className={styles.personHeader}>
      <div className={styles.personHeading}>
        <h1 ref={heading} tabIndex={-1}><Icon kind="tree" />{personFullName(family, personId)}</h1>
        {years && <p className={styles.years}>{years}</p>}
      </div>
      <AtlasNavigation personId={personId} />
    </header>
    <div className={styles.viewTabs} aria-label="Перегляд людини">
      <Link to={`/tree/${personId}`} aria-current={screen === 'tree' ? 'page' : undefined}><Icon kind="tree" />Родинне коло</Link>
      <Link to={`/person/${personId}`} aria-current={screen === 'person' ? 'page' : undefined}><Icon kind="book" />Історія життя</Link>
      <Link to={`/horizontal/${personId}`} aria-current={screen === 'horizontal' ? 'page' : undefined}><Icon kind="horizontal" />Горизонтальний</Link>
      <Link to={`/vertical/${personId}`} aria-current={screen === 'vertical' ? 'page' : undefined}><Icon kind="vertical" />Вертикальний</Link>
      <Link to={`/vertical-design/${personId}`} aria-current={screen === 'vertical-design' ? 'page' : undefined}><Icon kind="vertical" />Вертикальний 2</Link>
      {import.meta.env.DEV && <Link to={`/isi-relatives/${personId}`} aria-current={screen === 'isi-relatives' ? 'page' : undefined}><Icon kind="vertical" />Усі</Link>}
      <Link to={`/isi-relatives-2/${personId}`} aria-current={screen === 'isi-relatives-2' ? 'page' : undefined}><Icon kind="vertical" />Всі</Link>
      <Link to={`/vertical-minimal/${personId}`} aria-current={screen === 'vertical-minimal' ? 'page' : undefined}><Icon kind="vertical" />Вертикальна мін</Link>
      <span>{relationCount} рідних · {eventCount} подій</span>
    </div>
    </div>
    <button className={styles.headerToggle} type="button" onClick={onToggleHeader} aria-expanded={!headerCollapsed} aria-controls="person-view-header" aria-label={headerCollapsed ? 'Розгорнути верхню панель' : 'Згорнути верхню панель'} title={headerCollapsed ? 'Розгорнути верхню панель' : 'Згорнути верхню панель'}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d={headerCollapsed ? 'M3.5 6 8 10.5 12.5 6' : 'M3.5 10 8 5.5 12.5 10'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    <div className={isMap ? styles.mapSurface : styles.roomSurface}>
      {isMap ? <>
        <div className={styles.mapIntro}><p className={styles.eyebrow}>Кожна людина — центр свого світу</p>
          {screen !== 'tree' && <span><i />Предки <i />Родина <i />Нащадки</span>}</div>
        {screen === 'isi-relatives-2' ? <FamilyTreeLocal key={personId} personId={personId} orientation="vertical" portraitCards portraitVariant="isi-relatives" />
          : screen === 'isi-relatives' ? <FamilyTree key={personId} personId={personId} orientation="vertical" portraitCards portraitVariant="isi-relatives" />
          : screen === 'vertical-minimal' ? <VerticalMinimalTree key={personId} personId={personId} /> : screen === 'vertical' || screen === 'vertical-design' ? <VerticalTree key={`${screen}/${personId}`} personId={personId} portraitCards={screen === 'vertical-design'} />
          : screen === 'horizontal' ? <HorizontalTree key={personId} personId={personId} /> : <RadialMap personId={personId} />}
      </> : <PersonRoom key={personId} personId={personId} showBiographyHeader={false} />}
    </div>
  </>
}

function Workspace() {
  const { state } = useView()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [headerCollapsed, setHeaderCollapsed] = useState(false)
  return <div className={styles.app}>
    <a className={styles.skipLink} href="#atlas-content">До вмісту</a>
    <div className={`${styles.layout} ${sidebarCollapsed ? styles.layoutCollapsed : ''}`}>
      <Sidebar collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(value => !value)} />
      <main className={styles.main} id="atlas-content" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Navigate to={`/tree/${state.homePersonId}`} replace />} />
          <Route path="/tree/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="tree" />} />
          <Route path="/horizontal/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="horizontal" />} />
          <Route path="/vertical/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="vertical" />} />
          <Route path="/vertical-design/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="vertical-design" />} />
          <Route path="/isi-relatives/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="isi-relatives" />} />
          <Route path="/isi-relatives-2/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="isi-relatives-2" />} />
          <Route path="/vertical-minimal/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="vertical-minimal" />} />
          <Route path="/person/:personId" element={<PersonView headerCollapsed={headerCollapsed} onToggleHeader={() => setHeaderCollapsed(value => !value)} screen="person" />} />
          <Route path="/photo-album" element={<PhotoAlbumPage showAtlasNavigation />} />
          <Route path="/photos" element={<PhotoCollectionPage showAtlasNavigation />} />
          <Route path="/memories" element={<MemoryCollectionPage />} />
          <Route path="*" element={<Missing />} />
        </Routes>
      </main>
    </div>
  </div>
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const family = useFamily()
  const photoCount = countFamilyPhotos(family)
  const placeCount = groupPlaceEntries(family.places.map(place => ({ place, events: [] }))).length
  const { state } = useView()
  const { pathname } = useLocation()
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 761px)')
    const update = () => { if (menu.current) menu.current.open = desktop.matches }
    update()
    desktop.addEventListener('change', update)
    return () => desktop.removeEventListener('change', update)
  }, [pathname])
  // Native details supplies keyboard access; navigation closes only the mobile menu.
  return <aside className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ''}`}>
    <button className={styles.sidebarToggle} type="button" onClick={onToggle} aria-expanded={!collapsed} aria-controls="atlas-sidebar-menu" aria-label={collapsed ? 'Розгорнути бічну панель' : 'Згорнути бічну панель'} title={collapsed ? 'Розгорнути бічну панель' : 'Згорнути бічну панель'}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d={collapsed ? "M6 3.5 10.5 8 6 12.5" : "M10 3.5 5.5 8 10 12.5"} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    <details id="atlas-sidebar-menu" ref={menu} className={styles.sidebarMenu}>
      <summary>Знайти людину · покажчик родоводу</summary>
      <div className={styles.sidebarContent}>
        <div className={styles.sidebarBrand}>
          <Link className={styles.brand} to={`/${state.current.mapScreen}/${state.homePersonId}`} resetMap aria-label="Родовід СІМЕЙНИЙ АТЛАС">
            <img className={styles.brandArms} src={chapliivkaArms} alt="Герб Чапліївки" />
            <span className={styles.brandText}>Родовід<span className={styles.brandOrnament} aria-hidden="true"><Icon kind="tree" /></span><small>СІМЕЙНИЙ АТЛАС</small></span>
            <img className={styles.brandArms} src={staraSilArms} alt="Герб Старої Солі" />
          </Link>
        </div>
        <p className={styles.contact}>Для доповнення або виправлення інформації пишіть на sz.kievo@gmail.com</p>
        <div className={styles.stats}><div><strong>{family.people.length}</strong><span>людей</span></div><div><strong>{family.events.filter(event => !isSocialStatus(event)).length}</strong><span>подій</span></div><div><strong>{placeCount}</strong><span>місць</span></div><div><strong>{photoCount}</strong><span>фото</span></div></div>
        <PeopleDirectory />
        <div className={styles.sidebarFooter}><span className={styles.footerOrnament} aria-hidden="true">✳</span><p>Минуле живе,<br />поки ми пам’ятаємо.</p></div>
      </div>
    </details>
  </aside>
}

function Providers({ children }: { children: ReactNode }) {
  return <FamilyProvider><ViewProvider initialMapZoom={0.6}><AudioProvider showControls={false}><MotionPreferences>{children}</MotionPreferences></AudioProvider></ViewProvider></FamilyProvider>
}

export function AtlasApp() { return <Providers><Workspace /></Providers> }
