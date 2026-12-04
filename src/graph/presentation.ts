import type { HistoricalDate } from '../data/dates'
import type { FamilyData, Relationship } from '../data/schema'
import { personName } from '../data/person-name'
import { radialPoint, type LayoutNode, type Point } from './layout'

export function dateYears(date: HistoricalDate): string {
  if (date.kind === 'unknown') return date.raw ?? ''
  if (date.kind === 'month-day') return ''
  if (!['unspecified', 'gregorian'].includes(date.calendar)) return date.raw
  if (date.kind === 'range') return date.from.year === date.to.year ? String(date.from.year) : `${date.from.year}–${date.to.year}`
  if (date.kind === 'period') {
    if (date.from && date.to) return `${date.from.year}–${date.to.year}`
    return date.from ? `від ${date.from.year}` : `до ${date.to!.year}`
  }
  if (date.kind !== 'point') return date.raw
  const prefixes = { exact: '', about: 'бл. ', estimated: 'орієнт. ', calculated: 'обчисл. ', before: 'до ', after: 'після ' }
  return `${prefixes[date.qualifier]}${date.value.year}`
}

/** Missing death dates never imply that a person is alive. Keep alternative dates visible. */
export function lifeYears(family: FamilyData, personId: string): string {
  const years = (['birth', 'death'] as const).flatMap((kind) => {
    const events = family.events.filter((event) => event.kind === kind
      && event.participants.some((person) => person.personId === personId && person.role === 'subject'))
    const claims = family.claims.filter((claim) => claim.field === 'date'
      && events.some((event) => event.id === claim.target.id))
    const primary = claims.find((claim) => claim.isPrimary && claim.field === 'date' && dateYears(claim.value))
      ?? claims.find((claim) => claim.field === 'date' && dateYears(claim.value))
    if (primary?.field !== 'date') return []
    const alternatives = new Set(claims.flatMap((claim) => claim.field === 'date' && dateYears(claim.value) ? [dateYears(claim.value)] : []))
    return [{ kind, value: `${dateYears(primary.value)}${alternatives.size > 1 ? ' (є інші дати)' : ''}` }]
  })
  if (years.length === 2) return years.map(year => year.value).join(' - ')
  const year = years[0]
  return year ? `${year.kind === 'birth' ? 'нар.' : 'пом.'} ${year.value}` : 'Роки життя невідомі'
}

export function relationshipName(family: FamilyData, relation: Relationship): string {
  return `${personName(family, relation.fromPersonId)} → ${personName(family, relation.toPersonId)} · ${relation.kind === 'spouse' ? 'подружжя' : 'батько / мати — дитина'}`
}

const point = ({ x, y }: Point) => `${x},${y}`
export type SectorGeometry = Pick<LayoutNode, 'innerRadius' | 'outerRadius' | 'startAngle' | 'endAngle' | 'labelRadius' | 'reverseLabel'>
export function sectorPath(node: SectorGeometry, center: Point): string {
  const { innerRadius: inner, outerRadius: outer, startAngle: a, endAngle: b } = node
  const p = (radius: number, angle: number) => point(radialPoint(center, radius, angle))
  const large = b - a > 180 ? 1 : 0
  return `M${p(inner, a)} L${p(outer, a)} A${outer},${outer} 0 ${large} 1 ${p(outer, b)} L${p(inner, b)} A${inner},${inner} 0 ${large} 0 ${p(inner, a)} Z`
}

export function labelArc(node: SectorGeometry, center: Point, radius = node.labelRadius): string {
  const a = node.reverseLabel ? node.endAngle : node.startAngle
  const b = node.reverseLabel ? node.startAngle : node.endAngle
  return `M${point(radialPoint(center, radius, a))} A${radius},${radius} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${node.reverseLabel ? 0 : 1} ${point(radialPoint(center, radius, b))}`
}

/** Short ports beside sector borders leave names clear and keep direction from the source edge. */
export function connectionPath(from: LayoutNode, to: LayoutNode, center: Point, fromOffset: Point = { x: 0, y: 0 }, toOffset: Point = { x: 0, y: 0 }): string {
  const outer = from.ring > to.ring ? from : to
  const inner = from.ring > to.ring ? to : from
  const outerOffset = outer === from ? fromOffset : toOffset
  const innerOffset = inner === from ? fromOffset : toOffset
  const shift = (position: Point, offset: Point): Point => ({ x: position.x + offset.x, y: position.y + offset.y })
  const angle = outer.startAngle + (outer.endAngle - outer.startAngle) * 0.18
  const start = shift(radialPoint(center, inner.outerRadius - 10, angle), innerOffset)
  const end = shift(radialPoint(center, outer.innerRadius + 10, angle), outerOffset)
  if (outer.ring - inner.ring > 1) {
    // A direct child is outside the spouse ring. Route around that ring, never through its label.
    const side = angle < 180 ? 112 : 248
    const radius = outer.innerRadius - 2
    const entry = shift(radialPoint(center, inner.outerRadius - 10, side), innerOffset)
    const corner = shift(radialPoint(center, radius, side), outerOffset)
    const port = shift(radialPoint(center, radius, angle), outerOffset)
    return from === inner
      ? `M${point(entry)} L${point(corner)} A${radius},${radius} 0 0 ${angle > side ? 1 : 0} ${point(port)} L${point(end)}`
      : `M${point(end)} L${point(port)} A${radius},${radius} 0 0 ${angle > side ? 0 : 1} ${point(corner)} L${point(entry)}`
  }
  return `M${point(from === outer ? end : start)} L${point(from === outer ? start : end)}`
}
