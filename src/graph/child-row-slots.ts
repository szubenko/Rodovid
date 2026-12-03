import type { FamilyGraph } from './projection'

/** An expanded partner goes outward from the owner of the branch. */
export function expandedPartnerSide(graph: FamilyGraph, ownerId: string): -1 | 1 {
  return graph.sexByPerson.get(ownerId) === 'M' ? -1 : 1
}

export function expandedPartnerScale(graph: FamilyGraph, partnerId: string, lateralScale: number) {
  return graph.sexByPerson.get(partnerId) === 'M' ? (1 + lateralScale) / 2 : lateralScale
}

export function husbandSiblingPadding(graph: FamilyGraph, partnerId: string, familyGap: number) {
  return graph.sexByPerson.get(partnerId) === 'M' ? familyGap * .35 : 0
}

/** Leave room between siblings for a co-parent revealed by the children's arrow.
 * The outer ends of the row already open onto free space. */
export function childRowSlots(ids: readonly string[], graph: FamilyGraph, visible: ReadonlySet<string>,
  card: (id: string) => { left: number; right: number }, partnerSpace: (id: string) => number, familyGap: number) {
  let reservedWidth = 0
  const slots = ids.map((id, index) => {
    const slot = card(id)
    const left = expandedPartnerSide(graph, id) < 0
    if (left ? index === 0 : index === ids.length - 1) return slot
    const links = graph.neighbors.get(id) ?? []
    const partners = new Set(links.filter(link => link.direction === 'spouses' && !visible.has(link.personId))
      .map(link => link.personId))
    if (!partners.size) return slot
    let space = 0
    for (const child of links) {
      if (child.direction !== 'children' || visible.has(child.personId)) continue
      for (const parent of graph.neighbors.get(child.personId) ?? []) {
        if (parent.direction === 'parents' && partners.has(parent.personId)) {
          space = Math.max(space, partnerSpace(parent.personId) + husbandSiblingPadding(graph, parent.personId, familyGap))
        }
      }
    }
    if (!space) return slot
    reservedWidth += space
    const side = left ? 'left' : 'right'
    return { ...slot, [side]: slot[side] + space }
  })
  return { slots, reservedWidth }
}
