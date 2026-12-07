import { expect, it } from 'vitest'
import data from '../../generated/family.json'
import { familyDataSchema } from '../data/schema'
import { buildFamilyGraph } from './projection'
import { projectVerticalFamily, ancestorPersonIds } from './vertical-projection'
import { portraitCardMetrics, portraitLayoutOptions } from './portrait-card-layout'
import { layoutRelatives } from './relatives-layout-local'
import { tryLocalChildren } from './local-children-layout'

it('shows Marichka and her husband together when her mother’s branch opens', () => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const project = (children: string[]) => projectVerticalFamily(graph, 'I1', {
    generations: 12, expandedSiblingPersonIds: [...graph.personIds], includeChildOtherParent: true,
    includeCenterSpouses: true, expandedHalfSiblingParentIds: [], expandedChildPersonIds: children,
  })
  const before = project(['I213', 'I214', 'I215', 'I216', 'I105', 'I271'])
  const opened = project(['I213', 'I214', 'I215', 'I216', 'I105', 'I271', 'I274'])
  expect(before.appearances.some(node => node.personId === 'I276' || node.personId === 'I277')).toBe(false)
  expect(opened.appearances.find(node => node.personId === 'I277')?.spouseOf).toBe('I276')
  const measure = (s: string) => s.length * 12
  for (const compact of [false, true]) {
    const options = { ...portraitLayoutOptions(portraitCardMetrics([], [], compact, measure, measure), compact),
      separateAncestorColumns: true }
    const layout = layoutRelatives(opened, graph, new Map(), new Map(), measure, ancestorPersonIds(graph, 'I1'), options)
    const marichka = layout.nodes.find(node => node.personId === 'I276')!
    const husband = layout.nodes.find(node => node.personId === 'I277')!
    expect(husband.generation).toBe(marichka.generation)
    expect(husband.x - marichka.x - (husband.width + marichka.width) / 2).toBeCloseTo(options.spouseGap)
    expect(layout.edges.some(edge => graph.relationships.get(edge.relationshipId)?.kind === 'spouse'
      && [edge.fromAppearanceId, edge.toAppearanceId].includes(husband.appearanceId))).toBe(true)
  }
}, 120_000)

it('opens Anyuta’s family in Ivan’s branch without moving existing cards or connections', () => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const branches = ['I213', 'I214', 'I215', 'I216', 'I16']
  const project = (children: string[]) => projectVerticalFamily(graph, 'I1', {
    generations: 12, expandedSiblingPersonIds: [...graph.personIds], includeChildOtherParent: true,
    expandedHalfSiblingParentIds: ['I5'], expandedChildPersonIds: children,
  })
  const initial = project(branches), expanded = project([...branches, 'I301'])
  const labels = new Map<string, string>(), measure = (s: string) => s.length * 12
  for (const compact of [false, true]) {
    const metrics = portraitCardMetrics([], [], compact, measure, measure)
    const options = { ...portraitLayoutOptions(metrics, compact), separateAncestorColumns: true }
    const base = layoutRelatives(initial, graph, labels, labels, measure, ancestorPersonIds(graph, 'I1'), options)
    const ivan = base.nodes.find(n => n.personId === 'I16')!
    const lastChild = base.nodes.find(n => n.personId === 'I302')!
    // Four equally sized cards: reservations for partners extend only the left edge.
    expect(lastChild.x - ivan.x).toBeCloseTo(1.5 * (lastChild.width + options.familyGap))
    const result = tryLocalChildren(base, expanded, 'I301', graph, options, labels, labels, measure)!
    const cards = new Map(result.nodes.map(n => [n.personId, n]))
    expect(result.nodes).toHaveLength(base.nodes.length + 6)
    for (const node of base.nodes) expect(cards.get(node.personId)).toMatchObject({ x: node.x, y: node.y })
    for (const edge of base.edges) expect(result.edges).toContain(edge)
    expect(result.edges.map(edge => edge.relationshipId)).toEqual(expanded.edges.map(edge => edge.relationshipId))
    const mother = cards.get('I301')!, father = cards.get('I307')!
    expect(father.width).toBeGreaterThan(mother.width)
    expect(father.y - father.height / 2).toBeCloseTo(mother.y - mother.height / 2)
    expect(father.x - mother.x - (mother.width + father.width) / 2).toBeCloseTo(options.spouseGap)
    expect(lastChild.x - father.x - (lastChild.width + father.width) / 2).toBeCloseTo(options.familyGap * 1.35)
    const children = ['I308', 'I309', 'I310', 'I312', 'I313'].map(id => cards.get(id)!)
    expect(children.every(child => child.generation === mother.generation + 1)).toBe(true)
    expect((children[0]!.x + children.at(-1)!.x) / 2).toBeCloseTo((mother.x + father.x) / 2)
  }
}, 120_000)

it('keeps Petro, Tania and Nina in the free rows beneath Natalia when other descendants insert rows', () => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const projection = projectVerticalFamily(graph, 'I1', {
    generations: 12, expandedSiblingPersonIds: [...graph.personIds], includeChildOtherParent: true,
    expandedHalfSiblingParentIds: ['I5', 'I6'],
    expandedChildPersonIds: ['I213', 'I214', 'I215', 'I216', 'I16', 'I301', 'I308', 'I299', 'I68'],
  })
  const measure = (s: string) => s.length * 12
  for (const compact of [false, true]) {
    const options = portraitLayoutOptions(portraitCardMetrics([], [], compact, measure, measure), compact)
    const layout = layoutRelatives(projection, graph, new Map(), new Map(), measure, ancestorPersonIds(graph, 'I1'),
      { ...options, separateAncestorColumns: true })
    const cards = new Map(layout.nodes.map(n => [n.personId, n]))
    const mother = cards.get('I6')!, petro = cards.get('I68')!, tania = cards.get('I69')!, nina = cards.get('I70')!
    const husband = cards.get('I67')!, brother = cards.get('I79')!
    expect(husband.width).toBeCloseTo((brother.width + mother.width) / 2)
    expect(husband.height).toBeCloseTo((brother.height + mother.height) / 2)
    expect(husband.y - husband.height / 2).toBeCloseTo(brother.y - brother.height / 2)
    expect(husband.x - mother.x - (husband.width + mother.width) / 2).toBeCloseTo(options.spouseGap)
    expect(brother.x - husband.x - (husband.width + brother.width) / 2).toBeCloseTo(options.familyGap * 1.35)
    expect(petro.generation).toBe(mother.generation + 1)
    expect(tania.y).toBeCloseTo(petro.y)
    expect(nina.generation).toBe(petro.generation + 1)
    for (const card of [petro, tania, nina]) for (const other of layout.nodes) {
      if (other !== card && Math.abs(other.x - card.x) < (other.width + card.width) / 2 - .01) {
        expect(Math.abs(other.y - card.y)).toBeGreaterThanOrEqual((other.height + card.height) / 2 - .01)
      }
    }
  }
}, 120_000)

it.each([false, true])('keeps the expanded Patsykevych and Haval families together and removes globally empty rows (compact %s)', compact => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const all = [...graph.personIds]
  const projection = projectVerticalFamily(graph, 'I1', {
    generations: 12, includeChildOtherParent: true, includeCenterSpouses: true, expandedSiblingPersonIds: all,
    expandedHalfSiblingParentIds: all, expandedChildPersonIds: all,
  })
  const measure = (s: string) => s.length * 12
  const options = portraitLayoutOptions(portraitCardMetrics([], [], compact, measure, measure), compact)
  const { nodes } = layoutRelatives(projection, graph, new Map(), new Map(), measure, ancestorPersonIds(graph, 'I1'),
    { ...options, separateAncestorColumns: true })
  const rowTops = new Map(nodes.map(node => [node.generation, node.y - node.height / 2]))
  const rows = [...rowTops].sort(([a], [b]) => a - b)
  const pitches = rows.slice(1).map(([row, top], index) => {
    const [previous, previousTop] = rows[index]!
    expect(row).toBe(previous + 1)
    return top - previousTop
  })
  // Each occupied row uses one step, plus at most one extra routing channel.
  expect(Math.max(...pitches)).toBeLessThanOrEqual(Math.min(...pitches) + options.joinOffset + .01)
  const cards = new Map(nodes.map(node => [node.personId, node]))
  const henia = cards.get('I327')!, maria = cards.get('I58')!, tadeusz = cards.get('I328')!
  expect(henia.x).toBeCloseTo((maria.x + tadeusz.x) / 2)
  expect(henia.generation).toBeGreaterThan(Math.max(maria.generation, tadeusz.generation))
  expect(cards.get('I26')!.generation).toBe(cards.get('I1')!.generation)
  expect(projection.edges.some(edge => graph.relationships.get(edge.relationshipId)?.kind === 'spouse'
    && new Set([edge.fromAppearanceId, edge.toAppearanceId]).has(cards.get('I26')!.appearanceId))).toBe(true)
  const mykolai = cards.get('I27')!, firstWife = cards.get('I319')!, secondWife = cards.get('I325')!
  expect(mykolai.x - firstWife.x - (mykolai.width + firstWife.width) / 2).toBeCloseTo(options.spouseGap)
  expect(firstWife.x - secondWife.x - (firstWife.width + secondWife.width) / 2).toBeCloseTo(options.spouseGap)
  for (const id of ['I320', 'I321', 'I326']) {
    expect(cards.get(id)!.generation).toBe(mykolai.generation + 1)
  }
  expect(cards.get('I326')!.x).toBeLessThan(cards.get('I320')!.x)
  expect(cards.get('I326')!.x).toBeLessThan(cards.get('I321')!.x)
  for (const id of ['I1', 'I216', 'I218', 'I219', 'I208', 'I209', 'I252', 'I253', 'I261', 'I263', 'I264', 'I250', 'I251', 'I254', 'I256']) {
    const child = cards.get(id)!
    const parents = graph.neighbors.get(id)!.filter(link => link.direction === 'parents')
    for (const link of parents) {
      const parent = cards.get(link.personId)!
      expect(child.generation, id).toBe(parent.generation + 1)
      expect(child.y - child.height / 2).toBeGreaterThan(parent.y + parent.height / 2)
    }
  }
  for (const [i, node] of nodes.entries()) {
    const overlap = nodes.slice(i + 1).find(other =>
      Math.abs(node.x - other.x) < (node.width + other.width) / 2 - .01
      && Math.abs(node.y - other.y) < (node.height + other.height) / 2 - .01)
    expect(overlap?.personId, node.personId).toBeUndefined()
  }
}, 120_000)

it('lowers Yakov’s family one row when Petro reveals Nina', () => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const defaults = ['I213', 'I214', 'I215', 'I216']
  const project = (children: string[]) => projectVerticalFamily(graph, 'I1', {
    generations: 12, expandedSiblingPersonIds: [...graph.personIds], includeChildOtherParent: true,
    expandedHalfSiblingParentIds: ['I6', 'I5'], expandedChildPersonIds: children,
  })
  const before = project(defaults), opened = project([...defaults, 'I68'])
  const main = ancestorPersonIds(graph, 'I1'), labels = new Map<string, string>()
  const measure = (s: string) => s.length * 12
  for (const compact of [false, true]) {
    const metrics = portraitCardMetrics([], [], compact, measure, measure)
    const options = { ...portraitLayoutOptions(metrics, compact), separateAncestorColumns: true }
    const arrange = (input: typeof before) => layoutRelatives(input, graph, labels, labels, measure, main, options)
    const baseline = arrange(before)
    expect(tryLocalChildren(baseline, opened, 'I68', graph, options, labels, labels, measure)).toBeUndefined()
    const rows = new Map(baseline.nodes.map(n => [n.personId, n.generation]))
    const { nodes: placed, edges } = arrange(opened)
    const after = new Map(placed.map(n => [n.personId, n.generation]))
    for (const id of ['I5', 'I4', 'I2', 'I1']) expect(after.get(id)).toBe(rows.get(id)! + 1)
    const tops = new Map(placed.map(n => [n.personId, n.y - n.height / 2]))
    const olenka = placed.find(n => n.personId === 'I10')!
    for (const id of ['I5', 'I87']) {
      const parent = placed.find(n => n.personId === id)!
      expect(olenka.generation).toBe(parent.generation + 1)
      expect(olenka.y - olenka.height / 2).toBeGreaterThan(parent.y + parent.height / 2)
    }
    for (const id of ['I71', 'I72', 'I73', 'I74']) {
      expect(after.get(id)).toBe(rows.get(id)! + 1)
      expect(tops.get(id)).toBeCloseTo(tops.get('I4')!)
    }
    for (const id of ['I6', 'I67', 'I68']) expect(after.get(id)).toBe(rows.get(id))
    expect(after.get('I69')).toBe(rows.get('I68'))
    expect(after.get('I70')).toBe(rows.get('I68')! + 1)
    const cards = new Map(placed.map(node => [node.personId, node]))
    expect(cards.get('I87')!.x).toBeLessThan(cards.get('I5')!.x)
    expect(cards.get('I67')!.x).toBeGreaterThan(cards.get('I6')!.x)
    expect(cards.get('I69')!.x).toBeLessThan(cards.get('I68')!.x)
    // Both the marriage bar and the child's descent stay clear of the other union.
    const branchXs = (owner: string, partner: string, child: string) =>
      graph.neighbors.get(owner)!.filter(link => link.personId === partner || link.personId === child)
        .flatMap(link => {
          const path = edges.find(edge => edge.relationshipId === link.relationshipId)!.path
          return [...path.matchAll(/[MH](-?[\d.]+)/g)].map(match => Number(match[1]))
        })
    expect(Math.max(...branchXs('I5', 'I87', 'I10'))).toBeLessThan(Math.min(...branchXs('I5', 'I4', 'I2')))
    expect(Math.max(...branchXs('I6', 'I9', 'I5'))).toBeLessThan(Math.min(...branchXs('I6', 'I67', 'I68')))
  }
}, 120_000)

it.each([false, true])('opens Fedot’s wife to the left in free space and rejects occupied space (compact %s)', compact => {
  const graph = buildFamilyGraph(familyDataSchema.parse(data))
  const settings = { generations: 12, expandedSiblingPersonIds: [...graph.personIds],
    expandedHalfSiblingParentIds: [], includeChildOtherParent: true }
  const initial = projectVerticalFamily(graph, 'I10', settings)
  const expanded = projectVerticalFamily(graph, 'I10', { ...settings, expandedChildPersonIds: ['I113'] })
  const metrics = portraitCardMetrics([], [], compact, s => s.length * 12, s => s.length * 8)
  const options = { ...portraitLayoutOptions(metrics, compact), separateAncestorColumns: true }
  const labels = new Map<string, string>(), measure = (s: string) => s.length * 12
  const initialLayout = layoutRelatives(initial, graph, labels, labels, measure, ancestorPersonIds(graph, 'I10'), options)
  const expand = (base: typeof initialLayout) => tryLocalChildren(base, expanded, 'I113', graph, options, labels, labels, measure)
  const result = expand(initialLayout)!
  expect(result.nodes.map(n => n.appearanceId)).toEqual(expanded.appearances.map(n => n.appearanceId))
  expect(result.edges.map(e => e.relationshipId)).toEqual(expanded.edges.map(e => e.relationshipId))
  for (const node of initialLayout.nodes) {
    expect(result.nodes.find(n => n.appearanceId === node.appearanceId)).toMatchObject({ x: node.x, y: node.y })
  }
  for (const edge of initialLayout.edges) expect(result.edges).toContain(edge)
  const husband = result.nodes.find(n => n.personId === 'I113')!, wife = result.nodes.find(n => n.personId === 'I130')!
  expect(husband.x - wife.x - (wife.width + husband.width) / 2).toBeCloseTo(options.spouseGap)
  const child = result.nodes.find(n => n.personId === 'I131')!
  const obstacle = initialLayout.nodes.find(n => n.personId !== 'I113')!
  const blocked = initialLayout.nodes.map(n => n === obstacle ? { ...n, x: child.x, y: child.y } : n)
  expect(expand({ ...initialLayout, nodes: blocked })).toBeUndefined()
  const crossed = initialLayout.edges.map((edge, i) => i === 0
    ? { ...edge, path: `M${child.x - child.width},${child.y} H${child.x + child.width}` } : edge)
  expect(expand({ ...initialLayout, edges: crossed })).toBeUndefined()
})
