import type { FamilyGraph } from './projection'
import { layoutMeasuredRelatives, type RelativeLayoutOptions } from './relatives-layout-local'
import type { LabelBlock } from './text-block'

export type ExpandedLayoutRequest = {
  projection: Parameters<typeof layoutMeasuredRelatives>[0]
  graph: FamilyGraph
  blocks: ReadonlyMap<string, LabelBlock>
  directLine: ReadonlySet<string>
  options: RelativeLayoutOptions
}

self.onmessage = ({ data }: MessageEvent<ExpandedLayoutRequest>) => {
  const { projection, graph, blocks, directLine, options } = data
  self.postMessage(layoutMeasuredRelatives(projection, graph, blocks, directLine, options))
}
