import { expect, it } from 'vitest'
import data from '../../generated/family.json'
import { familyDataSchema } from '../data/schema'
import { buildFamilyGraph } from './projection'
import { projectVerticalFamily, ancestorPersonIds } from './vertical-projection'
import { portraitCardMetrics, portraitLayoutOptions } from './portrait-card-layout'
import { layoutRelatives } from './relatives-layout-local'
import { tryLocalChildren } from './local-children-layout'

it.each([false, true])('adds the I108 family in free space and rejects occupied space (compact %s)', compact => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const settings = { generations: 12, expandedSiblingPersonIds: [...graph.personIds],
    expandedHalfSiblingParentIds: [], includeChildOtherParent: true }
  const initial = projectVerticalFamily(graph, 'I108', settings)
  const expanded = projectVerticalFamily(graph, 'I108', { ...settings, expandedChildPersonIds: ['I108'] })
  const metrics = portraitCardMetrics([], [], compact, s => s.length * 12, s => s.length * 8)
  const options = { ...portraitLayoutOptions(metrics, compact), separateAncestorColumns: true }
  const labels = new Map<string, string>(), measure = (s: string) => s.length * 12
  const initialLayout = layoutRelatives(initial, graph, labels, labels, measure, ancestorPersonIds(graph, 'I108'), options)
  const expand = (base: typeof initialLayout) => tryLocalChildren(base, expanded, 'I108', graph, options, labels, labels, measure)
  const result = expand(initialLayout)!
  expect(result.nodes.map(n => n.appearanceId)).toEqual(expanded.appearances.map(n => n.appearanceId))
  expect(result.edges.map(e => e.relationshipId)).toEqual(expanded.edges.map(e => e.relationshipId))
  for (const node of initialLayout.nodes) {
    expect(result.nodes.find(n => n.appearanceId === node.appearanceId)).toMatchObject({ x: node.x, y: node.y })
  }
  for (const edge of initialLayout.edges) expect(result.edges).toContain(edge)
  const child = result.nodes.find(n => n.personId === 'I202')!
  const obstacle = initialLayout.nodes.find(n => n.personId !== 'I108')!
  const blocked = initialLayout.nodes.map(n => n === obstacle ? { ...n, x: child.x, y: child.y } : n)
  expect(expand({ ...initialLayout, nodes: blocked })).toBeUndefined()
  const crossed = initialLayout.edges.map((edge, i) => i === 0
    ? { ...edge, path: `M${child.x - child.width},${child.y} H${child.x + child.width}` } : edge)
  expect(expand({ ...initialLayout, edges: crossed })).toBeUndefined()
})
