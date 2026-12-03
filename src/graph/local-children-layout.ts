import type { layoutRelatives, RelativeLayoutOptions, RelativeNode } from './relatives-layout-local'
import type { FamilyGraph } from './projection'
import { labelBlock, type TextMeasure } from './text-block'
import { childRowSlots, expandedPartnerScale, expandedPartnerSide, husbandSiblingPadding } from './child-row-slots'
import { siblingPersonIds } from './vertical-projection'

type Layout = ReturnType<typeof layoutRelatives>
type Projection = Parameters<typeof layoutRelatives>[0]
type Box = { left: number; right: number; top: number; bottom: number }

function cardBox(node: RelativeNode): Box {
  return { left: node.x - node.width / 2, right: node.x + node.width / 2,
    top: node.y - node.height / 2, bottom: node.y + node.height / 2 }
}

function intersects(a: Box, b: Box, gap = 8) {
  return a.left <= b.right + gap && b.left <= a.right + gap && a.top <= b.bottom + gap && b.top <= a.bottom + gap
}

// The router emits absolute M/H/V paths, including separate M commands at crossing gaps.
function pathBoxes(path: string): Box[] {
  const boxes: Box[] = []
  let x = 0, y = 0
  for (const match of path.matchAll(/([MHV])([^MHV]+)/g)) {
    const values = match[2]!.trim().split(',').map(Number)
    const nextX = match[1] === 'V' ? x : values[0]!
    const nextY = match[1] === 'H' ? y : values.at(-1)!
    if (match[1] !== 'M') boxes.push({ left: Math.min(x, nextX), right: Math.max(x, nextX),
      top: Math.min(y, nextY), bottom: Math.max(y, nextY) })
    x = nextX
    y = nextY
  }
  return boxes
}

/** Attach a single newly visible family to the existing drawing when its cards and lines fit. */
export function tryLocalChildren(previous: Layout, next: Projection, ownerId: string, graph: FamilyGraph,
  options: RelativeLayoutOptions, labels: ReadonlyMap<string, string>, dates: ReadonlyMap<string, string>, measure: TextMeasure): Layout | undefined {
  const owner = previous.nodes.find(node => node.personId === ownerId)
  const group = next.childGroups?.find(item => item.personId === ownerId && item.insertRow)
  if (!owner || !group) return
  // Opening the next generation of a half-family can displace the main line.
  if (next.childGroups?.some(half => !half.insertRow && half.addedPersonIds.includes(ownerId))) return
  const partners = group.addedOtherParentIds ?? []
  if (partners.length > 1) return
  const old = new Map(previous.nodes.map(node => [node.appearanceId, node]))
  const added = next.appearances.filter(node => !old.has(node.appearanceId))
  const children = group.addedPersonIds
  const expected = new Set([...children, ...partners])
  if (!added.length || added.length !== expected.size || added.some(node => !expected.has(node.personId))
    || next.appearances.length !== old.size + added.length) return

  if (next.appearances.some(node => old.has(node.appearanceId) && old.get(node.appearanceId)!.spouseOf !== node.spouseOf)) return
  const lateralScale = options.lateralScale ?? .8
  const partnerScale = (id: string) => options.separateAncestorColumns ? expandedPartnerScale(graph, id, lateralScale) : lateralScale
  const spouseScale = partners.length ? partnerScale(partners[0]!) : lateralScale
  const width = options.cardWidth * lateralScale
  const partnerSide = expandedPartnerSide(graph, ownerId)
  const partnerX = owner.x + partnerSide * ((owner.width + options.cardWidth * spouseScale) / 2 + options.spouseGap)
  if (partners.length && options.separateAncestorColumns) {
    const padding = husbandSiblingPadding(graph, partners[0]!, options.familyGap)
    if (padding) {
      const siblings = new Set(siblingPersonIds(graph, ownerId))
      const outerEdge = partnerSide * partnerX + options.cardWidth * spouseScale / 2
      if (previous.nodes.some(node => node.generation === owner.generation && siblings.has(node.personId)
        && partnerSide * (node.x - owner.x) > 0
        && partnerSide * node.x - node.width / 2 < outerEdge + options.familyGap + padding - .01)) return
    }
  }
  const center = partners.length ? (owner.x + partnerX) / 2 : owner.x
  const row = previous.nodes.find(node => node.generation === owner.generation + 1)
  const ownerTop = cardBox(owner).top
  const top = row ? cardBox(row).top : ownerTop + options.cardHeight + options.minimumRowGap
  const join = ownerTop + Math.max(owner.height, partners.length ? options.cardHeight * spouseScale : 0) + options.joinOffset
  const bus = join + options.joinOffset
  if (top <= bus + 8) return
  const { slots, reservedWidth } = childRowSlots(children, graph, new Set(next.appearances.map(n => n.personId)),
    () => ({ left: width / 2, right: width / 2 }), id => options.cardWidth * partnerScale(id) + options.spouseGap,
    options.separateAncestorColumns ? options.familyGap : 0)
  const span = slots.reduce((sum, slot) => sum + slot.left + slot.right, (children.length - 1) * options.familyGap)
  // On the left of the pedigree, keep the right end at its unreserved position.
  const focus = previous.nodes.find(node => node.lane === 'center')!
  let left = center - span / 2 - (!partners.length && owner.x < focus.x ? reservedWidth / 2 : 0)
  const childX = new Map(children.map((id, index) => {
    const slot = slots[index]!, x = left + slot.left
    left += slot.left + slot.right + options.familyGap
    return [id, x]
  }))
  const fresh = added.map(node => {
    const partner = partners.includes(node.personId)
    const scale = partner ? spouseScale : lateralScale, height = options.cardHeight * scale
    const x = partner ? partnerX : childX.get(node.personId)!
    const block = labelBlock(labels.get(node.personId) ?? '', dates.get(node.personId) ?? '', 20, 18, measure, 264)
    return { ...node, x, y: (partner ? ownerTop : top) + height / 2, width: options.cardWidth * scale, height,
      generation: owner.generation + (partner ? 0 : 1), text: { width: block.width * scale, height: block.height * scale,
        lines: block.lines.map(line => ({ ...line, y: line.y * scale, fontSize: line.fontSize * scale })) } }
  })
  const boxes = fresh.map(cardBox)
  if (boxes.some(box => box.left < 8 || previous.nodes.some(node => intersects(box, cardBox(node))))) return
  const byId = new Map([...previous.nodes, ...fresh].map(node => [node.appearanceId, node]))
  const priorEdges = new Map(previous.edges.map(edge => [edge.relationshipId, edge]))
  const edges: Layout['edges'] = []
  const newSegments: Box[] = []
  let retained = 0
  for (const edge of next.edges) {
    const prior = priorEdges.get(edge.relationshipId)
    if (prior) {
      if (edge.fromAppearanceId !== prior.fromAppearanceId || edge.toAppearanceId !== prior.toAppearanceId) return
      edges.push(prior)
      retained++
      continue
    }
    const from = byId.get(edge.fromAppearanceId)!, to = byId.get(edge.toAppearanceId)!
    const kind = graph.relationships.get(edge.relationshipId)!.kind
    const parent = (id: string) => id === ownerId || partners.includes(id)
    let path: string
    if (kind === 'spouse' && parent(from.personId) && parent(to.personId)) {
      path = `M${from.x},${cardBox(from).bottom} V${join} H${to.x} V${cardBox(to).bottom}`
    } else if (kind === 'parent-child' && parent(from.personId) && children.includes(to.personId)) {
      // Multiple unions require distinct ports; use the full router for mixed parentage.
      if (partners.length && ![ownerId, partners[0]].every(id =>
        graph.neighbors.get(to.personId)?.some(link => link.direction === 'parents' && link.personId === id))) return
      path = `M${from.x},${cardBox(from).bottom} V${join} H${center} V${bus} H${to.x} V${top}`
    } else return
    newSegments.push(...pathBoxes(path))
    edges.push({ ...edge, path })
  }
  if (retained !== previous.edges.length) return
  const occupied = previous.nodes.filter(node => node !== owner).map(cardBox)
  if (newSegments.some(segment => occupied.some(box => intersects(segment, box)))) return
  for (const edge of previous.edges) {
    if (pathBoxes(edge.path).some(segment => boxes.some(box => intersects(segment, box))
      || newSegments.some(other => intersects(segment, other)))) return
  }
  // Refresh projection metadata (including the owner's controls) while retaining visual generations.
  const nodes = next.appearances.map(node => {
    const placed = byId.get(node.appearanceId)!
    return { ...placed, ...node, generation: placed.generation }
  })
  return { nodes, edges, width: Math.max(previous.width, ...boxes.map(box => box.right + 28)),
    height: Math.max(previous.height, ...boxes.map(box => box.bottom + 80)) }
}
