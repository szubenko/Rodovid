import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useMatch, useNavigate, useNavigationType } from 'react-router'
import { loadFamily } from '../data/load-family'
import type { FamilyData } from '../data/schema'
import { FamilyContext, ViewContext, useFamily } from './context'
import { initialView, viewReducer, type ViewRoute } from './view-state'
import { restoreViewSession, saveViewSession } from './view-session'
import styles from '../App.module.css'
import { LoadingScreen } from './LoadingScreen'

type LoadingState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; family: FamilyData }

export function FamilyProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LoadingState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    loadFamily().then(
      (family) => { if (active) setState({ status: 'ready', family }) },
      (error: unknown) => {
        if (active) setState({ status: 'error', message: error instanceof Error && !(error instanceof TypeError)
          ? error.message : 'Не вдалося завантажити родовід. Перевірте з’єднання та спробуйте ще раз.' })
      },
    )
    return () => { active = false }
  }, [attempt])

  if (state.status === 'ready') return <FamilyContext value={state.family}>{children}</FamilyContext>
  if (state.status === 'loading') return <LoadingScreen />
  return <main className={styles.page}>
    <section className={styles.panel} aria-labelledby="loading-title">
      <p className={styles.eyebrow}>Сімейна історія</p>
      <h1 id="loading-title">Мій родовід</h1>
      <p role="alert">{state.message}</p>
      <div className={styles.actions}>
        <button onClick={() => { setState({ status: 'loading' }); setAttempt((value) => value + 1) }}>Спробувати ще раз</button>
        <Link to="/">На головну</Link>
      </div>
    </section>
  </main>
}

export function ViewProvider({ children, initialMapZoom = 1 }: { children: ReactNode; initialMapZoom?: number }) {
  const family = useFamily()
  const location = useLocation()
  const navigate = useNavigate()
  const pending = useRef<{ key: string; target: string } | null>(null)
  // Once navigation commits, a later visit to the same history entry must allow
  // the same link again. The guard only suppresses clicks during a pending move.
  useEffect(() => { pending.current = null }, [location.key])
  const tree = useMatch('/tree/:personId')
  const horizontal = useMatch('/horizontal/:personId')
  const vertical = useMatch('/vertical/:personId')
  const isiRelatives = useMatch('/isi-relatives/:personId')
  const isiRelatives2 = useMatch('/isi-relatives-2/:personId')
  const isiRelativesMinimal = useMatch('/isi-relatives-minimal/:personId')
  const verticalDesign = useMatch('/vertical-design/:personId')
  const verticalMinimal = useMatch('/vertical-minimal/:personId')
  const relatives2 = useMatch('/relatives-2/:personId')
  const relatives = useMatch('/relatives/:personId')
  const person = useMatch('/person/:personId')
  const photos = useMatch('/photos')
  const album = useMatch('/photo-album')
  const navigationType = useNavigationType()
  const route: ViewRoute = {
    screen: tree ? 'tree' : horizontal ? 'horizontal' : vertical ? 'vertical' : isiRelatives ? 'isi-relatives' : isiRelatives2 ? 'isi-relatives-2' : isiRelativesMinimal ? 'isi-relatives-minimal' : verticalDesign ? 'vertical-design' : verticalMinimal ? 'vertical-minimal' : relatives2 ? 'relatives-2' : relatives ? 'relatives' : person ? 'person' : photos || album ? 'photos' : 'missing',
    personId: tree?.params.personId ?? horizontal?.params.personId ?? vertical?.params.personId ?? isiRelatives?.params.personId ?? isiRelatives2?.params.personId ?? isiRelativesMinimal?.params.personId ?? verticalDesign?.params.personId ?? verticalMinimal?.params.personId ?? relatives?.params.personId ?? relatives2?.params.personId ?? person?.params.personId ?? null,
  }
  if (route.personId && !family.people.some((entry) => entry.id === route.personId)) {
    route.screen = 'missing'
    route.personId = null
  }
  const [state, dispatch] = useReducer(viewReducer, undefined, () =>
    restoreViewSession(initialView(family.config.homePersonId, family.config.initialGenerations, location.key, route, initialMapZoom),
      new Set(family.people.map(person => person.id))))
  // Save committed changes immediately; discarded tabs may receive no unload event.
  useLayoutEffect(() => { saveViewSession(state) }, [state])
  // Reconcile before rendering consumers; the URL is authoritative.
  if (state.key !== location.key) dispatch({ type: 'visit', key: location.key, route, navigationType,
    resetMap: (location.state as { resetMap?: boolean } | null)?.resetMap === true })
  const goTo = (path: string, resetMap = false) => {
    if (path === location.pathname) {
      if (resetMap) dispatch({ type: 'reset-map' })
      return
    }
    if (pending.current?.key === location.key && pending.current.target === path) return
    pending.current = { key: location.key, target: path }
    void navigate(path, { state: { resetMap } })
  }
  const goBack = () => {
    if (state.position === 0 || pending.current?.key === location.key) return
    pending.current = { key: location.key, target: 'back' }
    void navigate(-1)
  }
  return <ViewContext value={{ state, dispatch, goTo, goBack }}>{children}</ViewContext>
}
