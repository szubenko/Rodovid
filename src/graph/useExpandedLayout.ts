import { useEffect, useMemo, useState } from 'react'
import type { ExpandedLayoutRequest } from './expanded-layout.worker'
import type { layoutMeasuredRelatives } from './relatives-layout-local'

type Layout = ReturnType<typeof layoutMeasuredRelatives>
type CachedLayout = { graph: ExpandedLayoutRequest['graph']; key: string; layout: Layout }

export function useExpandedLayout(request: ExpandedLayoutRequest | null) {
  const [completed, setCompleted] = useState<CachedLayout[]>([])
  const [failedRequest, setFailedRequest] = useState<ExpandedLayoutRequest | null>(null)
  const key = useMemo(() => request ? JSON.stringify([request.projection, [...request.directLine], request.options]) : '', [request])
  const cached = request && completed.find(item => item.graph === request.graph && item.key === key)
  const failed = !!request && failedRequest === request

  useEffect(() => {
    if (!import.meta.env.DEV || !request || cached || failed) return
    let active = true
    let worker: Worker | undefined
    const fail = () => { if (active) setFailedRequest(request) }
    // Load the worker only for this local diagram, after the indicator is mounted.
    void import('./expanded-layout.worker?worker').then(({ default: ExpandedLayoutWorker }) => {
      if (!active) return
      worker = new ExpandedLayoutWorker()
      worker.onmessage = ({ data }: MessageEvent<Layout>) => {
        // Keep both densities available for subsequent expand/collapse cycles.
        if (active) setCompleted(previous => [{ graph: request.graph, key, layout: data }, ...previous].slice(0, 2))
      }
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.postMessage(request)
    }).catch(fail)
    return () => { active = false; worker?.terminate() }
  }, [request, key, cached, failed])

  return { layout: cached?.layout, failed, retry: () => setFailedRequest(null) }
}
