import type { FamilyGraph, Projection, ProjectionOptions } from './projection'
import type { RelativeAppearance } from './relatives-projection'

export type SiblingGroup = { personId: string; addedPersonIds: string[]; insertRow?: boolean; addedOtherParentIds?: string[] }
type VerticalProjection = Omit<Projection, 'appearances'> & {
  familyMode: 'vertical'; appearances: RelativeAppearance[]; siblingGroups: SiblingGroup[]; childGroups: SiblingGroup[]
}
export type VerticalProjectionOptions = ProjectionOptions & {
  includeChildOtherParent?: boolean
  includeCenterSpouses?: boolean
  expandedChildPersonIds?: readonly string[]
  expandedHalfSiblingParentIds?: readonly string[]
  expandedSiblingPersonIds?: readonly string[]; collapsedAncestorPersonIds?: readonly string[]
  collapsedPersonIds?: readonly string[]
}
const token = (id: string) => `${id.length}:${id}`

/** The center and its direct ancestry, independent of depth and open side branches. */
export function ancestorPersonIds(graph: FamilyGraph, center: string): ReadonlySet<string> {
  const ancestors = new Set([center]), queue = [center]
  for (let cursor = 0; cursor < queue.length; cursor++) {
    for (const parent of graph.neighbors.get(queue[cursor]!) ?? []) if (parent.direction === 'parents'
      && !ancestors.has(parent.personId)) {
      ancestors.add(parent.personId)
      queue.push(parent.personId)
    }
  }
  return ancestors
}

/** Siblings share a recorded parent; marriages alone never imply siblinghood. */
export function siblingPersonIds(graph: FamilyGraph, personId: string): string[] {
  const siblings = new Set<string>()
  for (const parent of graph.neighbors.get(personId) ?? []) if (parent.direction === 'parents') {
    for (const child of graph.neighbors.get(parent.personId) ?? []) if (child.direction === 'children'
      && child.personId !== personId) siblings.add(child.personId)
  }
  return [...siblings]
}

export function siblingBranches(graph: FamilyGraph, personId: string) {
  const parentsOf = (id: string) => new Set((graph.neighbors.get(id) ?? [])
    .filter(link => link.direction === 'parents').map(link => link.personId))
  const parents = parentsOf(personId)
  const lateral: string[] = []
  const byParent = new Map<string, string[]>()
  for (const sibling of siblingPersonIds(graph, personId)) {
    const others = parentsOf(sibling)
    const shared = [...parents].filter(id => others.has(id))
    if (shared.length === 1 && parents.size > 1 && others.size > 1) {
      const parent = shared[0]!
      if (!byParent.has(parent)) byParent.set(parent, [])
      byParent.get(parent)!.push(sibling)
    } else lateral.push(sibling)
  }
  return { lateral, byParent }
}

function childrenCoveredBySiblingBranches(graph: FamilyGraph, parentId: string, visible: ReadonlySet<string>): Set<string> {
  const children = (graph.neighbors.get(parentId) ?? [])
    .filter(link => link.direction === 'children').map(link => link.personId)
  return new Set(children.filter(id => visible.has(id)).flatMap(id => {
    const branches = siblingBranches(graph, id)
    return [...branches.lateral, ...branches.byParent.get(parentId) ?? []]
  }))
}

/** Children reachable through sibling or half-sibling controls do not need
 * a second control on their parent. */
export function hiddenChildrenOutsideSiblingBranches(graph: FamilyGraph, parentId: string, visible: ReadonlySet<string>): string[] {
  const children = (graph.neighbors.get(parentId) ?? [])
    .filter(link => link.direction === 'children').map(link => link.personId)
  const covered = childrenCoveredBySiblingBranches(graph, parentId, visible)
  return children.filter(id => !visible.has(id) && !covered.has(id))
}

/** An open arrow belongs to the branch that actually added the cards. */
export function childBranchControls(graph: FamilyGraph, projection: VerticalProjection,
  branches: ReadonlyMap<string, ReturnType<typeof siblingBranches>>, options: VerticalProjectionOptions) {
  const children = new Map<string, boolean>(), halfChildren = new Map<string, boolean>()
  for (const group of projection.childGroups) {
    const controls = group.insertRow ? children : halfChildren
    controls.set(group.personId, true)
  }
  const shown = new Set(projection.appearances.map(node => node.personId))
  const expanded = new Set(options.expandedChildPersonIds), expandedHalf = new Set(options.expandedHalfSiblingParentIds)
  const collapsed = new Set(options.collapsedAppearanceIds), collapsedAncestors = new Set(options.collapsedAncestorPersonIds)
  for (const node of projection.appearances) {
    if (collapsed.has(node.appearanceId)) continue
    if (!expanded.has(node.personId) && hiddenChildrenOutsideSiblingBranches(graph, node.personId, shown).length) {
      children.set(node.personId, false)
    }
    if (collapsedAncestors.has(node.personId)) continue
    for (const [parent, relatives] of branches.get(node.personId)?.byParent ?? []) {
      if (shown.has(parent) && !expandedHalf.has(parent) && relatives.some(id => !shown.has(id))) halfChildren.set(parent, false)
    }
  }
  return { children, halfChildren }
}

/** Start with blood ancestors. Explicit sibling arrows add just those siblings
 * and their shared parents, without automatically revealing partners or descendants. */
export function projectVerticalFamily(graph: FamilyGraph, center: string, options: VerticalProjectionOptions = {}): VerticalProjection {
  if (!graph.personIds.has(center)) throw new Error(`Unknown center: ${center}`)
  const generations = options.generations ?? 3, budget = options.maxAppearances ?? 2000
  if (!Number.isInteger(generations) || generations < 1 || generations > 12) throw new RangeError('Invalid generations')
  if (!Number.isInteger(budget) || budget < 1 || budget > 10000) throw new RangeError('Invalid appearance budget')
  const collapsed = new Set(options.collapsedAppearanceIds)
  const collapsedPeople = new Set(options.collapsedAncestorPersonIds)
  const collapsedPersonIds = new Set(options.collapsedPersonIds)
  const blockedParents = new Set<string>()
  const root: RelativeAppearance = {
    appearanceId: `appearance-${token(center)}`, personId: center, generation: 0, lane: 'center', ring: 0,
    parentAppearanceId: null, relationshipId: null, slotIndex: 0, slotCount: 1, cycle: false, hiddenConnections: [],
  }
  const people = new Map([[center, root]]), queue = [root]
  let truncated = false
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const child = queue[cursor]!
    const parents = graph.neighbors.get(child.personId)!.filter(neighbor => neighbor.direction === 'parents')
    if (collapsed.has(child.appearanceId) || collapsedPeople.has(child.personId)) {
      parents.forEach(parent => blockedParents.add(parent.personId))
      continue
    }
    if (child.ring + 1 >= generations) continue
    for (const [slotIndex, parent] of parents.entries()) {
      if (people.has(parent.personId) || collapsedPersonIds.has(parent.personId)) continue
      if (people.size >= budget) { truncated = true; continue }
      const node: RelativeAppearance = {
        appearanceId: `${child.appearanceId}-parents-${token(parent.relationshipId)}`,
        personId: parent.personId, generation: child.generation - 1, lane: 'parents', ring: child.ring + 1,
        parentAppearanceId: child.appearanceId, relationshipId: parent.relationshipId,
        slotIndex, slotCount: Math.max(2, parents.length), cycle: false, hiddenConnections: [],
      }
      people.set(parent.personId, node)
      queue.push(node)
    }
  }
  // Only reachable expanded cards contribute. Collapsing a branch also hides
  // nested expansions that no other visible branch still needs.
  const expandedSiblings = new Set(options.expandedSiblingPersonIds)
  const halfParents = new Set(options.expandedHalfSiblingParentIds)
  const expandedChildren = new Set(options.expandedChildPersonIds)
  const siblingGroups: SiblingGroup[] = []
  const childGroups: SiblingGroup[] = []
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const owner = queue[cursor]!
    const showSpouses = options.includeCenterSpouses && (owner === root
      || childGroups.some(group => group.insertRow && group.addedPersonIds.includes(owner.personId)))
    // The upper control folds parents; the lateral control owns siblings.
    // Folded parents remain blocked even when this person's siblings open.
    if (collapsed.has(owner.appearanceId)) continue
    const lateralOpen = expandedSiblings.has(owner.personId)
    if (!showSpouses && !lateralOpen && !halfParents.size && !expandedChildren.has(owner.personId)) continue
    const branches = options.expandedHalfSiblingParentIds ? siblingBranches(graph, owner.personId) : undefined
    const lateral = lateralOpen ? branches?.lateral ?? siblingPersonIds(graph, owner.personId) : []
    const groups = [{ ownerId: owner.personId, children: lateral, destination: siblingGroups }]
    for (const [parent, children] of branches?.byParent ?? []) {
      // Expand once from the visible child's family. Newly added children must
      // not reopen the same parent from the opposite side of that family.
      if (people.has(parent) && !collapsedPeople.has(owner.personId) && halfParents.delete(parent)) {
        groups.push({ ownerId: parent, children, destination: childGroups })
      }
    }
    const coveredChildren = childrenCoveredBySiblingBranches(graph, owner.personId, new Set(people.keys()))
    const directChildren = expandedChildren.has(owner.personId)
      ? (graph.neighbors.get(owner.personId) ?? []).filter(link => link.direction === 'children' && !coveredChildren.has(link.personId)).map(link => link.personId) : []
    if (!showSpouses && groups.every(group => !group.children.length) && !directChildren.length) continue
    const add = (id: string, generation: number, lane: RelativeAppearance['lane'], spouseOf?: string) => {
      if (people.has(id) || collapsedPersonIds.has(id)) return
      if (people.size >= budget) { truncated = true; return }
      const node: RelativeAppearance = {
        appearanceId: `appearance-sibling-${token(id)}`, personId: id, generation, lane, ring: Math.abs(generation),
        parentAppearanceId: owner.appearanceId, relationshipId: null, ...(spouseOf ? { spouseOf } : {}),
        slotIndex: 0, slotCount: 1, cycle: false, hiddenConnections: [],
      }
      people.set(id, node)
      queue.push(node)
      return node
    }
    // Even at the depth boundary, the common parent supplies a truthful family line.
    for (const parent of graph.neighbors.get(owner.personId)!) if (parent.direction === 'parents') {
      if (lateral.length && !blockedParents.has(parent.personId)) add(parent.personId, owner.generation - 1, 'parents')
    }
    const addedPartners: string[] = []
    if (options.includeChildOtherParent && directChildren.length) {
      const partners = new Set((graph.neighbors.get(owner.personId) ?? [])
        .filter(link => link.direction === 'spouses').map(link => link.personId))
      for (const child of directChildren) {
        for (const parent of graph.neighbors.get(child) ?? []) {
          if (parent.direction === 'parents' && partners.has(parent.personId)) {
            if (add(parent.personId, owner.generation, 'relatives', owner.personId)) addedPartners.push(parent.personId)
          }
        }
      }
    }
    if (showSpouses) {
      for (const link of graph.neighbors.get(owner.personId) ?? []) {
        if (link.direction === 'spouses') add(link.personId, owner.generation, 'relatives', owner.personId)
      }
    }
    const addedChildren: string[] = []
    for (const id of directChildren) {
      if (people.has(id)) continue
      add(id, owner.generation + 1, 'relatives')
      if (people.has(id)) addedChildren.push(id)
    }
    if (addedChildren.length) childGroups.push({
      personId: owner.personId, addedPersonIds: addedChildren, insertRow: true,
      ...(addedPartners.length ? { addedOtherParentIds: addedPartners } : {}),
    })
    for (const group of groups) {
      const addedPersonIds: string[] = []
      for (const id of group.children) {
        if (people.has(id)) continue
        add(id, owner.generation, 'relatives')
        if (people.has(id)) addedPersonIds.push(id)
      }
      const addedOtherParentIds: string[] = []
      if (options.includeChildOtherParent && group.destination === childGroups && addedPersonIds.length) {
        const parent = people.get(group.ownerId)!
        for (const id of addedPersonIds) for (const link of graph.neighbors.get(id) ?? []) {
          if (link.direction === 'parents' && !people.has(link.personId) && !blockedParents.has(link.personId)) {
            const married = graph.neighbors.get(parent.personId)?.some(other => other.direction === 'spouses' && other.personId === link.personId)
            if (add(link.personId, parent.generation, 'relatives', married ? parent.personId : undefined)) addedOtherParentIds.push(link.personId)
          }
        }
      }
      if (addedPersonIds.length) group.destination.push({
        personId: group.ownerId, addedPersonIds,
        ...(addedOtherParentIds.length ? { addedOtherParentIds } : {}),
      })
    }
  }
  const appearances = [...people.values()].map(node => ({ ...node,
    hiddenConnections: graph.neighbors.get(node.personId)!.filter(neighbor => !people.has(neighbor.personId))
      .map(neighbor => ({ ...neighbor, reason: neighbor.direction !== 'parents' ? 'recenter' as const
        : collapsed.has(node.appearanceId) || collapsedPeople.has(node.personId) ? 'collapsed' as const : truncated ? 'limit' as const : 'depth' as const })),
  }))
  // Keep real links between visible ancestors, including their marriages.
  const edges = [...graph.relationships.values()]
    .filter(relation => people.has(relation.fromPersonId) && people.has(relation.toPersonId))
    .filter(relation => relation.kind !== 'parent-child' || !collapsedPeople.has(relation.toPersonId))
    .map(relation => ({ relationshipId: relation.id,
      fromAppearanceId: people.get(relation.fromPersonId)!.appearanceId,
      toAppearanceId: people.get(relation.toPersonId)!.appearanceId,
    }))
  return { centerPersonId: center, generations, familyMode: 'vertical', appearances, edges, truncated, siblingGroups, childGroups }
}

export function availableVerticalGenerations(graph: FamilyGraph, center: string) {
  return Math.max(1, ...projectVerticalFamily(graph, center, { generations: 12 }).appearances.map(node => node.ring))
}
