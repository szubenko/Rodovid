import type { FamilyGraph } from './projection'
import type { RelativeAppearance, RelativeProjection } from './relatives-projection'
import { labelBlock, type LabelBlock, type TextMeasure } from './text-block'
import type { TreeLayout, TreeNode } from './tree-layout'
import { centerFamilyParents } from './family-centering'
import { orderVerticalFamilies } from './vertical-family-order-local'
import { ancestorBranchOrder } from './ancestor-branch-order'
import { siblingPersonIds, type SiblingGroup } from './vertical-projection'
import { routeSiblingDetours } from './sibling-line-detours'
import { childRowSlots, expandedPartnerScale, expandedPartnerSide, husbandSiblingPadding } from './child-row-slots'

export type RelativeNode = Omit<TreeNode, 'lane'> & Pick<RelativeAppearance, 'lane' | 'spouseOf'>
type Group = { ids: string[]; generation: number; x: number; width: number }
type FamilyJoin = { parents: RelativeAppearance[]; children: RelativeAppearance[]; track: number }
const familyOrderCache = new WeakMap<FamilyGraph, Map<string, string[][][]>>()
export type RelativeLayoutOptions = {
  cardWidth: number; cardHeight: number; familyGap: number; spouseGap: number
  branchGap?: number
  minimumRowGap: number; trackSpacing: number; joinOffset: number; channelOffset: number
  multiChildStemExtra?: number
  separateFamilyBands?: boolean
  maleBranchLeft?: boolean
  lateralScale?: number
  femaleSiblingsRight?: boolean
  maleSiblingsLeft?: boolean
  alignCardTops?: boolean
  separateAncestorColumns?: boolean
}

type LayoutProjection = Pick<RelativeProjection, 'appearances' | 'edges'> & { siblingGroups?: SiblingGroup[]; childGroups?: SiblingGroup[] }

export function measureRelativeLabels(input: LayoutProjection, labels: ReadonlyMap<string, string>, dates: ReadonlyMap<string, string>,
  measure: TextMeasure, directLine?: ReadonlySet<string>) {
  return new Map(input.appearances.map(node => [node.appearanceId,
    labelBlock(labels.get(node.personId) ?? 'Ім’я невідоме', dates.get(node.personId) ?? '', directLine || node.lane === 'relatives' ? 20 : 22, 18, measure, 264)]))
}

export function layoutRelatives(input: LayoutProjection, graph: FamilyGraph, labels: ReadonlyMap<string, string>, dates: ReadonlyMap<string, string>,
  measure: TextMeasure, directLine?: ReadonlySet<string>, options?: RelativeLayoutOptions) {
  return layoutMeasuredRelatives(input, graph, measureRelativeLabels(input, labels, dates, measure, directLine), directLine, options)
}

/** Pack spouses together, then order and align family groups between rows.
 * Every row has its own nonoverlap constraint; lateral branches never create
 * duplicate cards. Long/conflicting edges use a gutter outside all cards. */
export function layoutMeasuredRelatives(input: LayoutProjection, graph: FamilyGraph, blocks: ReadonlyMap<string, LabelBlock>,
  directLine?: ReadonlySet<string>, options?: RelativeLayoutOptions): Omit<TreeLayout, 'nodes'> & { nodes: RelativeNode[] } {
  // An explicitly opened descendant branch gets its own row. Keep the
  // existing pedigree together below it instead of pushing a couple apart.
  const appearances = input.appearances.map(node => ({ ...node }))
  const lateralScale = options?.lateralScale ?? .8
  const cardScale = (node: RelativeAppearance) => {
    if (!directLine || node.lane === 'center' || directLine.has(node.personId)) return 1
    return node.spouseOf && options?.separateAncestorColumns ? expandedPartnerScale(graph, node.personId, lateralScale) : lateralScale
  }
  const visualByPerson = new Map(appearances.map(node => [node.personId, node]))
  const allInsertedGroups = (input.childGroups ?? []).filter(group => group.insertRow)
  const childrenByOwner = new Map(allInsertedGroups.map(group => [group.personId, group]))
  const halfDescendants = new Set((input.childGroups ?? []).filter(group => !group.insertRow).flatMap(group => group.addedPersonIds))
  for (const id of halfDescendants) {
    for (const childId of childrenByOwner.get(id)?.addedPersonIds ?? []) halfDescendants.add(childId)
  }
  // Descendants of an opened half-family are positioned locally below that
  // branch; they must not insert a row through the unrelated pedigree.
  const localGroups = new Set(allInsertedGroups.filter(group => halfDescendants.has(group.personId)))
  const insertedGroups = allInsertedGroups.filter(group => !localGroups.has(group))
  const insertedPeople = new Set(allInsertedGroups.flatMap(group => group.addedPersonIds))
  // The projection adds a descendant group after the group that revealed
  // its owner. Each fork has its own horizontal slot throughout the subtree.
  const openedAncestors = new Map<string, SiblingGroup[]>()
  for (const group of insertedGroups) {
    const path = [...openedAncestors.get(group.personId) ?? [], group]
    for (const id of group.addedPersonIds) openedAncestors.set(id, path)
  }
  const baseAppearances = input.appearances.filter(node => !insertedPeople.has(node.personId))
  const baseIds = new Set(baseAppearances.map(node => node.appearanceId))
  const opensBesideCenter = options?.separateAncestorColumns && insertedGroups.some(group =>
    visualByPerson.get(group.personId)!.generation === -1)
  const basePositions = new Map(insertedGroups.length > 1 || opensBesideCenter ? layoutMeasuredRelatives({
    appearances: baseAppearances,
    edges: input.edges.filter(edge => baseIds.has(edge.fromAppearanceId) && baseIds.has(edge.toAppearanceId)),
    siblingGroups: input.siblingGroups?.filter(group => !insertedPeople.has(group.personId)).map(group => ({
      ...group, addedPersonIds: group.addedPersonIds.filter(id => !insertedPeople.has(id)),
    })),
  }, graph, blocks, directLine, options).nodes.map(node => [node.personId, node.x]) : [])
  const placedGroups = new Set<SiblingGroup>()
  for (const group of insertedGroups) {
    if (placedGroups.has(group)) continue
    const row = visualByPerson.get(group.personId)!.generation + 1
    // Share a row only when the groups fit beneath their existing parents.
    const together: SiblingGroup[] = []
    const gap = options?.familyGap ?? (directLine ? 80 : 120)
    const width = (options?.cardWidth ?? 272) * (options?.lateralScale ?? .8)
    const span = (item: SiblingGroup) => item.addedPersonIds.length * width + Math.max(0, item.addedPersonIds.length - 1) * gap
    const overlaps = (a: SiblingGroup, b: SiblingGroup) => {
      // Cousins as well as siblings fit side by side after their branches
      // fork. Keep a parent's own descendants dependent when inserting a row.
      const first = openedAncestors.get(a.personId), second = openedAncestors.get(b.personId)
      if (options?.separateAncestorColumns && a !== b && first && second && first[0] === second[0]
        && !first.includes(b) && !second.includes(a)) return false
      const x = basePositions.get(a.personId), y = basePositions.get(b.personId)
      return x === undefined || y === undefined || Math.abs(x - y) < (span(a) + span(b)) / 2 + gap
    }
    for (const other of insertedGroups) {
      if (placedGroups.has(other) || visualByPerson.get(other.personId)!.generation + 1 !== row) continue
      if (together.some(item => overlaps(item, other))) continue
      together.push(other)
    }
    // Keep a distant branch in place only if its parent stays above the
    // inserted row. Otherwise its children must move down with their parent.
    const independent = [...placedGroups].filter(previous =>
      visualByPerson.get(previous.personId)!.generation < row && together.every(current => !overlaps(previous, current)))
    together.forEach(other => placedGroups.add(other))
    const children = new Set(together.flatMap(other => other.addedPersonIds))
    // A visible spouse accompanies the child when a row is inserted. Without
    // this, opening a nested branch shifts the spouse into a later generation.
    for (const id of [...children]) {
      for (const link of graph.neighbors.get(id) ?? []) {
        if (link.direction === 'spouses' && visualByPerson.get(link.personId)?.generation === visualByPerson.get(id)?.generation) {
          children.add(link.personId)
        }
      }
    }
    const protectedIds = new Set(independent.flatMap(item => item.addedPersonIds))
    for (const id of protectedIds) {
      for (const link of graph.neighbors.get(id) ?? []) {
        if (link.direction === 'spouses' && visualByPerson.get(link.personId)?.generation === visualByPerson.get(id)?.generation) protectedIds.add(link.personId)
      }
      for (const branch of insertedGroups.filter(item => item.personId === id)) {
        for (const childId of branch.addedPersonIds) protectedIds.add(childId)
      }
    }
    const occupants = appearances.filter(node => node.generation === row && !children.has(node.personId) && !protectedIds.has(node.personId))
    if (!occupants.length) continue
    // Cousins can share the center's row when their cards fit next to the
    // existing family. Keep its descendants on the row immediately below.
    if (options?.separateAncestorColumns && occupants.some(node => node.lane === 'center') && occupants.every(node => {
      const x = basePositions.get(node.personId)
      const cardWidth = directLine ? options.cardWidth * cardScale(node) : width
      return x !== undefined && together.every(item => {
        const parentX = basePositions.get(item.personId)
        return parentX !== undefined && Math.abs(x - parentX) >= (span(item) + cardWidth) / 2 + gap
      })
    })) continue
    for (const node of appearances) if (node.generation >= row && !children.has(node.personId) && !protectedIds.has(node.personId)) node.generation++
    for (const id of children) visualByPerson.get(id)!.generation = row
  }
  // When a half-sibling's own children open, the established family of the
  // common parent moves down together. Collect it before changing any ranks.
  const lowered = new Set<string>()
  const branchRows = new Set<number>()
  for (const half of input.childGroups ?? []) {
    if (half.insertRow || !half.addedPersonIds.some(id => allInsertedGroups.some(group => group.personId === id))) continue
    for (const link of graph.neighbors.get(half.personId) ?? []) {
      if (link.direction !== 'children' || !directLine?.has(link.personId) || half.addedPersonIds.includes(link.personId)) continue
      const child = visualByPerson.get(link.personId)
      if (!child || !half.addedPersonIds.some(id => visualByPerson.get(id)?.generation === child.generation)) continue
      lowered.add(child.personId)
      branchRows.add(child.generation)
    }
  }
  for (const id of lowered) {
    const node = visualByPerson.get(id)!
    // The lateral cards belong to their owner's row, including when a spouse
    // joins the lowered branch. Their visible descendants move with them.
    for (const siblings of input.siblingGroups ?? []) {
      if (siblings.personId !== id) continue
      for (const siblingId of siblings.addedPersonIds) {
        if (visualByPerson.get(siblingId)?.generation === node.generation && !halfDescendants.has(siblingId)) {
          lowered.add(siblingId)
        }
      }
    }
    for (const link of graph.neighbors.get(id) ?? []) {
      const relative = visualByPerson.get(link.personId)
      if (!relative) continue
      // A child moves with their parent even when revealed via another marriage.
      if ((link.direction === 'children' && relative.generation > node.generation)
        || (link.direction === 'spouses' && relative.generation === node.generation && !halfDescendants.has(relative.personId))) lowered.add(relative.personId)
    }
  }
  for (const id of lowered) visualByPerson.get(id)!.generation++
  const projection = { ...input, appearances }
  const padding = 28, familyGap = options?.familyGap ?? (directLine ? 80 : 120), spouseGap = options?.spouseGap ?? 24
  const trackSpacing = options?.trackSpacing ?? 16, joinOffset = options?.joinOffset ?? 56, channelOffset = options?.channelOffset ?? 100
  const multiChildStemExtra = options?.multiChildStemExtra ?? 0
  const cardWidth = options?.cardWidth ?? Math.max(272, ...appearances.map(node => blocks.get(node.appearanceId)!.width + 40))
  const cardHeight = options?.cardHeight ?? Math.max(128, ...appearances.map(node => blocks.get(node.appearanceId)!.height + 40))
  const mainHeight = directLine ? cardHeight : Math.max(152, cardHeight * 1.18)
  const sizes = new Map(projection.appearances.map(node => [node.personId, directLine ? {
    width: cardWidth * cardScale(node),
    height: cardHeight * cardScale(node),
  } : {
    width: node.lane === 'relatives' ? cardWidth : cardWidth * 1.16,
    height: node.lane === 'relatives' ? cardHeight : mainHeight,
  }]))
  const byPerson = new Map(projection.appearances.map(node => [node.personId, node]))
  const byAppearance = new Map(projection.appearances.map(node => [node.appearanceId, node]))
  const parentsByChild = new Map<string, RelativeAppearance[]>()
  for (const edge of projection.edges) {
    const from = byAppearance.get(edge.fromAppearanceId)!, to = byAppearance.get(edge.toAppearanceId)!
    if (graph.relationships.get(edge.relationshipId)!.kind !== 'parent-child' || to.generation <= from.generation) continue
    const parents = parentsByChild.get(to.personId) ?? []
    if (!parents.some(parent => parent.personId === from.personId)) parents.push(from)
    parentsByChild.set(to.personId, parents)
  }
  const families = new Map<string, FamilyJoin>()
  const familyByChild = new Map<string, FamilyJoin>()
  for (const [id, parents] of parentsByChild) {
    const parentIds = directLine ? [...new Set(graph.neighbors.get(id)!
      .filter(neighbor => neighbor.direction === 'parents').map(neighbor => neighbor.personId))]
      : parents.map(parent => parent.personId)
    const key = JSON.stringify(parentIds.sort())
    const family = families.get(key) ?? { parents, children: [], track: 0 }
    family.children.push(byPerson.get(id)!)
    families.set(key, family)
    familyByChild.set(id, family)
  }
  if (directLine) for (const edge of projection.edges) {
    if (graph.relationships.get(edge.relationshipId)!.kind !== 'spouse') continue
    const from = byAppearance.get(edge.fromAppearanceId)!, to = byAppearance.get(edge.toAppearanceId)!
    if (from.generation !== to.generation || [...families.values()].some(family => family.parents.length === 2
      && family.parents.some(parent => parent.personId === from.personId)
      && family.parents.some(parent => parent.personId === to.personId))) continue
    families.set(`spouse:${JSON.stringify([from.personId, to.personId].sort())}`,
      { parents: [from, to], children: [], track: 0 })
  }
  const familiesByRow = new Map<number, FamilyJoin[]>()
  for (const family of families.values()) {
    const generation = family.parents[0]!.generation
    familiesByRow.set(generation, [...familiesByRow.get(generation) ?? [], family])
  }
  const rowsWithMultipleChildren = new Set([...familiesByRow].filter(([, row]) => row.some(family => family.children.length > 1)).map(([generation]) => generation))
  // Leave room for separate family buses rather than several crossing lines per child.
  const step = mainHeight + Math.max(options?.minimumRowGap ?? 200,
    ...[...familiesByRow.values()].map(row => row.length * trackSpacing + channelOffset
      + (row.some(family => family.children.length > 1) ? multiChildStemExtra + joinOffset : 0)))
  const groups: Group[] = []
  const groupByPerson = new Map<string, Group>()
  const orderedIds = new Set<string>()
  for (const root of graph.personIds) {
    if (orderedIds.has(root)) continue
    const queue = [root]
    orderedIds.add(root)
    for (let cursor = 0; cursor < queue.length; cursor++) for (const neighbor of graph.neighbors.get(queue[cursor]!)!) {
      if (!orderedIds.has(neighbor.personId)) { orderedIds.add(neighbor.personId); queue.push(neighbor.personId) }
    }
  }
  const stableOrder = new Map([...orderedIds].map((id, index) => [id, index]))
  // Recentring changes emphasis, not the tie-breaking order of family branches.
  const ordered = directLine ? projection.appearances : [...projection.appearances]
    .sort((a, b) => stableOrder.get(a.personId)! - stableOrder.get(b.personId)!)
  for (const node of ordered) {
    if (groupByPerson.has(node.personId)) continue
    const group: Group = { ids: [node.personId], generation: node.generation, x: 0, width: 0 }
    groupByPerson.set(node.personId, group)
    for (let cursor = 0; cursor < group.ids.length; cursor++) {
      for (const neighbor of graph.neighbors.get(group.ids[cursor]!)!) {
        if (neighbor.direction !== 'spouses' || groupByPerson.has(neighbor.personId)
          || byPerson.get(neighbor.personId)?.generation !== group.generation) continue
        group.ids.push(neighbor.personId)
        groupByPerson.set(neighbor.personId, group)
      }
    }
    group.width = group.ids.reduce((sum, id) => sum + sizes.get(id)!.width, 0) + (group.ids.length - 1) * spouseGap
    groups.push(group)
  }
  const couples = groups.map(group => [...group.ids])
  const branchGap = options?.branchGap
  const branchSeparation = branchGap === undefined ? undefined : (() => {
    const parents = new Map(projection.appearances.map(({ personId }) => [personId, graph.neighbors.get(personId)!
      .filter(neighbor => neighbor.direction === 'parents').map(neighbor => neighbor.personId)]))
    const partners = new Map(couples.flatMap(couple => couple.map(id => [id, couple] as const)))
    const coParents = new Map<string, Set<string>>()
    for (const { parents } of families.values()) for (const { personId } of parents) {
      const others = coParents.get(personId) ?? new Set<string>()
      for (const parent of parents) others.add(parent.personId)
      coParents.set(personId, others)
    }
    return (left: string, right: string) => partners.get(left) === partners.get(right)
      || coParents.get(left)?.has(right) || parents.get(left)!.some(parent => parents.get(right)!.includes(parent))
      ? undefined : branchGap
  })()
  const partnerChains: string[][] = []
  if (options?.maleBranchLeft) {
    // A maternal half sibling can lie between a man and his wife. Keeping
    // every couple indivisible would force crossings after fixing M/F order.
    const individualGroups = groups.flatMap(group => {
      partnerChains.push([...group.ids])
      return group.ids.map(id => {
        const individual = { ...group, ids: [id], width: sizes.get(id)!.width }
        groupByPerson.set(id, individual)
        return individual
      })
    })
    groups.splice(0, groups.length, ...individualGroups)
  }
  // A remarried person's partners have separate birth families. Packing the
  // entire chain as one indivisible block traps those ancestry branches on
  // the wrong side. Keep the couple with the largest descendant branch as a
  // block and let the other partners move, retaining the chain's order.
  if (!directLine) for (const group of [...groups]) {
    if (group.ids.length <= 2) continue
    const neighbors = new Map(group.ids.map(id => [id, [...new Set(graph.neighbors.get(id)!
      .filter(neighbor => neighbor.direction === 'spouses' && group.ids.includes(neighbor.personId)).map(neighbor => neighbor.personId))]]))
    const ends = group.ids.filter(id => neighbors.get(id)!.length === 1)
    if (ends.length !== 2 || group.ids.some(id => neighbors.get(id)!.length > 2)) continue
    const chain = [ends[0]!]
    while (chain.length < group.ids.length) {
      const next = neighbors.get(chain.at(-1)!)!.find(id => !chain.includes(id))
      if (!next) break
      chain.push(next)
    }
    if (chain.length !== group.ids.length) continue
    partnerChains.push(chain)
    const pairs = [...families.values()].filter(family => family.parents.length === 2
      && family.parents.every(parent => group.ids.includes(parent.personId)))
    const descendants = (family: FamilyJoin) => {
      const seen = new Set(family.children.map(child => child.personId)), queue = [...seen]
      for (let cursor = 0; cursor < queue.length; cursor++) for (const neighbor of graph.neighbors.get(queue[cursor]!)!) {
        if (neighbor.direction === 'children' && !seen.has(neighbor.personId)) { seen.add(neighbor.personId); queue.push(neighbor.personId) }
      }
      return seen.size
    }
    const pair = pairs.sort((a, b) => descendants(b) - descendants(a))[0]?.parents.map(parent => parent.personId) ?? []
    const units = [chain.filter(id => pair.includes(id)), ...chain.filter(id => !pair.includes(id)).map(id => [id])].filter(ids => ids.length)
    groups.splice(groups.indexOf(group), 1, ...units.map(ids => {
      const unit = { ...group, ids, width: ids.reduce((sum, id) => sum + sizes.get(id)!.width, 0) + (ids.length - 1) * spouseGap }
      ids.forEach(id => groupByPerson.set(id, unit))
      return unit
    }))
  }
  const rows = new Map<number, Group[]>()
  for (const group of groups) rows.set(group.generation, [...rows.get(group.generation) ?? [], group])
  const generations = [...rows.keys()].sort((a, b) => a - b)
  const memberX = (id: string) => {
    const group = groupByPerson.get(id)!
    const index = group.ids.indexOf(id)
    const before = group.ids.slice(0, index).reduce((sum, member) => sum + sizes.get(member)!.width + spouseGap, 0)
    return group.x - group.width / 2 + before + sizes.get(id)!.width / 2
  }
  const pack = (row: Group[], targets: Map<Group, number>, sort = true, separateBranches = false) => {
    if (sort) row.sort((a, b) => targets.get(a)! - targets.get(b)!)
    let right = -Infinity
    for (const [i, group] of row.entries()) {
      const gap = separateBranches && i > 0
        ? branchSeparation?.(row[i - 1]!.ids.at(-1)!, group.ids[0]!) ?? familyGap : familyGap
      group.x = Math.max(targets.get(group)!, right + gap + group.width / 2)
      right = group.x + group.width / 2
    }
    const shift = row.reduce((sum, group) => sum + group.x - targets.get(group)!, 0) / row.length
    for (const group of row) group.x -= shift
  }
  for (const row of rows.values()) {
    let x = 0
    const total = row.reduce((sum, group) => sum + group.width + familyGap, -familyGap)
    for (const group of row) { group.x = x + group.width / 2 - total / 2; x += group.width + familyGap }
  }
  for (let pass = 0; pass < 8; pass++) {
    for (const generation of pass % 2 ? [...generations].reverse() : generations) {
      const row = rows.get(generation)!
      const targets = new Map(row.map(group => {
        const positions: number[] = []
        for (const id of group.ids) for (const neighbor of graph.neighbors.get(id)!) {
          const relative = byPerson.get(neighbor.personId)
          if (relative && relative.generation !== generation) positions.push(memberX(relative.personId))
        }
        return [group, positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : group.x]
      }))
      pack(row, targets)
    }
  }
  // Local swaps minimize crossed family links on both sides of each row.
  // Collapse each couple to one group for scoring so large sibling families
  // do not outweigh several smaller families just because they have more edges.
  const groupIndices = new Map(groups.map((group, index) => [group, index]))
  const parentsByGroup = new Map<Group, Group[]>()
  const childrenByGroup = new Map<Group, Group[]>()
  const indexedLinks = new Set<string>()
  for (const edge of projection.edges) {
    const from = groupByPerson.get(byAppearance.get(edge.fromAppearanceId)!.personId)!
    const to = groupByPerson.get(byAppearance.get(edge.toAppearanceId)!.personId)!
    const key = `${groupIndices.get(from)}/${groupIndices.get(to)}`
    if (to.generation <= from.generation || indexedLinks.has(key)) continue
    indexedLinks.add(key)
    parentsByGroup.set(to, [...parentsByGroup.get(to) ?? [], from])
    childrenByGroup.set(from, [...childrenByGroup.get(from) ?? [], to])
  }
  const order = new Map<Group, number>()
  for (const row of rows.values()) row.forEach((group, index) => order.set(group, index))
  // Swapping neighbors changes only pairs of links incident to both groups.
  const swapCrossingDelta = (left: Group, right: Group) => {
    let delta = 0
    for (const links of [parentsByGroup, childrenByGroup]) {
      for (const a of links.get(left) ?? []) for (const b of links.get(right) ?? []) {
        delta += Math.sign(order.get(b)! - order.get(a)!)
      }
    }
    return delta
  }
  for (let pass = 0; pass < 6; pass++) {
    let changed = false
    for (const generation of generations) {
      const row = rows.get(generation)!
      for (let index = 0; index < row.length - 1; index++) {
        const a = row[index]!, b = row[index + 1]!
        if (swapCrossingDelta(a, b) < 0) {
          order.set(a, index + 1); order.set(b, index)
          row[index] = b; row[index + 1] = a; changed = true
        }
      }
    }
    if (!changed) break
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const generation of pass % 2 ? [...generations].reverse() : generations) {
      const row = rows.get(generation)!
      const targets = new Map(row.map(group => {
        const positions = group.ids.flatMap(id => graph.neighbors.get(id)!
          .filter(neighbor => byPerson.has(neighbor.personId) && byPerson.get(neighbor.personId)!.generation !== generation)
          .map(neighbor => memberX(neighbor.personId)))
        return [group, positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : group.x]
      }))
      pack(row, targets, false)
    }
  }
  {
    // Keep each birth family's children in one horizontal block. Group-only
    // crossing scores otherwise allow an unrelated couple between a child
    // and that child's siblings, creating a bus across the unrelated stems.
    const updateOrder = (row: Group[]) => row.forEach((group, index) => order.set(group, index))
    const splits = (generation: number) => {
      const row = rows.get(generation)!
      let total = 0
      for (const family of familiesByRow.get(generation - 1) ?? []) {
        const children = new Set(family.children.map(child => groupByPerson.get(child.personId)!))
        const slots = [...children].map(child => order.get(child)!)
        const first = Math.min(...slots), last = Math.max(...slots)
        for (let index = first; index <= last; index++) if (!children.has(row[index]!)) total++
      }
      return total
    }
    for (let pass = 0; pass < 12; pass++) {
      let changed = false
      for (const generation of pass % 2 ? [...generations].reverse() : generations) {
        const row = rows.get(generation)!
        const positions = [...row].sort((a, b) => a.x - b.x).map(group => group.x)
        updateOrder(row)
        for (const group of [...row]) {
          const current = row.indexOf(group)
          let best = current, bestSplits = splits(generation)
          let bestCrossings = 0, crossingCount = 0
          row.splice(current, 1)
          for (let index = current - 1; index >= 0; index--) crossingCount += swapCrossingDelta(row[index]!, group)
          for (let slot = 0; slot <= row.length; slot++) {
            row.splice(slot, 0, group); updateOrder(row)
            const splitCount = splits(generation)
            if (splitCount < bestSplits || (splitCount === bestSplits && crossingCount < bestCrossings)) {
              best = slot; bestSplits = splitCount; bestCrossings = crossingCount
            }
            row.splice(slot, 1)
            if (slot < row.length) crossingCount += swapCrossingDelta(group, row[slot]!)
          }
          row.splice(best, 0, group); updateOrder(row)
          if (best !== current) changed = true
        }
        pack(row, new Map(row.map((group, index) => [group, positions[index]!])), false)
      }
      if (!changed) break
    }
  }
  // A couple is one group during row ordering, but its members still have
  // separate birth families. Face those families in the same left/right order
  // instead of retaining the arbitrary traversal order of the spouses.
  // Work from older to younger rows so each parent position is already final.
  for (const generation of generations) for (const group of rows.get(generation)!) {
    const targets = new Map(group.ids.map(id => {
      const parents = graph.neighbors.get(id)!.filter(neighbor => neighbor.direction === 'parents'
        && byPerson.get(neighbor.personId)?.generation === generation - 1)
      return [id, parents.length ? parents.reduce((sum, parent) => sum + memberX(parent.personId), 0) / parents.length : group.x]
    }))
    group.ids.sort((a, b) => targets.get(a)! - targets.get(b)!)
    // A shared partner belongs between their spouses when the birth-family
    // order permits it. Otherwise a marriage bar runs past another partner's
    // stem and the two child families begin from the same part of that bar.
    const partners = group.ids.flatMap(id => graph.neighbors.get(id)!
      .filter(neighbor => neighbor.direction === 'spouses' && group.ids.includes(neighbor.personId))
      .map(neighbor => [id, neighbor.personId] as const))
    const span = () => partners.reduce((sum, [a, b]) => sum + Math.abs(group.ids.indexOf(a) - group.ids.indexOf(b)), 0)
    const hasParents = (id: string) => parentsByChild.has(id)
    for (let pass = 0; pass < group.ids.length; pass++) {
      let changed = false
      for (let index = 0; index < group.ids.length - 1; index++) {
        const a = group.ids[index]!, b = group.ids[index + 1]!
        if (hasParents(a) && hasParents(b) && targets.get(a)! < targets.get(b)!) continue
        const before = span()
        group.ids[index] = b; group.ids[index + 1] = a
        if (span() < before) changed = true
        else { group.ids[index] = a; group.ids[index + 1] = b }
      }
      if (!changed) break
    }
    if (group.ids.length < 3) continue
    // The children of different marriages must follow the left/right order
    // of those marriages too. Group-only row scoring cannot distinguish them
    // because both families have the same shared spouse component.
    const childTargets = new Map<Group, number[]>()
    for (const family of familiesByRow.get(generation) ?? []) {
      if (!family.parents.every(parent => groupByPerson.get(parent.personId) === group)) continue
      const target = family.parents.reduce((sum, parent) => sum + memberX(parent.personId), 0) / family.parents.length
      for (const child of family.children) {
        const childGroup = groupByPerson.get(child.personId)!
        childTargets.set(childGroup, [...childTargets.get(childGroup) ?? [], target])
      }
    }
    const nextRow = rows.get(generation + 1)
    if (!nextRow || childTargets.size < 2) continue
    const slots = nextRow.flatMap((childGroup, index) => childTargets.has(childGroup) ? [index] : [])
    const positions = new Map(nextRow.map(childGroup => [childGroup, childGroup.x]))
    const meanTargets = new Map([...childTargets].map(([childGroup, xs]) => [childGroup, xs.reduce((sum, x) => sum + x, 0) / xs.length]))
    const children = slots.map(index => nextRow[index]!).sort((a, b) => {
      return meanTargets.get(a)! - meanTargets.get(b)!
    })
    if (slots.every((index, childIndex) => nextRow[index] === children[childIndex])) continue
    slots.forEach((index, childIndex) => {
      positions.set(children[childIndex]!, nextRow[index]!.x)
    })
    slots.forEach((index, childIndex) => { nextRow[index] = children[childIndex]! })
    pack(nextRow, positions, false)
  }
  {
    const endpoints = [...families.values()].map(family => ({
      parents: family.parents.map(parent => parent.personId), children: family.children.map(child => child.personId),
    }))
    const orderedPairs: [string, string][] = options?.maleBranchLeft ? [...families.values()].flatMap(family => {
      const men = family.parents.filter(parent => graph.sexByPerson.get(parent.personId) === 'M')
      const women = family.parents.filter(parent => graph.sexByPerson.get(parent.personId) === 'F')
      return men.flatMap(man => women.map(woman => [man.personId, woman.personId] as [string, string]))
    }) : []
    for (const group of projection.siblingGroups ?? []) {
      const sex = graph.sexByPerson.get(group.personId)
      if (options?.femaleSiblingsRight && sex === 'F') {
        for (const id of group.addedPersonIds) orderedPairs.push([group.personId, id])
      } else if (options?.maleSiblingsLeft && sex === 'M') {
        for (const id of group.addedPersonIds) orderedPairs.push([id, group.personId])
      }
    }
    if (options?.maleBranchLeft) {
      const compareBranches = ancestorBranchOrder(graph, projection.appearances)
      for (const row of rows.values()) row.sort((a, b) => compareBranches(a.ids[0]!, b.ids[0]!))
    }
    const key = directLine
      ? JSON.stringify(['portrait', [...rows].map(([generation, row]) => [generation, row.map(group => group.ids)]),
        endpoints, options?.maleBranchLeft === true, partnerChains, orderedPairs])
      : JSON.stringify([generations.map(generation => rows.get(generation)!.map(group => [...group.ids].sort())
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))), endpoints, partnerChains, orderedPairs])
    const cache = familyOrderCache.get(graph) ?? new Map<string, string[][][]>()
    // Topology stays the same when a different center changes card sizes.
    // Reuse its order rather than repeating the crossing search on navigation.
    // Portrait search depends on the initial order too; its key preserves it.
    const cached = cache.get(key)
    if (cached) generations.forEach((generation, index) => rows.set(generation, cached[index]!.map(ids => {
      const group = groupByPerson.get(ids[0]!)!
      group.ids = [...ids]
      return group
    })))
    else {
      orderVerticalFamilies(rows, endpoints, !directLine || options?.maleBranchLeft === true, partnerChains, orderedPairs)
      if (cache.size >= 128) cache.delete(cache.keys().next().value!)
      cache.set(key, generations.map(generation => rows.get(generation)!.map(group => [...group.ids])))
      familyOrderCache.set(graph, cache)
    }
    // Leaf siblings can mirror with their family without losing their nearest
    // neighbor beside the one expanded branch (for example Ivan and Vasyl).
    if (!directLine) for (const family of families.values()) {
      const generation = family.children[0]?.generation, row = generation === undefined ? undefined : rows.get(generation)
      if (!row) continue
      const children = new Set(family.children.map(child => groupByPerson.get(child.personId)!))
      const leaf = (group: Group) => group.ids.length === 1 && ![...families.values()]
        .some(other => other.parents.some(parent => parent.personId === group.ids[0]))
      const anchors = [...children].filter(group => !leaf(group))
      if (anchors.length !== 1) continue
      const anchor = row.indexOf(anchors[0]!)
      const slots = row.flatMap((group, index) => children.has(group) && leaf(group) ? [index] : [])
        .sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor))
      const siblings = slots.map(slot => row[slot]!).sort((a, b) => stableOrder.get(a.ids[0]!)! - stableOrder.get(b.ids[0]!)!)
      slots.forEach((slot, index) => { row[slot] = siblings[index]! })
    }
    for (const row of rows.values()) pack(row, new Map(row.map(group => [group, group.x])), false, true)
  }
  const minX = Math.min(...projection.appearances.map(node => memberX(node.personId) - sizes.get(node.personId)!.width / 2))
  const minGeneration = generations[0]!
  const nodes = projection.appearances.map((node): RelativeNode => {
    const block = blocks.get(node.appearanceId)!
    const scale = cardScale(node)
    return { ...node,
      x: memberX(node.personId) - minX + padding,
      y: (directLine && !options?.alignCardTops ? mainHeight : sizes.get(node.personId)!.height) / 2,
      ...sizes.get(node.personId)!,
      text: { width: block.width * scale, height: block.height * scale,
        lines: block.lines.map(line => ({ ...line, y: line.y * scale, fontSize: line.fontSize * scale })) },
    }
  })
  const centeringFamilies = [...families.values()].filter(family => family.children.length > 0).map(family => ({
    parents: family.parents.map(parent => parent.personId), children: family.children.map(child => child.personId),
  }))
  // Prefer compact leaf siblings; conflicting family constraints can still
  // use the existing centered layout without forcing a different row order.
  const centeredCouples = directLine && !options?.maleBranchLeft ? groups.map(group => group.ids) : couples
  const centerParents = () => centerFamilyParents(nodes, centeringFamilies, centeredCouples, familyGap, spouseGap,
    { compactLeafSiblings: true, reflowCouples: !directLine, branchSeparation })
    || (!directLine && centerFamilyParents(nodes, centeringFamilies, centeredCouples, familyGap, spouseGap, { reflowCouples: true }))
  let centered = centerParents()
  if (!centered && options?.separateFamilyBands) {
    const trial = nodes.map(node => ({ ...node }))
    const orderWithinFamilies = (projection.siblingGroups ?? []).map(group => [group.personId, ...group.addedPersonIds])
    const compactPairs = centeredCouples.filter(pair => pair.length === 2 && pair.some(id => !familyByChild.has(id)))
    // Over-relaxation separates dense rows within the iteration budget while
    // each move stays in the nullspace of the family-centering equations.
    const settings = { branchSeparation, compactPairs, compactLeafSiblings: true, relaxation: 1.65 }
    if (centerFamilyParents(trial, centeringFamilies, centeredCouples, familyGap, spouseGap, { ...settings, orderWithinFamilies })) {
      // A spouse with no visible birth family can take the slot beside their
      // partner. An unrelated card in that gap would cut the marriage bar.
      const trialById = new Map(trial.map(node => [node.personId, node]))
      for (const pair of compactPairs) {
        const spouse = trialById.get(pair.find(id => !familyByChild.has(id))!)!
        const partner = trialById.get(pair.find(id => id !== spouse.personId)!)!
        const direction = Math.sign(spouse.x - partner.x)
        let space = Math.abs(spouse.x - partner.x)
        for (const node of trial) {
          const distance = direction * (node.x - partner.x)
          if (node !== spouse && node.generation === partner.generation && distance > 0) space = Math.min(space, distance / 2)
        }
        spouse.x = partner.x + direction * space
      }
      const packingGroups = centeredCouples.flatMap(group => compactPairs.includes(group) ? [group] : group.map(id => [id]))
      centered = centerFamilyParents(trial, centeringFamilies, packingGroups, familyGap, spouseGap, settings)
        || centerFamilyParents(trial, centeringFamilies, packingGroups, familyGap, spouseGap, { ...settings, compactLeafSiblings: false })
      if (centered) nodes.forEach((node, i) => { node.x = trial[i]!.x })
    }
  }
  const fullFamilyCentered = centered && options?.separateFamilyBands
  if (!centered && options?.maleBranchLeft && directLine && projection.siblingGroups?.length) {
    // Half siblings from another marriage can make simultaneous centering
    // impossible. Keep the direct ancestry above its child; lateral families
    // may use an offset bus instead of displacing the whole parent branch.
    const mainFamilies = centeringFamilies.map(family => ({
      parents: family.parents.filter(id => directLine.has(id)),
      children: family.children.filter(id => directLine.has(id)),
    })).filter(family => family.parents.length && family.children.length)
    centered = centerFamilyParents(nodes, mainFamilies, centeredCouples, familyGap, spouseGap, { branchSeparation })
  }
  if (!centered && !directLine) {
    // Reordering a shared spouse's children can reverse the next descendant
    // row. Repair that order before retrying exact centering and separation.
    for (const generation of generations.slice(1)) {
      const row = rows.get(generation)!
      const parentXs = new Map(row.map(group => [group, group.ids.flatMap(id => parentsByChild.get(id) ?? [])
        .map(parent => memberX(parent.personId))]))
      const cost = (left: Group, right: Group) => parentXs.get(left)!.reduce((sum, a) => sum + parentXs.get(right)!.filter(b => a > b).length, 0)
      for (let pass = 0; pass < row.length; pass++) {
        let changed = false
        for (let i = 0; i < row.length - 1; i++) {
          const left = row[i]!, right = row[i + 1]!
          if (cost(right, left) >= cost(left, right)) continue
          row[i] = right; row[i + 1] = left; changed = true
        }
        if (!changed) break
      }
      pack(row, new Map(row.map(group => [group, group.x])), false)
    }
    for (const node of nodes) node.x = memberX(node.personId)
    centered = centerParents()
  }
  if (!centered && directLine) {
    // Half siblings can prevent every birth family from being centered in the
    // chosen crossing-free order. Still enforce straight single-parent chains:
    // their sole child supplies a feasible alignment without reordering cards.
    const childrenByParent = new Map<string, Set<string>>()
    for (const family of centeringFamilies) for (const parent of family.parents) {
      const children = childrenByParent.get(parent) ?? new Set<string>()
      family.children.forEach(child => children.add(child))
      childrenByParent.set(parent, children)
    }
    const straightFamilies = centeringFamilies.filter(family => family.parents.length === 1
      && family.children.length === 1 && childrenByParent.get(family.parents[0]!)!.size === 1)
    if (straightFamilies.length) centerFamilyParents(nodes, straightFamilies, groups.map(group => group.ids), familyGap, spouseGap, { branchSeparation })
  }
  if (!fullFamilyCentered && (options?.femaleSiblingsRight || options?.maleSiblingsLeft)) {
    // Conflicting half-sibling families can fall back to centering only the
    // main ancestry. That leaves the initial barycentric spacing on leaf
    // siblings, which grows when an older sibling branch is expanded.
    // Close that unused space without moving ancestry, couples or other rows.
    const anchored = new Set([
      ...centeringFamilies.flatMap(family => family.parents),
      ...couples.filter(couple => couple.length > 1).flat(),
      ...(projection.siblingGroups?.map(group => group.personId) ?? []),
    ])
    for (const group of projection.siblingGroups ?? []) {
      const owner = nodes.find(node => node.personId === group.personId)!
      const sex = graph.sexByPerson.get(owner.personId)
      const direction = options.maleSiblingsLeft && sex === 'M' ? -1
        : options.femaleSiblingsRight && sex === 'F' ? 1 : 0
      if (!direction) continue
      const added = new Set(group.addedPersonIds)
      const row = nodes.filter(node => node.generation === owner.generation).sort((a, b) => a.x - b.x)
      let neighbor = owner
      for (let slot = row.indexOf(owner) + direction; slot >= 0 && slot < row.length; slot += direction) {
        const sibling = row[slot]!
        if (!added.has(sibling.personId) || anchored.has(sibling.personId)) break
        const gap = branchSeparation?.(neighbor.personId, sibling.personId) ?? familyGap
        const target = neighbor.x + direction * ((neighbor.width + sibling.width) / 2 + gap)
        sibling.x = direction < 0 ? Math.max(sibling.x, target) : Math.min(sibling.x, target)
        neighbor = sibling
      }
    }
  }
  // Place each lower branch as a row centered on its parent. Make room in
  // the child generation before computing connector ports and export bounds.
  const byPersonId = new Map(nodes.map(node => [node.personId, node]))
  // In the all-relatives view, an opened half-family should fit beside
  // its visible parent without influencing the rest of the pedigree.
  const halfBranches = new Set(options?.separateAncestorColumns
    ? (input.childGroups ?? []).filter(group => !group.insertRow) : [])
  const halfBranchIds = new Set([...halfBranches].flatMap(group =>
    [...group.addedPersonIds, ...group.addedOtherParentIds ?? []]))
  const pendingCards = new Set(halfBranchIds)
  const insertedIds = new Set([
    // A co-parent revealed with the children is positioned beside their
    // partner below. Including them in the base layout spreads siblings apart.
    ...allInsertedGroups.flatMap(group => [...group.addedPersonIds, ...group.addedOtherParentIds ?? []]),
    ...halfBranchIds,
  ])
  if (insertedIds.size) {
    // Lay out the established pedigree before making space for new cards.
    let changed = true
    while (changed) {
      changed = false
      for (const group of [...input.siblingGroups ?? [], ...input.childGroups ?? []]) {
        if (!insertedIds.has(group.personId)) continue
        for (const id of [...group.addedPersonIds, ...group.addedOtherParentIds ?? []]) {
          if (!insertedIds.has(id)) { insertedIds.add(id); changed = true }
        }
      }
    }
    const baseAppearances = input.appearances.filter(node => !insertedIds.has(node.personId))
    const baseIds = new Set(baseAppearances.map(node => node.appearanceId))
    const base = layoutMeasuredRelatives({ appearances: baseAppearances,
      edges: input.edges.filter(edge => baseIds.has(edge.fromAppearanceId) && baseIds.has(edge.toAppearanceId)),
      siblingGroups: input.siblingGroups?.filter(group => !insertedIds.has(group.personId)),
      childGroups: input.childGroups?.filter(group => !group.insertRow && !halfBranches.has(group) && !insertedIds.has(group.personId)),
    }, graph, blocks, directLine, options)
    for (const node of base.nodes) byPersonId.get(node.personId)!.x = node.x
  }
  const childGroups = [...projection.childGroups ?? []].map(group => {
    const partners = group.addedOtherParentIds ?? []
    if (!options?.separateAncestorColumns || partners.length < 2) return group
    const side = expandedPartnerSide(graph, group.personId)
    const rank = (child: string) => {
      const parents = graph.neighbors.get(child) ?? []
      const index = partners.findIndex(id => parents.some(link => link.direction === 'parents' && link.personId === id))
      return index < 0 ? partners.length : side < 0 ? partners.length - 1 - index : index
    }
    return { ...group, addedPersonIds: [...group.addedPersonIds].sort((a, b) => rank(a) - rank(b)) }
  }).sort((a, b) =>
    byPersonId.get(a.personId)!.generation - byPersonId.get(b.personId)!.generation)
  // Measure from the leaves up. A child's slot includes the spouse and
  // descendants that will open with it, with their actual card widths.
  const footprints = new Map<string, { left: number; right: number }>()
  const cardFootprint = (id: string) => ({
    left: byPersonId.get(id)!.width / 2, right: byPersonId.get(id)!.width / 2,
  })
  const footprint = (id: string) => footprints.get(id) ?? cardFootprint(id)
  const childSlot = options?.separateAncestorColumns ? footprint : cardFootprint
  const visible = new Set(byPersonId.keys())
  const slotsFor = (group: SiblingGroup) => options?.separateAncestorColumns && group.insertRow
    ? childRowSlots(group.addedPersonIds, graph, visible, childSlot,
      id => cardWidth * expandedPartnerScale(graph, id, lateralScale) + spouseGap, familyGap)
    : { slots: group.addedPersonIds.map(childSlot), reservedWidth: 0 }
  const focus = nodes.find(node => node.lane === 'center')!
  const childRow = (group: SiblingGroup) => {
    const { slots, reservedWidth } = slotsFor(group)
    const span = slots.reduce((sum, slot) => sum + slot.left + slot.right, (slots.length - 1) * familyGap)
    const offset = !group.addedOtherParentIds?.length && byPersonId.get(group.personId)!.x < focus.x ? -reservedWidth / 2 : 0
    return { slots, span, offset }
  }
  const partnerOffsets = new Map<string, number>()
  if (options?.separateAncestorColumns) for (const partner of nodes) {
    if (!partner.spouseOf || childrenByOwner.has(partner.spouseOf)
      || !insertedPeople.has(partner.spouseOf)) continue
    const owner = byPersonId.get(partner.spouseOf)!
    const side = expandedPartnerSide(graph, owner.personId)
    const outer = owner.width / 2 + spouseGap + partner.width
      + husbandSiblingPadding(graph, partner.personId, familyGap)
    footprints.set(owner.personId, { left: side < 0 ? outer : owner.width / 2,
      right: side > 0 ? outer : owner.width / 2 })
    pendingCards.add(partner.personId)
  }
  for (const group of [...childGroups].reverse()) {
    if (!group.insertRow) continue
    const parent = byPersonId.get(group.personId)!
    let left = parent.width / 2, right = left, center = 0
    if (options?.separateAncestorColumns) {
      for (const id of group.addedPersonIds) pendingCards.add(id)
      if (group.addedOtherParentIds?.length) {
        const side = expandedPartnerSide(graph, parent.personId)
        let edge = parent.width / 2
        for (const id of group.addedOtherParentIds) {
          const partner = byPersonId.get(id)!
          const offset = side * (edge + spouseGap + partner.width / 2)
          edge += spouseGap + partner.width
          pendingCards.add(id)
          const outerPadding = partner.spouseOf ? husbandSiblingPadding(graph, id, familyGap) : 0
          left = Math.max(left, partner.width / 2 - offset + (side < 0 ? outerPadding : 0))
          right = Math.max(right, partner.width / 2 + offset + (side > 0 ? outerPadding : 0))
          if (group.addedOtherParentIds.length === 1) center = offset / 2
        }
        partnerOffsets.set(parent.personId, center * 2)
      }
    }
    const { span, offset } = childRow(group)
    const halfSpan = span / 2
    center += offset
    footprints.set(parent.personId, { left: Math.max(left, halfSpan - center), right: Math.max(right, halfSpan + center) })
  }
  // Carry the opening through the pedigree before routing any connections.
  // A family entirely on one side translates as a unit. Shared ancestors
  // follow the midpoint of their children's span, keeping the join centered.
  const shiftBranches = (sibling: RelativeNode, side: number, shift: number) => {
    const offsets = new Map<string, number>()
    const childrenByParent = new Map<string, string[]>()
    for (const [child, parents] of parentsByChild) for (const parent of parents) {
      const children = childrenByParent.get(parent.personId) ?? []
      children.push(child)
      childrenByParent.set(parent.personId, children)
    }
    const applyRow = (generation: number) => {
      const older = generation < sibling.generation
      const row = couples.filter(ids => byPersonId.get(ids[0]!)!.generation === generation).map(ids => {
        const cards = ids.map(id => byPersonId.get(id)!)
        const placed = cards.filter(card => !pendingCards.has(card.personId))
        const anchors = placed.length ? placed : cards
        const x = anchors.reduce((sum, card) => sum + card.x, 0) / anchors.length
        const relatives = ids.flatMap(id => older ? childrenByParent.get(id) ?? []
          : (parentsByChild.get(id) ?? []).map(parent => parent.personId))
        const known = relatives.filter(id => offsets.has(id))
        let amount = side * (x - sibling.x) >= 0 ? shift : 0
        if (known.length) {
          if (older) {
            const xs = known.map(id => side * byPersonId.get(id)!.x)
            const moved = xs.map((v, i) => v + offsets.get(known[i]!)!)
            amount = (Math.min(...moved) + Math.max(...moved) - Math.min(...xs) - Math.max(...xs)) / 2
          } else {
            // Keep a couple that bridges both sides with the inner family.
            amount = Math.min(...known.map(id => offsets.get(id)!))
          }
        }
        return { cards, x, amount }
      }).sort((a, b) => side * (a.x - b.x))
      let previous = 0
      for (const group of row) {
        previous = Math.max(previous, group.amount)
        for (const card of group.cards) offsets.set(card.personId, previous)
      }
    }
    applyRow(sibling.generation)
    for (const generation of generations.filter(g => g < sibling.generation).reverse()) applyRow(generation)
    for (const generation of generations.filter(g => g > sibling.generation)) applyRow(generation)
    for (const node of nodes) node.x += side * offsets.get(node.personId)!
  }
  // Reserve horizontal space for each sibling's children before centering
  // their cards. Work outwards from the sibling who opened the side branch.
  // The camera anchors the clicked card, so the existing family moves aside.
  for (const siblings of projection.siblingGroups ?? []) {
    const owner = byPersonId.get(siblings.personId)!
    const ownerChildren = (graph.neighbors.get(owner.personId) ?? [])
      .filter(link => link.direction === 'children')
      .flatMap(link => byPersonId.get(link.personId) ?? [])
    for (const side of [-1, 1]) {
      const outward = siblings.addedPersonIds.map(id => byPersonId.get(id)!)
        .filter(node => side * (node.x - owner.x) > 0)
        .sort((a, b) => side * (a.x - b.x))
      const inner = side < 0 ? 'right' : 'left', outer = side < 0 ? 'left' : 'right'
      let edge = Math.max(side * owner.x + footprint(owner.personId)[outer],
        ...ownerChildren.filter(child => !insertedIds.has(child.personId)).map(child => side * child.x + child.width / 2))
      for (const sibling of outward) {
        const span = footprint(sibling.personId)
        if (footprints.has(sibling.personId)) {
          const shift = edge + familyGap - (side * sibling.x - span[inner])
          if (shift > 0) shiftBranches(sibling, side, shift)
        }
        edge = Math.max(edge, side * sibling.x + span[outer])
      }
    }
  }
  // Move only neighbors whose spacing is consumed by the inserted cards.
  const outsideSpouse = (spouse: RelativeNode, next?: RelativeNode) => {
    if (!spouse.spouseOf || !next) return 0
    const padding = husbandSiblingPadding(graph, spouse.personId, familyGap)
    return padding && siblingPersonIds(graph, spouse.spouseOf).includes(next.personId) ? padding : 0
  }
  const makeRoom = (row: RelativeNode[], direction: number, edge: number) => {
    let originalEdge = -Infinity
    for (const node of row) {
      const start = direction * node.x - node.width / 2
      const gap = Math.min(familyGap, Math.max(0, start - originalEdge))
      const nearest = edge + gap
      if (start >= nearest) break
      originalEdge = start + node.width
      node.x += direction * (nearest - start)
      edge = nearest + node.width
    }
  }
  for (const group of childGroups) {
    const parent = byPersonId.get(group.personId)!
    const localHalfBranch = halfBranches.has(group)
    const otherParents = group.addedOtherParentIds ?? []
    const partnerOffset = partnerOffsets.get(group.personId)
    if ((localHalfBranch || partnerOffset !== undefined) && otherParents.length) {
      const side = expandedPartnerSide(graph, parent.personId)
      const row = nodes.filter(node => node.generation === parent.generation && side * (node.x - parent.x) > 0
        && !pendingCards.has(node.personId)).sort((a, b) => side * (a.x - b.x))
      let edge = side * parent.x + parent.width / 2
      for (const id of otherParents) {
        const otherParent = byPersonId.get(id)!
        pendingCards.delete(id)
        otherParent.x = side * (edge + spouseGap + otherParent.width / 2)
        edge = side * otherParent.x + otherParent.width / 2
      }
      const outerPartner = byPersonId.get(otherParents.at(-1)!)!
      makeRoom(row, side, edge + outsideSpouse(outerPartner, row[0]))
    }
    const children = group.addedPersonIds.map(id => byPersonId.get(id)!)
    const { span, offset, slots } = childRow(group)
    const center = parent.x + (partnerOffset ?? 0) / 2 + offset
    let left = center - span / 2
    for (const [index, child] of children.entries()) {
      pendingCards.delete(child.personId)
      const slot = slots[index]!
      child.x = left + slot.left
      left += slot.left + slot.right + familyGap
    }
    if (options?.separateAncestorColumns) for (const child of children) {
      for (const partner of nodes.filter(node => node.spouseOf === child.personId && pendingCards.has(node.personId))) {
        const side = expandedPartnerSide(graph, child.personId)
        partner.x = child.x + side * ((child.width + partner.width) / 2 + spouseGap)
        pendingCards.delete(partner.personId)
      }
    }
    const row = nodes.filter(node => node.generation === children[0]!.generation && !children.includes(node)
      && !children.some(child => node.spouseOf === child.personId)
      && !pendingCards.has(node.personId))
      .sort((a, b) => a.x - b.x)
    for (const direction of [-1, 1]) {
      const neighbors = direction < 0 ? row.filter(node => node.x < center).reverse() : row.filter(node => node.x >= center)
      let edge = center + direction * span / 2
      if (options?.separateAncestorColumns) {
        makeRoom(neighbors, direction, direction * edge)
        continue
      }
      for (const node of neighbors) {
        const nearest = edge + direction * (familyGap + node.width / 2)
        node.x = direction < 0 ? Math.min(node.x, nearest) : Math.max(node.x, nearest)
        edge = node.x + direction * node.width / 2
      }
    }
  }
  if (options?.separateAncestorColumns) {
    for (const group of childGroups) {
      if (halfBranches.has(group) || partnerOffsets.has(group.personId)) continue
      const parent = byPersonId.get(group.personId)!
      const spouses = (graph.neighbors.get(parent.personId) ?? [])
        .filter(link => link.direction === 'spouses')
        .flatMap(link => byPersonId.get(link.personId) ?? [])
        .filter(spouse => spouse.generation === parent.generation && !directLine?.has(spouse.personId)
          && group.addedPersonIds.some(id => (graph.neighbors.get(id) ?? [])
            .some(link => link.direction === 'parents' && link.personId === spouse.personId)))
      if (spouses.length !== 1) continue
      const spouse = spouses[0]!
      const side = expandedPartnerSide(graph, parent.personId)
      spouse.x = parent.x + side * ((parent.width + spouse.width) / 2 + spouseGap)
      const row = nodes.filter(node => node.generation === parent.generation && node !== parent && node !== spouse
        && side * (node.x - parent.x) > 0).sort((a, b) => side * (a.x - b.x))
      let edge = side * spouse.x + spouse.width / 2 + outsideSpouse(spouse, row[0])
      for (const node of row) {
        const nearest = edge + familyGap + node.width / 2
        if (side * node.x < nearest) node.x = side * nearest
        edge = side * node.x + node.width / 2
      }
    }
  }
  if (options?.separateAncestorColumns && directLine) {
    const siblingsByOwner = new Map((projection.siblingGroups ?? []).map(group => [group.personId, group.addedPersonIds]))
    const branchByOwner = new Map<string, string[]>()
    for (const group of childGroups) branchByOwner.set(group.personId, [
      ...branchByOwner.get(group.personId) ?? [], ...group.addedPersonIds, ...group.addedOtherParentIds ?? [],
    ])
    const branch = (root: string) => {
      const result = new Set([root]), queue = [root]
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i]!
        const relatives = [
          ...(graph.neighbors.get(id) ?? []).filter(link => link.direction === 'parents'
            || link.direction === 'spouses' && !directLine.has(id) && !directLine.has(link.personId)
              && byPersonId.get(link.personId)?.generation === byPersonId.get(id)?.generation)
            .map(link => link.personId),
          ...siblingsByOwner.get(id) ?? [], ...branchByOwner.get(id) ?? [],
        ]
        for (const relative of relatives) {
          if (byPersonId.has(relative) && !result.has(relative)) { result.add(relative); queue.push(relative) }
        }
      }
      return result
    }
    const ancestors = nodes.filter(node => directLine.has(node.personId)).sort((a, b) => a.generation - b.generation)
    for (const child of ancestors) {
      const parents = (graph.neighbors.get(child.personId) ?? []).filter(link => link.direction === 'parents'
        && byPersonId.has(link.personId))
      const father = parents.find(link => graph.sexByPerson.get(link.personId) === 'M')
      const mother = parents.find(link => graph.sexByPerson.get(link.personId) === 'F')
      if (!father || !mother) continue
      const leftIds = branch(father.personId), rightIds = branch(mother.personId)
      // A shared ancestor has a single card and stays on the common boundary.
      const shared = [...leftIds].filter(id => rightIds.has(id))
      for (const id of shared) { leftIds.delete(id); rightIds.delete(id) }
      const left = nodes.filter(node => leftIds.has(node.personId))
      const right = nodes.filter(node => rightIds.has(node.personId))
      if (!left.length || !right.length) continue
      const leftEdge = Math.max(...left.filter(node => !halfBranchIds.has(node.personId)).map(node => node.x + node.width / 2))
      const rightEdge = Math.min(...right.filter(node => !halfBranchIds.has(node.personId)).map(node => node.x - node.width / 2))
      const margin = (options.branchGap ?? familyGap * 3) / 2
      const leftShift = Math.max(0, leftEdge - (child.x - margin))
      const rightShift = Math.max(0, child.x + margin - rightEdge)
      for (const node of left) node.x -= leftShift
      for (const node of right) node.x += rightShift
    }
  }
  const centeredLeft = Math.min(...nodes.map(node => node.x - node.width / 2))
  for (const node of nodes) node.x += padding - centeredLeft
  const byId = new Map(nodes.map(node => [node.appearanceId, node]))
  const nodeX = (person: RelativeAppearance) => byId.get(person.appearanceId)!.x
  const branchesByParent = new Map<string, FamilyJoin[]>()
  for (const family of families.values()) for (const parent of family.parents) {
    branchesByParent.set(parent.personId, [...branchesByParent.get(parent.personId) ?? [], family])
  }
  const branchTarget = (family: FamilyJoin) => {
    const endpoints = family.children.length ? family.children : family.parents
    return endpoints.reduce((sum, person) => sum + nodeX(person), 0) / endpoints.length
  }
  for (const [parentId, branches] of branchesByParent) {
    // A spouse's U-shaped join encloses the side facing that spouse. Keep
    // other families' exits outside it so a lateral detour can escape.
    const exitSide = (family: FamilyJoin) => {
      const partners = family.parents.filter(parent => parent.personId !== parentId)
      return partners.length ? partners.reduce((sum, parent) => sum + nodeX(parent), 0) / partners.length
        : byId.get(family.parents.find(parent => parent.personId === parentId)!.appearanceId)!.x
    }
    branches.sort((a, b) => options?.separateAncestorColumns || (options?.maleSiblingsLeft && projection.siblingGroups?.length)
      ? exitSide(a) - exitSide(b) || branchTarget(a) - branchTarget(b)
      : branchTarget(a) - branchTarget(b))
  }
  const familyPort = (parent: RelativeNode, family: FamilyJoin) => {
    if (!directLine) return parent.x
    const branches = branchesByParent.get(parent.personId)!
    const spacing = Math.min(32, (parent.width - 40) / Math.max(1, branches.length - 1))
    const x = parent.x + (branches.indexOf(family) - (branches.length - 1) / 2) * spacing
    // Centered children have fixed entry points. Give an unrelated parent
    // stem its own column if it would lie on one of those entries.
    if (options?.separateFamilyBands) {
      const collision = familiesByRow.get(parent.generation)!.some(other => other !== family
        && other.children.some(child => Math.abs(nodeX(child) - x) < .01))
      if (collision) return x + spacing / 2
    }
    return x
  }
  const preferredAnchor = (family: FamilyJoin) => {
    const parents = family.parents.map(parent => byId.get(parent.appearanceId)!).sort((a, b) => a.x - b.x)
    if (directLine && family.children.length === 1) {
      const childX = nodeX(family.children[0]!)
      // A single child can connect anywhere along the existing parents' bar.
      // Using its own x avoids a short sideways jog below that bar.
      if (childX >= parents[0]!.x - .01 && childX <= parents.at(-1)!.x + .01) return childX
    }
    if (parents.length === 2) {
      const [left, right] = parents as [RelativeNode, RelativeNode]
      const middle = (familyPort(left, family) + familyPort(right, family)) / 2
      if (directLine && family.children.length > 1) {
        // Balance both midpoints while keeping the shared stem inside the
        // middle half of the children's span, even if the bars are offset.
        const children = family.children.map(nodeX)
        const first = Math.min(...children), last = Math.max(...children)
        const childMiddle = (first + last) / 2
        return Math.max((first + childMiddle) / 2, Math.min((last + childMiddle) / 2, (middle + childMiddle) / 2))
      }
      return middle
    }
    return parents.reduce((sum, parent) => sum + familyPort(parent, family), 0) / parents.length
  }
  const anchors = new Map([...families.values()].map(family => [family, preferredAnchor(family)]))
  const anchor = (family: FamilyJoin) => anchors.get(family)!
  for (const row of familiesByRow.values()) {
    if (options?.separateFamilyBands) {
      // A remarried parent's other partner can sit directly under the middle
      // of a marriage bar. Move the descent along the bar, clear of that stem.
      const ports = row.flatMap(family => family.parents.map(parent => ({
        family, x: familyPort(byId.get(parent.appearanceId)!, family),
      })))
      const stems = [...ports, ...row.flatMap(family => family.children.map(child => ({ family, x: nodeX(child) })))]
      for (const family of row) {
        if (family.parents.length < 2 || !family.children.length) continue
        const own = ports.filter(port => port.family === family).map(port => port.x)
        const left = Math.min(...own), right = Math.max(...own), preferred = anchor(family)
        const others = stems.filter(port => port.family !== family && port.x >= left - joinOffset && port.x <= right + joinOffset)
        if (others.some(port => Math.abs(preferred - port.x) < joinOffset)) {
          const clear = others.flatMap(port => [port.x - joinOffset, port.x + joinOffset])
            .filter(x => x >= left && x <= right && others.every(port => Math.abs(x - port.x) >= joinOffset - .01))
            .sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))
          if (clear.length) anchors.set(family, clear[0]!)
        }
        stems.push({ family, x: anchor(family) })
      }
    }
    const span = (family: FamilyJoin) => [anchor(family), ...family.children.map(nodeX)]
    row.sort((a, b) => Math.min(...span(a)) - Math.min(...span(b)))
    const tracks: number[] = []
    for (const family of row) {
      const interval = span(family)
      const left = Math.min(...interval), right = Math.max(...interval)
      const available = tracks.findIndex(end => end < left - 16)
      family.track = available < 0 ? tracks.length : available
      tracks[family.track] = right
    }
    // A higher bus can cut another family's parent stem, while a lower bus
    // can cut its child stems. Order individual families, not shared channels:
    // unrelated families sharing a channel must not prevent two marriages
    // from exchanging their height. The row spacing reserves one per family.
    const intervals = new Map(row.map(family => [family, { left: Math.min(...span(family)), right: Math.max(...span(family)) }]))
    const inside = (x: number, family: FamilyJoin) => x > intervals.get(family)!.left && x < intervals.get(family)!.right
    const crossingCost = new Map(row.map(upper => [upper, new Map(row.map(lower => [lower,
      Number(inside(anchor(lower), upper)) + upper.children.filter(child => inside(nodeX(child), lower)).length]))]))
    const cost = (upper: FamilyJoin, lower: FamilyJoin) => crossingCost.get(upper)!.get(lower)!
    row.sort((a, b) => a.track - b.track)
    for (let pass = 0; pass < row.length; pass++) {
      let changed = false
      for (let index = 0; index < row.length; index++) {
        const family = row[index]!
        let best = index, bestDelta = 0, delta = 0
        for (let target = index - 1; target >= 0; target--) {
          const other = row[target]!
          delta += cost(family, other) - cost(other, family)
          if (delta < bestDelta) { best = target; bestDelta = delta }
        }
        delta = 0
        for (let target = index + 1; target < row.length; target++) {
          const other = row[target]!
          delta += cost(other, family) - cost(family, other)
          if (delta < bestDelta) { best = target; bestDelta = delta }
        }
        if (best !== index) {
          row.splice(index, 1); row.splice(best, 0, family); changed = true
        }
      }
      if (!changed) break
    }
    if (options?.separateFamilyBands) {
      // Keep the crossing order wherever two families share horizontal space.
      // Disjoint families can reuse a band, including both parents' joining bar.
      const placed: { left: number; right: number; track: number }[] = []
      for (const family of row) {
        const xs = [...span(family), ...family.parents.map(parent => familyPort(byId.get(parent.appearanceId)!, family))]
        const left = Math.min(...xs), right = Math.max(...xs)
        family.track = 0
        for (const other of placed) if (left <= other.right + joinOffset && right >= other.left - joinOffset) {
          family.track = Math.max(family.track, other.track + 1)
        }
        placed.push({ left, right, track: family.track })
      }
    } else row.forEach((family, index) => { family.track = index })
  }
  // Reserve a channel below each inserted row for the branches continuing
  // into the original pedigree. The children’s cards and their own bus
  // occupy the space above this channel.
  const insertedRows = new Set((input.childGroups ?? []).filter(group => group.insertRow && !localGroups.has(group))
    .flatMap(group => group.addedPersonIds.map(id => byPersonId.get(id)!.generation)))
  for (const row of branchRows) insertedRows.add(row)
  const rowHeight = (generation: number) => {
    if (!options?.separateFamilyBands) return step
    const tracks = familiesByRow.get(generation) ?? []
    const lastTrack = Math.max(-1, ...tracks.map(family => family.track))
    return mainHeight + Math.max(options.minimumRowGap, lastTrack * trackSpacing + channelOffset + joinOffset)
  }
  // Row insertion reserves space across the pedigree. Once horizontal positions
  // are final, reclaim the free rows beneath each expanded family, parents first.
  const movableGroups = [...childGroups]
  // The center and its siblings can also be displaced by distant expansions.
  // Their original family is present before any child arrow is opened.
  const centerFamily = familyByChild.get(focus.personId)
  if (options?.separateAncestorColumns && centerFamily?.parents.length) {
    movableGroups.push({ personId: centerFamily.parents[0]!.personId,
      addedPersonIds: centerFamily.children.map(child => child.personId) })
  }
  if (options?.separateAncestorColumns) for (const group of movableGroups) {
    const parent = byPersonId.get(group.personId)!
    const children = group.addedPersonIds.map(id => byPersonId.get(id)!)
    if (!children.length || !rows.has(parent.generation + 1)) continue
    const originalGeneration = children[0]!.generation
    if (originalGeneration <= parent.generation + 1 || children.some(child => child.generation !== originalGeneration)) continue
    const family = familyByChild.get(children[0]!.personId)
    const clearance = rowHeight(parent.generation) - mainHeight + (insertedRows.has(parent.generation) ? joinOffset : 0)
    if (!family || clearance <= channelOffset + family.track * trackSpacing
      + (rowsWithMultipleChildren.has(parent.generation) ? multiChildStemExtra : 0) + 8) continue
    const targetGeneration = new Map(children.map(child => [child.personId, parent.generation + 1]))
    // Keep the partner revealed by a child expansion beside that child's parent.
    // Establish the whole movable family before inspecting its links: both
    // parents have a link to the same child, even if only one owns the arrow.
    for (const [id, generation] of targetGeneration) {
      if (id === focus.personId) {
        for (const link of graph.neighbors.get(id) ?? []) {
          if (link.direction === 'spouses' && byPersonId.get(link.personId)?.spouseOf === id) {
            targetGeneration.set(link.personId, generation)
          }
        }
      }
      const branch = childrenByOwner.get(id)
      if (!branch) continue
      for (const partner of branch.addedOtherParentIds ?? []) targetGeneration.set(partner, generation)
      for (const child of branch.addedPersonIds) targetGeneration.set(child, generation + 1)
    }
    const externalParents = new Set([group.personId, ...group.addedOtherParentIds ?? [],
      ...family.parents.map(p => p.personId)])
    const anchored = [...targetGeneration].some(([id, generation]) => (graph.neighbors.get(id) ?? []).some(link => {
      const relative = byPersonId.get(link.personId)
      if (!relative) return false
      const expected = generation + (link.direction === 'parents' ? -1 : link.direction === 'children' ? 1 : 0)
      if (link.direction === 'parents' && externalParents.has(link.personId)) return relative.generation !== expected
      return targetGeneration.get(link.personId) !== expected
    }))
    if (anchored) continue
    const moving = new Set(targetGeneration.keys())
    const targets = [...targetGeneration].map(([id, generation]) => ({ node: byPersonId.get(id)!, generation }))
    if (targets.some(target => !rows.has(target.generation))) continue
    // Include earlier candidates in the occupancy check: two nested families
    // coming from different rows can now share a destination row.
    const occupied = nodes.filter(node => !moving.has(node.personId))
    const blocked = targets.some(({ node, generation }) => {
      if (occupied.some(other => other.generation === generation
        && Math.abs(node.x - other.x) < (node.width + other.width) / 2 + 8)) return true
      occupied.push({ ...node, generation })
      return false
    })
    if (blocked) continue
    for (const { node, generation } of targets) node.generation = generation
    // A child previously drawn above its parent was excluded from the family
    // joins. Restore that local join after positioning the whole branch.
    for (const { node } of targets) if (!familyByChild.has(node.personId)) {
      const parents = (graph.neighbors.get(node.personId) ?? []).filter(link => link.direction === 'parents')
        .flatMap(link => byPerson.get(link.personId) ?? []).filter(item => moving.has(item.personId))
      if (!parents.length) continue
      const local: FamilyJoin = { parents, children: [byPerson.get(node.personId)!], track: 0 }
      familyByChild.set(node.personId, local)
      for (const p of parents) branchesByParent.set(p.personId, [...branchesByParent.get(p.personId) ?? [], local])
      anchors.set(local, preferredAnchor(local))
    }
  }
  // A sibling discovered through a married-in partner can have parents in a
  // distant visible branch. Place the unattached sibling in that birth family.
  if (options?.separateAncestorColumns) for (const group of projection.siblingGroups ?? []) {
    if (!byPersonId.get(group.personId)?.spouseOf) continue
    for (const id of group.addedPersonIds) {
      const child = byPersonId.get(id)!
      const links = graph.neighbors.get(id) ?? []
      if (directLine?.has(id) || links.some(link => link.direction !== 'parents' && byPersonId.has(link.personId))) continue
      const family = familyByChild.get(id)
      if (!family || family.parents.length !== 2) continue
      const parents = family.parents.map(parent => byPersonId.get(parent.personId)!)
      const parentRow = Math.max(...parents.map(parent => parent.generation))
      const middle = (parents[0]!.x + parents[1]!.x) / 2
      const lastRow = child.generation
      let bestDistance = Infinity
      for (const row of generations.filter(row => row > parentRow && row <= lastRow)) {
        const occupied = nodes.filter(node => node !== child && node.generation === row).sort((a, b) => a.x - b.x)
        let left = padding + child.width / 2
        const considerGap = (right: number) => {
          if (left > right) return
          const x = Math.max(left, Math.min(middle, right))
          const distance = Math.abs(x - middle)
          if (distance < bestDistance) {
            bestDistance = distance
            child.x = x
            child.generation = row
          }
        }
        for (const other of occupied) {
          const clearance = (other.width + child.width) / 2 + familyGap
          considerGap(other.x - clearance)
          left = Math.max(left, other.x + clearance)
        }
        considerGap(Infinity)
        if (bestDistance === 0) break
      }
      if (bestDistance < Infinity) anchors.set(family, middle)
    }
  }
  // Branches can vacate an entire row. Keep the routing tracks of each occupied
  // row, but assign pixel coordinates only after the final card positions are known.
  const occupiedRows = new Set(nodes.map(node => node.generation))
  const displayRows = new Map<number, number>(), rowTops = new Map<number, number>()
  let nextRowTop = padding, extraSpace = 0
  for (const generation of generations) {
    if (options?.separateAncestorColumns && !occupiedRows.has(generation)) continue
    const display = options?.separateAncestorColumns ? minGeneration + displayRows.size : generation
    displayRows.set(generation, display)
    rowTops.set(generation, (options?.separateFamilyBands ? nextRowTop : padding + (display - minGeneration) * step) + extraSpace)
    if (insertedRows.has(generation)) extraSpace += joinOffset
    if (options?.separateFamilyBands) nextRowTop += rowHeight(generation)
  }
  for (const node of nodes) node.y += rowTops.get(node.generation)!
  const rowBottom = (node: RelativeNode) => rowTops.get(node.generation)! + mainHeight
  let width = Math.max(...nodes.map(node => node.x + node.width / 2)) + padding
  let height = Math.max(...nodes.map(node => node.y + node.height / 2)) + padding + 52
  let gutterIndex = 0
  const cardRight = width - padding
  const edges = projection.edges.map(edge => {
    const from = byId.get(edge.fromAppearanceId)!, to = byId.get(edge.toAppearanceId)!
    const spouse = graph.relationships.get(edge.relationshipId)!.kind === 'spouse'
    if (spouse && from.generation === to.generation) {
      const startY = from.y + from.height / 2, endY = to.y + to.height / 2, channel = rowBottom(from) + joinOffset
      if (directLine) {
        const family = branchesByParent.get(from.personId)!.find(family => family.parents.length === 2
          && family.parents.some(parent => parent.personId === to.personId))!
        const familyChannel = channel + family.track * trackSpacing
        height = Math.max(height, familyChannel + padding)
        return { ...edge, path: `M${familyPort(from, family)},${startY} V${familyChannel} H${familyPort(to, family)} V${endY}` }
      }
      return { ...edge, path: `M${from.x},${startY} V${channel} H${to.x} V${endY}` }
    }
    if (!spouse && to.generation > from.generation) {
      const startY = from.y + from.height / 2, endY = to.y - to.height / 2
      const family = familyByChild.get(to.personId)!
      const startX = familyPort(from, family)
      const joinX = anchor(family), joinY = rowBottom(from) + joinOffset + (directLine ? family.track * trackSpacing : 0)
      const channel = rowBottom(from) + channelOffset + family.track * trackSpacing
        + (rowsWithMultipleChildren.has(from.generation) ? multiChildStemExtra : 0)
      if (insertedRows.size && displayRows.get(to.generation)! > displayRows.get(from.generation)! + 1) {
        const between = nodes.filter(node => node.generation > from.generation && node.generation < to.generation)
        const blocked = between.map(node => [node.x - node.width / 2 - trackSpacing, node.x + node.width / 2 + trackSpacing] as const)
        const clear = (x: number) => blocked.every(([left, right]) => x <= left || x >= right)
        const trunk = clear(joinX) ? joinX : blocked.flat().filter(clear).sort((a, b) => Math.abs(a - joinX) - Math.abs(b - joinX))[0]!
        const lowerChannel = rowTops.get(to.generation)! - joinOffset - family.track * trackSpacing
        return { ...edge, path: `M${startX},${startY} V${joinY} H${joinX} V${channel} H${trunk} V${lowerChannel} H${to.x} V${endY}` }
      }
      if (Math.abs(joinX - to.x) < .01) {
        return { ...edge, path: `M${startX},${startY} V${joinY} H${to.x} V${endY}` }
      }
      return { ...edge, path: `M${startX},${startY} V${joinY} H${joinX} V${channel} H${to.x} V${endY}` }
    }
    // Source cycles or inconsistent generation constraints stay inspectable.
    const channel = cardRight + 32 + gutterIndex++ * 12
    const startY = rowBottom(from) + 40, endY = rowBottom(to) + 40
    width = Math.max(width, channel + padding)
    height = Math.max(height, startY + padding, endY + padding)
    return { ...edge, path: `M${from.x},${from.y + from.height / 2} V${startY} H${channel} V${endY} H${to.x} V${to.y + to.height / 2}` }
  })
  // Co-located joins must serialize to the same coordinate. Solver roundoff
  // otherwise creates microscopic sideways segments at a shared junction.
  if (!directLine) for (const edge of edges) edge.path = edge.path.replace(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi,
    value => String(Math.round(Number(value) * 1e6) / 1e6))
  if (options?.femaleSiblingsRight || options?.maleSiblingsLeft) {
    const siblingIds = new Set(projection.siblingGroups?.filter(group =>
      (options.femaleSiblingsRight && graph.sexByPerson.get(group.personId) === 'F')
      || (options.maleSiblingsLeft && graph.sexByPerson.get(group.personId) === 'M'))
      .flatMap(group => group.addedPersonIds))
    const routed = routeSiblingDetours(edges, nodes, graph, siblingIds, width, height)
    width = routed.width; height = routed.height
  }
  // Incremental expansions look up the next visible row by its display number.
  for (const node of nodes) node.generation = displayRows.get(node.generation)!
  return { nodes, edges, width, height }
}
