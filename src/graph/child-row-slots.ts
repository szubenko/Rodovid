import type { FamilyGraph } from './projection'

/** Leave room between siblings for a co-parent revealed by the children's arrow.
 * The outer ends of the row already open onto free space. */
export function childRowSlots(ids: readonly string[], graph: FamilyGraph, visible: ReadonlySet<string>,
  card: (id: string) => { left: number; right: number }, partnerSpace: number) {
  let reservedWidth = 0
  const slots = ids.map((id, index) => {
    const slot = card(id)
    const left = graph.sexByPerson.get(id) === 'F'
    if (left ? index === 0 : index === ids.length - 1) return slot
    const links = graph.neighbors.get(id) ?? []
    const partners = new Set(links.filter(link => link.direction === 'spouses' && !visible.has(link.personId))
      .map(link => link.personId))
    const opensPartner = partners.size && links.some(link => link.direction === 'children' && !visible.has(link.personId)
      && graph.neighbors.get(link.personId)?.some(parent => parent.direction === 'parents' && partners.has(parent.personId)))
    if (!opensPartner) return slot
    reservedWidth += partnerSpace
    const side = left ? 'left' : 'right'
    return { ...slot, [side]: slot[side] + partnerSpace }
  })
  return { slots, reservedWidth }
}
