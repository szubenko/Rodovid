import { mediaFiles, readAsset } from '../assets.ts'
import { familyDataSchema } from '../../src/data/schema.ts'
import type { FamilyData, Relationship } from '../../src/data/schema.ts'
import type { DatePoint } from '../../src/data/dates.ts'
import { assertReferences } from '../gedcom/supplements.ts'
import type { convertGedcom } from '../gedcom/convert.ts'
import { baselineCounts, baselineSha256 } from '../gedcom/baseline.ts'
import { validationReport } from './report.ts'
import type { Diagnostic } from './report.ts'
import { reviewedExportSha256, reviewedGraphIssue, reviewedGraphIssues, octoberExportSha256, correctedOctoberExportSha256, mergedOctoberExportSha256, olenkaCorrectionSha256, yakovFamiliesSha256, nataliaSourcesSha256, export6SourcesSha256, deikaloMarriageSha256, october19ExportSha256, timofeyCorrectionSha256, petroBirthReviewSha256, october29MergeSha256, october30MergeSha256, november1MergeSha256, november4MergeSha256, november8MergeSha256, november8SecondMergeSha256, november9MergeSha256, november9SecondMergeSha256, november10MergeSha256, november11MergeSha256, november11SecondMergeSha256, november14MergeSha256, november18MergeSha256, november20MergeSha256, november22MergeSha256, november23MergeSha256, november29MergeSha256, december2MergeSha256, december3MergeSha256, december3SecondMergeSha256, december4MergeSha256, december4SecondMergeSha256, december4SecondOriginalMergeSha256, december5MergeSha256, december5SecondMergeSha256, december5ThirdMergeSha256, december5FourthMergeSha256, december5FifthMergeSha256, december6MergeSha256, december6SecondMergeSha256, december6ThirdMergeSha256, december6FourthMergeSha256, december6SixthMergeSha256, december6SeventhMergeSha256, december6EighthMergeSha256, december7MergeSha256, december7SecondMergeSha256, december8MergeSha256, december14MergeSha256, chronologyReviewId } from './reviewed-export.ts'

type ConversionReport = ReturnType<typeof convertGedcom>['report']
type WithOrigin = { id: string; provenance: FamilyData['people'][number]['provenance'] }
const records = (items: WithOrigin[]) => [...new Set(items.flatMap((item) => item.provenance
  .flatMap((origin) => origin.kind === 'gedcom' ? [origin.recordId] : [])))].sort()
const hasOrigin = (item: WithOrigin, recordId: string, path?: string) => item.provenance.some((origin) =>
  origin.kind === 'gedcom' && origin.recordId === recordId && (path === undefined || origin.path === path))
const pair = (relation: Relationship) => JSON.stringify([relation.fromPersonId, relation.toPersonId].sort())

/** Finite traversal over person IDs; repeated ancestors are not ancestry cycles. */
function checkGraph(data: FamilyData, report: ConversionReport | undefined, issues: Diagnostic[]) {
  const parents = data.relationships.filter((item) => item.kind === 'parent-child')
  const outgoing = new Map<string, Relationship[]>()
  for (const relation of parents) {
    const edges = outgoing.get(relation.fromPersonId) ?? []
    edges.push(relation)
    outgoing.set(relation.fromPersonId, edges)
  }
  const cycleIds = new Set<string>()
  // An edge is cyclic exactly when its child can reach its parent.
  for (const edge of parents) {
    const pending = [edge.toPersonId]
    const visited = new Set<string>()
    while (pending.length) {
      const id = pending.pop()!
      if (id === edge.fromPersonId) { cycleIds.add(edge.id); break }
      if (visited.has(id)) continue
      visited.add(id)
      for (const next of outgoing.get(id) ?? []) pending.push(next.toPersonId)
    }
  }
  if (cycleIds.size) {
    const cyclic = parents.filter((edge) => cycleIds.has(edge.id))
    issues.push({ severity: 'error', code: 'ANCESTRY_CYCLE', message: 'Цикл батьківства потребує ручного розгляду.',
      recordIds: records(cyclic), entityIds: [...cycleIds] })
  }
  const groups = new Map<string, Relationship[]>()
  for (const relation of data.relationships) {
    const key = relation.kind === 'spouse' ? `spouse:${pair(relation)}`
      : JSON.stringify([relation.kind, relation.fromPersonId, relation.toPersonId])
    const group = groups.get(key) ?? []
    group.push(relation)
    groups.set(key, group)
  }
  for (const group of groups.values()) if (group.length > 1) {
    issues.push({ severity: 'info', code: 'REPEATED_RELATIONSHIP',
      message: 'Повторні записи зв’язку збережено окремо; це не додатковий доказ.',
      recordIds: records(group), entityIds: group.map((edge) => edge.id) })
  }
  const spouses = new Map<string, Relationship[]>()
  for (const edge of data.relationships.filter((item) => item.kind === 'spouse')) {
    spouses.set(pair(edge), [...spouses.get(pair(edge)) ?? [], edge])
  }
  for (const edge of parents) {
    const conflicts = spouses.get(pair(edge))
    if (!conflicts) continue
    const related = [edge, ...conflicts]
    const reviewed = reviewedGraphIssue(report?.sha256, 'CONFLICTING_ROLES', records(related), related)
    const known = report?.sha256 === baselineSha256 && hasOrigin(edge, '@F5@')
      && conflicts.every((item) => hasOrigin(item, '@F3@'))
    issues.push({ severity: known || reviewed ? 'warning' : 'error', code: 'CONFLICTING_ROLES',
      message: reviewed ? 'D07: суперечливі ролі збережено як невирішені; див. Rodovid_Import_2026-09-17.md.'
        : known ? 'D03: подружжя й батьківство; дозволено для прототипу лише з обмеженнями реєстру ROD-004.'
        : 'Та сама пара записана як подружжя й батьки–діти; потрібен ручний розгляд.',
      recordIds: records(related), entityIds: related.map((item) => item.id) })
  }
  if (report) {
    const families = new Map<string, ConversionReport['rawFamilies']>()
    for (const family of report.rawFamilies) {
      const key = JSON.stringify([family.husbands.toSorted(), family.wives.toSorted(), family.childIds.toSorted()])
      families.set(key, [...families.get(key) ?? [], family])
      for (const [role, ids] of Object.entries({ HUSB: family.husbands, WIFE: family.wives, CHIL: family.childIds })) {
        if (new Set(ids).size !== ids.length || (role !== 'CHIL' && ids.length > 1)) {
          issues.push({ severity: 'error', code: 'CONFLICTING_FAMILY_ROLE', message: `Повторна або множинна роль ${role}.`, recordIds: [family.recordId] })
        }
      }
    }
    for (const group of families.values()) if (group.length > 1) {
      const ids = group.map((item) => item.recordId).sort()
      const related = data.relationships.filter((item) => ids.some((recordId) => hasOrigin(item, recordId)))
      const reviewed = reviewedGraphIssue(report.sha256, 'POSSIBLE_DUPLICATE_FAMILY', ids, related)
      const known = report.sha256 === baselineSha256 && ['@F6@,@F7@', '@F8@,@F9@'].includes(ids.join(','))
      issues.push({ severity: known || reviewed ? 'warning' : 'error', code: 'POSSIBLE_DUPLICATE_FAMILY',
        message: reviewed ? 'D08: можливий дубль збережено як невирішений; див. Rodovid_Import_2026-09-17.md.'
          : known ? 'D01/D02: можливий дубль; записи не злито, чинні обмеження ROD-004.'
          : 'Однаковий склад сімей; потрібен ручний розгляд, автоматичне злиття заборонено.', recordIds: ids })
    }
  }
}

function checkReview(data: FamilyData, report: ConversionReport, issues: Diagnostic[]) {
  if ([correctedOctoberExportSha256, mergedOctoberExportSha256, olenkaCorrectionSha256, yakovFamiliesSha256, nataliaSourcesSha256, export6SourcesSha256, deikaloMarriageSha256, october19ExportSha256, timofeyCorrectionSha256, petroBirthReviewSha256, october29MergeSha256, october30MergeSha256, november1MergeSha256, november4MergeSha256, november8MergeSha256, november8SecondMergeSha256, november9MergeSha256, november9SecondMergeSha256, november10MergeSha256, november11MergeSha256, november11SecondMergeSha256, november14MergeSha256, november18MergeSha256, december2MergeSha256, december3MergeSha256, december3SecondMergeSha256, december4MergeSha256, december4SecondMergeSha256, december4SecondOriginalMergeSha256, december5MergeSha256, december5SecondMergeSha256, december5ThirdMergeSha256, december5FourthMergeSha256, december5FifthMergeSha256, december6MergeSha256, december6SecondMergeSha256, december6ThirdMergeSha256, december6FourthMergeSha256, december6SixthMergeSha256, december6SeventhMergeSha256, december6EighthMergeSha256, december7MergeSha256, december7SecondMergeSha256, december8MergeSha256, december14MergeSha256, 'b9e65f7db0010b8643b4285d0f23818552249e63bc5a6e090012a2d8cb4f27ac'].includes(report.sha256)) {
    const december5Fifth = report.sha256 === december5FifthMergeSha256 || report.sha256 === december6MergeSha256 || report.sha256 === december6SecondMergeSha256 || report.sha256 === december6ThirdMergeSha256 || report.sha256 === december6FourthMergeSha256 || report.sha256 === december6SixthMergeSha256 || report.sha256 === december6SeventhMergeSha256 || report.sha256 === december6EighthMergeSha256 || report.sha256 === december7MergeSha256 || report.sha256 === december7SecondMergeSha256 || report.sha256 === december8MergeSha256 || report.sha256 === december14MergeSha256
    const december5Fourth = report.sha256 === december5FourthMergeSha256 || december5Fifth
    const december5Third = report.sha256 === december5ThirdMergeSha256 || december5Fourth
    const december5Second = report.sha256 === december5SecondMergeSha256 || december5Third
    const december5 = report.sha256 === december5MergeSha256 || december5Second
    const december4SecondOriginal = report.sha256 === december4SecondOriginalMergeSha256 || december5
    const december4Second = report.sha256 === december4SecondMergeSha256 || december4SecondOriginal
    const december4 = report.sha256 === december4MergeSha256 || december4Second
    const december3Second = report.sha256 === december3SecondMergeSha256 || december4
    const december3 = report.sha256 === december3MergeSha256 || december3Second
    const december2 = report.sha256 === december2MergeSha256 || december3
    const november29 = report.sha256 === november29MergeSha256 || december2
    const november23 = report.sha256 === november23MergeSha256 || november29
    const november22 = report.sha256 === november22MergeSha256 || november23
    const november20 = report.sha256 === november20MergeSha256 || november22
    const november18 = report.sha256 === november18MergeSha256 || november20
    const november14 = report.sha256 === november14MergeSha256 || november18 || report.sha256 === 'b9e65f7db0010b8643b4285d0f23818552249e63bc5a6e090012a2d8cb4f27ac'
    const november11Second = report.sha256 === november11SecondMergeSha256 || november14
    const november11 = report.sha256 === november11MergeSha256 || november11Second
    const november10 = report.sha256 === november10MergeSha256 || november11
    const november9Second = report.sha256 === november9SecondMergeSha256 || november10
    const november9 = report.sha256 === november9MergeSha256 || november9Second
    const november8Second = report.sha256 === november8SecondMergeSha256 || november9
    const november8 = report.sha256 === november8MergeSha256 || november8Second
    const november4 = report.sha256 === november4MergeSha256 || november8
    const november1 = report.sha256 === november1MergeSha256 || november4
    const october30 = report.sha256 === october30MergeSha256 || november1
    const october29 = report.sha256 === october29MergeSha256 || october30
    const petroBirthReviewed = report.sha256 === petroBirthReviewSha256 || october29
    const timofeyCorrected = report.sha256 === timofeyCorrectionSha256 || petroBirthReviewed
    const october19 = report.sha256 === october19ExportSha256 || timofeyCorrected
    const deikaloMarriage = report.sha256 === deikaloMarriageSha256 || october19
    const export6 = report.sha256 === export6SourcesSha256 || deikaloMarriage
    const correctedSources = report.sha256 === nataliaSourcesSha256 || export6
    const screenshotFamilies = report.sha256 === yakovFamiliesSha256 || correctedSources
    const correctedOlenka = report.sha256 === olenkaCorrectionSha256
    const merged = report.sha256 === mergedOctoberExportSha256 || correctedOlenka || screenshotFamilies
    const expected = report.sha256 === december14MergeSha256
      ? { people: 356, relationships: 568, events: 512, claims: 1371, places: 259 } : [december7SecondMergeSha256, december8MergeSha256].includes(report.sha256)
      ? { people: 355, relationships: 566, events: 512, claims: 1370, places: 259 } : report.sha256 === december7MergeSha256
      ? { people: 356, relationships: 568, events: 512, claims: 1372, places: 259 } : report.sha256 === december6EighthMergeSha256
      ? { people: 354, relationships: 564, events: 512, claims: 1369, places: 259 } : report.sha256 === december6SeventhMergeSha256
      ? { people: 349, relationships: 557, events: 510, claims: 1355, places: 257 } : [december6ThirdMergeSha256, december6FourthMergeSha256, december6SixthMergeSha256].includes(report.sha256)
      ? { people: 349, relationships: 557, events: 509, claims: 1353, places: 256 } : december5Fifth
      ? { people: 346, relationships: 551, events: 509, claims: 1350, places: 256 } : december5Fourth
      ? { people: 337, relationships: 540, events: 508, claims: 1333, places: 255 } : december5Third
      ? { people: 337, relationships: 542, events: 508, claims: 1333, places: 255 } : december5Second
      ? { people: 337, relationships: 542, events: 508, claims: 1331, places: 255 } : december5
      ? { people: 336, relationships: 539, events: 508, claims: 1330, places: 255 } : december4SecondOriginal
      ? { people: 326, relationships: 520, events: 507, claims: 1317, places: 254 } : december4Second
      ? { people: 324, relationships: 517, events: 507, claims: 1314, places: 254 } : december4
      ? { people: 322, relationships: 514, events: 507, claims: 1312, places: 254 } : december3Second
      ? { people: 316, relationships: 505, events: 507, claims: 1303, places: 253 } : december3
      ? { people: 315, relationships: 504, events: 507, claims: 1302, places: 253 } : december2
      ? { people: 296, relationships: 477, events: 507, claims: 1277, places: 253 } : november29
      ? { people: 296, relationships: 477, events: 507, claims: 1277, places: 253 } : november23
      ? { people: 214, relationships: 347, events: 419, claims: 1029, places: 186 } : november22
      ? { people: 213, relationships: 345, events: 419, claims: 1028, places: 186 } : november20
      ? { people: 210, relationships: 339, events: 419, claims: 1025, places: 186 } : november18
      ? { people: 210, relationships: 339, events: 416, claims: 1016, places: 182 } : november14
      ? { people: 190, relationships: 306, events: 404, claims: 967, places: 172 } : november11Second
      ? { people: 174, relationships: 278, events: 377, claims: 886, places: 149 } : november11
      ? { people: 173, relationships: 277, events: 375, claims: 881, places: 148 } : november10
      ? { people: 165, relationships: 258, events: 364, claims: 849, places: 143 } : november9Second
      ? { people: 162, relationships: 252, events: 351, claims: 828, places: 142 } : november9
      ? { people: 158, relationships: 246, events: 337, claims: 804, places: 140 } : november8Second
      ? { people: 153, relationships: 238, events: 327, claims: 779, places: 136 } : november8
      ? { people: 143, relationships: 224, events: 306, claims: 731, places: 129 } : november4
      ? { people: 106, relationships: 167, events: 228, claims: 546, places: 97 } : november1
      ? { people: 103, relationships: 161, events: 222, claims: 518, places: 87 } : october30
      ? { people: 102, relationships: 159, events: 220, claims: 512, places: 85 } : october29
      ? { people: 97, relationships: 152, events: 203, claims: 477, places: 79 } : petroBirthReviewed
      ? { people: 86, relationships: 138, events: 172, claims: 404, places: 72 } : october19
      ? { people: 85, relationships: 136, events: 172, claims: 403, places: 72 } : deikaloMarriage
      ? { people: 85, relationships: 136, events: 153, claims: 382, places: 71 } : screenshotFamilies
      ? { people: 85, relationships: 136, events: 152, claims: 381, places: 71 } : merged
      ? { people: 84, relationships: correctedOlenka ? 134 : 135, events: 151, claims: 379, places: 71 }
      : { people: 73, relationships: 116, events: 127, claims: 315, places: 57 }
    for (const [key, count] of Object.entries(expected)) {
      const imported = data[key as keyof typeof expected].filter(item => item.provenance.some(origin => origin.kind === 'gedcom'))
      if (imported.length !== count) issues.push({ severity: 'error', code: 'REVIEWED_DATA_LOSS', message: `${key}: очікується ${count} імпортованих записів погодженого набору.` })
    }
    if (data.people.some(person => person.id === 'I24' || person.externalIds.some(id => id.system === 'FamilySearch' && id.value === 'PFVV-3JG'))
      || data.relationships.some(edge => edge.fromPersonId === 'I24' || edge.toPersonId === 'I24')
      || data.claims.some(claim => claim.target.id === 'I24')) issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'Йосип Зубенко належить іншій гілці; його вилучення погоджено власником 14.10.2026.' })
    const name = data.claims.find(claim => claim.field === 'name' && claim.target.id === 'I1' && claim.isPrimary)
    if (!name?.explanation?.includes('D04') || name.confidence !== 'unassessed'
      || (!december2 && data.places.some(place => !place.description?.includes('D06')))) issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'D04/D06: втрачено невирішені зауваження до імені або місць.' })
    if (merged) {
      for (const fs of ['PNQ4-6DZ', 'PFVG-PWS', 'PFJL-V4J']) if (!data.people.some(person => person.externalIds.some(id => id.system === 'FamilySearch' && id.value === fs))) {
        issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING', message: `${fs}: технічний пропуск експорту; людину потрібно зберегти за рішенням власника.` })
      }
      const imported = (items: WithOrigin[]) => items.filter(item => item.provenance.some(origin => origin.kind === 'gedcom')).length
      if (imported(data.sources) !== (december2 ? 125 : november20 ? 122 : november11 ? 121 : november10 ? 119 : november9Second ? 118 : november9 ? 117 : november8Second ? 105 : november8 ? 101 : october29 ? 87 : october19 ? 79 : export6 ? 60 : 4) || imported(data.evidenceLinks) !== (december2 ? 328 : november20 ? 323 : november18 ? 322 : november11 ? 324 : november10 ? 278 : november9Second ? 268 : november9 ? 259 : november8Second ? 235 : november8 ? 223 : november4 ? 196 : october30 ? 195 : october29 ? 189 : timofeyCorrected ? 162 : october19 ? 160 : export6 ? 126 : correctedSources ? 8 : 12)
        || data.sources.length < (december2 ? 127 : november20 ? 124 : november11 ? 123 : november10 ? 121 : november9Second ? 120 : november9 ? 119 : november8Second ? 107 : november8 ? 103 : october29 ? 89 : petroBirthReviewed ? 81 : october19 ? 80 : deikaloMarriage ? 60 : export6 ? 61 : screenshotFamilies ? 5 : 4)
        || data.evidenceLinks.length < (november9Second ? 309 : november9 ? 279 : november8Second ? 249 : november8 ? 237 : november4 ? 210 : october30 ? 209 : october29 ? 203 : petroBirthReviewed ? 176 : timofeyCorrected ? 168 : october19 ? 166 : deikaloMarriage ? 126 : export6 ? 134 : correctedSources ? 16 : screenshotFamilies ? 20 : 12)) issues.push({ severity: 'error', code: 'REVIEWED_DATA_LOSS', message: 'Втрачено джерела або цитування погодженого набору.' })
    }
    if (timofeyCorrected) {
      const date = data.claims.find(c => c.id === 'claim-844bdc5dfb7b9d883e16cd81')
      const correctDate = date?.field === 'date' && date.value.kind === 'point'
        && date.value.value.precision === 'day' && date.value.value.year === 1880
        && date.value.value.month === 10 && date.value.value.day === 9
      const cited = ['@S78@', '@S79@'].every(recordId => {
        const source = data.sources.find(s => hasOrigin(s, recordId))
        return source && source.mediaIds.length > 0 && data.evidenceLinks.some(link => link.sourceId === source.id
          && link.target.kind === 'event' && link.target.id === 'event-aa67bc3609d7624d14aa47c7')
      })
      if (!correctDate || !cited) issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING',
        message: '19.10.2026: за погодженим первинним актом смерть Тимофея — 09.10.1880; обидва джерела зі сканом мають посилатися на цю подію.' })
    }
    if (petroBirthReviewed) {
      const date = data.claims.find(c => c.id === 'claim-b34a18ae26b7ae1e40737ea2')
      const correctDate = date?.field === 'date' && date.value.kind === 'point'
        && date.value.value.precision === 'day' && date.value.value.year === 1900
        && date.value.value.month === 6 && date.value.value.day === 28
      const mother = data.claims.find(c => c.field === 'name' && c.target.id === 'I88')
      const source = data.sources.find(s => s.id === 'source-record-deikalo-petro-birth-1900-act36')
      const parents = data.relationships.filter(r => r.kind === 'parent-child' && r.toPersonId === 'I8')
      const maternal = parents.find(r => r.fromPersonId === 'I88')
      const cited = source && source.mediaIds.length > 0 && [
        { kind: 'event', id: 'event-24de72684a0d23588ed45900' },
        { kind: 'claim', id: 'claim-b34a18ae26b7ae1e40737ea2' },
        { kind: 'person', id: 'I88' }, { kind: 'relationship', id: maternal?.id },
      ].every(target => data.evidenceLinks.some(link => link.sourceId === source.id
        && link.target.kind === target.kind && link.target.id === target.id))
      if (!correctDate || mother?.field !== 'name' || mother.value.display !== (october29 ? 'Ксения Сальникова' : 'Ксения Никифорова')
        || mother.value.surname !== (october29 ? 'Сальникова' : undefined) || parents.length !== 2 || !parents.some(r => r.fromPersonId === 'I35')
        || !maternal || !cited) issues.push({
        severity: 'error', code: 'REVIEW_POLICY_MISSING',
        message: '19.10.2026: народження Петра PFF9-B5D — 28.06.1900; мати Ксения Никифорова та акт № 36 збережені за погодженим читанням власника.',
      })
    }
    if (october29) {
      const ustina = data.people.filter(p => p.externalIds.some(id => id.system === 'FamilySearch' && id.value === 'PNPT-HVQ'))
      const ksenia = data.people.filter(p => p.externalIds.some(id => id.system === 'FamilySearch' && id.value === 'PNP7-NFP'))
      const children = data.relationships.filter(r => r.kind === 'parent-child' && r.fromPersonId === 'I93').map(r => r.toPersonId).sort()
      if (ustina.length !== 1 || ustina[0]?.id !== 'I93' || ksenia.length !== 1 || ksenia[0]?.id !== 'I88'
        || JSON.stringify(children) !== JSON.stringify(['I20', 'I94', 'I95'])
        || !data.relationships.some(r => r.kind === 'parent-child' && r.fromPersonId === 'I90' && r.toPersonId === 'I88')) {
        issues.push({severity:'error',code:'REVIEW_POLICY_MISSING',message:'29.10.2026: обидві Устини PNPT-HVQ об’єднані; Ксения Сальникова PNP7-NFP доповнює збережену матір I88, її батько — Никифор Сальников I90.'})
      }
    }
    if (screenshotFamilies) {
      const nadia = data.people.find(person => person.id === 'I87')
      const olenka = data.people.find(person => person.id === 'I10')
      const name = data.claims.find(claim => claim.field === 'name' && claim.target.id === 'I10' && claim.isPrimary)
      const parents = data.relationships.filter(edge => edge.kind === 'parent-child' && edge.toPersonId === 'I10').map(edge => edge.fromPersonId).sort()
      const spouses = data.relationships.filter(edge => edge.kind === 'spouse' && [edge.fromPersonId, edge.toPersonId].includes('I5'))
        .map(edge => edge.fromPersonId === 'I5' ? edge.toPersonId : edge.fromPersonId).sort()
      if (!nadia?.externalIds.some(id => id.system === 'FamilySearch' && id.value === 'PNQS-T8M')
        || nadia.lifeStatus !== 'deceased' || olenka?.lifeStatus !== 'deceased'
        || name?.field !== 'name' || name.value.display !== 'Оленка Яківна Зубенко'
        || JSON.stringify(parents) !== JSON.stringify(['I5', 'I87']) || JSON.stringify(spouses) !== JSON.stringify(['I4', 'I87'])
        || !deikaloMarriage && (!data.sources.some(source => source.id === 'source-yakov-families-2026-10-17')
          || !data.media.some(media => media.id === 'media-yakov-families-2026-10-17'))) {
        issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'Втрачено уточнення зі знімка FamilySearch: Надя PNQS-T8M — дружина Якова й матір Оленки Яківни Зубенко.' })
      }
    }
    if (deikaloMarriage && (data.sources.some(source => source.id === 'source-yakov-families-2026-10-17')
      || data.media.some(media => media.id === 'media-yakov-families-2026-10-17')
      || data.evidenceLinks.some(link => link.sourceId === 'source-yakov-families-2026-10-17'))) {
      issues.push({ severity: 'error', code: 'REJECTED_TREE_SOURCE', message: '18.10.2026: власник відхилив скриншот дерева FamilySearch як джерело; його не можна повертати до доказів.' })
    }
    if (correctedOlenka) {
      const parents = data.relationships.filter(edge => edge.kind === 'parent-child' && edge.toPersonId === 'I10')
      if (parents.length !== 1 || parents[0]?.fromPersonId !== 'I5' || !parents[0].explanation?.includes('17.10.2026')) {
        issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'За уточненням власника Оленка I10 — дочка Якова I5. Матір не уточнено.' })
      }
    }
    issues.push({ severity: 'info', code: 'REVIEWED_EXPORT', message: screenshotFamilies
      ? 'За знімком власника додано Надю PNQS-T8M, уточнено повне ім’я Оленки й обох її батьків; дат шлюбу не встановлено.' : correctedOlenka
      ? 'Уточнення 17.10.2026: Оленка — дочка Якова, матір не уточнено; решта погодженого мерджу збережена.' : merged
      ? 'Мердж 17.10.2026: 73 попередні людини й зв’язки збережено; 11 людей додано; технічні пропуски експорту відновлено.'
      : 'Виправлення 14.10.2026: Йосип Зубенко з іншої гілки вилучений; D09 закрито за перевіркою власника.' })
    return
  }
  if (report.sha256 === octoberExportSha256) {
    const expected = { people: 74, relationships: 118, events: 129, claims: 321, places: 58 }
    for (const [key, count] of Object.entries(expected)) {
      const imported = data[key as keyof typeof expected].filter(item => item.provenance.some(origin => origin.kind === 'gedcom'))
      if (imported.length !== count) issues.push({ severity: 'error', code: 'REVIEWED_DATA_LOSS', message: `${key}: очікується ${count} імпортованих записів.` })
    }
    const edge = data.relationships.find(item => item.id === chronologyReviewId)
    const note = data.claims.find(item => item.field === 'description' && item.target.id === 'I24'
      && item.provenance.some(origin => origin.kind === 'gedcom' && origin.recordId === '@I65@' && origin.path === 'FAMC[0].NOTE[0]'))
    if (!edge || edge.fromPersonId !== 'I19' || edge.toPersonId !== 'I24' || edge.confidence !== 'unassessed'
      || edge.reviewStatus !== 'unreviewed' || !edge.explanation?.includes('D09:') || !edge.explanation.includes('Потребує перевірки')
      || !note || note.field !== 'description' || !note.value.includes('Потребує перевірки')) issues.push({
      severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'D09: роки й зв’язок Анни та Иосифа залишаються неперевіреними; позначку потрібно зберегти.', entityIds: [chronologyReviewId],
    })
    const name = data.claims.find(claim => claim.field === 'name' && claim.target.id === 'I1' && claim.isPrimary)
    if (!name?.explanation?.includes('D04') || name.confidence !== 'unassessed'
      || data.places.some(place => !place.description?.includes('D06'))) issues.push({
      severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'D04/D06: втрачено невирішені зауваження до імені або місць.',
    })
    issues.push({ severity: 'warning', code: 'D09', message: 'Анна: 1832; Иосиф: 1891. Роки та зв’язок збережено за рішенням власника з позначкою «потребує перевірки».', entityIds: [chronologyReviewId] })
    issues.push({ severity: 'info', code: 'REVIEWED_EXPORT', message: 'Перевірений імпорт 12.10.2026: 45 попередніх людей збережено, 29 додано; рішення власника застосовано.' })
    return
  }
  if (report.sha256 === reviewedExportSha256) {
    const expected = { people: 45, relationships: 71, events: 68, claims: 111, places: 32 }
    for (const [key, count] of Object.entries(expected)) {
      const imported = data[key as keyof typeof expected].filter((item) => item.provenance.some((origin) => origin.kind === 'gedcom'))
      if (imported.length !== count) issues.push({ severity: 'error', code: 'REVIEWED_DATA_LOSS', message: `${key}: очікується ${count} імпортованих записів.` })
    }
    for (const review of reviewedGraphIssues) {
      const related = data.relationships.filter((item) => (review.entityIds as readonly string[]).includes(item.id))
      if (!reviewedGraphIssue(report.sha256, review.code, records(related), related)) issues.push({
        severity: 'error', code: 'REVIEW_POLICY_MISSING', message: `${review.review}: втрачено пояснення або змінено невирішену оцінку.`,
        entityIds: [...review.entityIds], recordIds: [...review.recordIds],
      })
    }
    const name = data.claims.find((claim) => claim.field === 'name' && claim.target.id === 'I1')
    if (!name?.explanation?.includes('D04') || name.confidence !== 'unassessed'
      || data.places.some((place) => !place.description?.includes('D06'))) issues.push({
      severity: 'error', code: 'REVIEW_POLICY_MISSING', message: 'D04/D06: втрачено невирішені зауваження до імені або місць.',
    })
    issues.push({ severity: 'info', code: 'REVIEWED_EXPORT', message: 'Експорт 17.09.2026: зіставлення перевірено; D04/D06/D07/D08 залишаються невирішеними.' })
    return
  }
  if (report.sha256 !== baselineSha256) {
    issues.push({ severity: 'info', code: 'UNREVIEWED_EXPORT', message: 'Експорт не є базовим знімком ROD-004; дозволи D01–D06 не переносяться автоматично.' })
    return
  }
  for (const [key, expected] of Object.entries(baselineCounts)) {
    if (report.rawCounts[key as keyof typeof baselineCounts] !== expected) {
      issues.push({ severity: 'error', code: 'BASELINE_COUNT_MISMATCH', message: `${key}: очікується ${expected}.` })
    }
  }
  const expectedCounts = { people: 25, relationships: 71, events: 48, claims: 77, places: 24 }
  // Supplements may add claims, but must never remove imported entities.
  for (const [key, expected] of Object.entries(expectedCounts)) {
    const entries = data[key as keyof typeof expectedCounts]
    const imported = entries.filter((item) => item.provenance.some((origin) => origin.kind === 'gedcom'))
    if (imported.length !== expected) issues.push({ severity: 'error', code: 'BASELINE_DATA_LOSS', message: `${key}: імпортовано ${imported.length}, очікується ${expected}.` })
  }
  const policies: { code: string; recordIds: string[]; items: (WithOrigin & { explanation?: string; description?: string; confidence?: string; reviewStatus?: string })[] }[] = [
    { code: 'D01', recordIds: ['@F6@', '@F7@'], items: data.relationships.filter((item) => hasOrigin(item, '@F6@') || hasOrigin(item, '@F7@')) },
    { code: 'D02', recordIds: ['@F8@', '@F9@'], items: data.relationships.filter((item) => hasOrigin(item, '@F8@') || hasOrigin(item, '@F9@')) },
    { code: 'D03', recordIds: ['@I6@', '@I9@', '@F3@', '@F5@'], items: data.relationships.filter((item) => hasOrigin(item, '@F5@')
      || (hasOrigin(item, '@F3@') && item.kind === 'spouse')) },
    { code: 'D04', recordIds: ['@I1@'], items: data.claims.filter((item) => hasOrigin(item, '@I1@', 'NAME[0]')) },
    { code: 'D05', recordIds: ['@I22@', '@I20@', '@F8@', '@F9@'], items: [
      ...data.claims.filter((item) => hasOrigin(item, '@I22@', 'BIRT[0].DATE[0]') || hasOrigin(item, '@I22@', 'DEAT[0].DATE[0]') || hasOrigin(item, '@I20@', 'BIRT[0].DATE[0]')),
      ...data.relationships.filter((item) => item.kind === 'parent-child'
        && data.people.some((person) => person.id === item.fromPersonId && hasOrigin(person, '@I20@'))
        && data.people.some((person) => person.id === item.toPersonId && hasOrigin(person, '@I22@'))),
    ] },
    { code: 'D06', recordIds: records(data.places), items: data.places },
  ]
  for (const policy of policies) {
    issues.push({ severity: 'warning', code: policy.code, recordIds: policy.recordIds,
      entityIds: policy.items.map((item) => item.id), message: 'Не з’ясовано; відповідальний — власник родоводу. Для прототипу діють правила Docs/Rodovid_Data_Decisions_2026-09-09.md.' })
    const missing = policy.items.filter((item) => !(item.explanation ?? item.description ?? '').includes(policy.code)
      || ('confidence' in item && item.confidence !== 'unassessed')
      || ('reviewStatus' in item && item.reviewStatus !== 'unreviewed'))
    if (!policy.items.length || missing.length) issues.push({ severity: 'error', code: 'REVIEW_POLICY_MISSING',
      message: `${policy.code}: втрачено пояснення або змінено невирішену оцінку без оновлення реєстру.`,
      recordIds: policy.recordIds, entityIds: missing.map((item) => item.id) })
  }
}

function checkDates(data: FamilyData, issues: Diagnostic[]) {
  for (const claim of data.claims) {
    if (claim.field !== 'date' || claim.value.kind === 'unknown' || claim.value.kind === 'phrase') continue
    const date = claim.value
    if (!['unspecified', '@#DGREGORIAN@', '@#DJULIAN@', 'gregorian', 'julian'].includes(date.calendar)) continue
    if (date.kind === 'month-day') {
      if (date.day > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][date.month - 1]!) {
        issues.push({ severity: 'error', code: 'INVALID_CALENDAR_DATE', message: `Неможливий день у календарі ${date.calendar}: ${date.raw}.`, recordIds: records([claim]), entityIds: [claim.id] })
      }
      continue
    }
    const days = (point: DatePoint) => {
      const gregorian = ['@#DGREGORIAN@', 'gregorian'].includes(date.calendar)
      const leap = point.year % 4 === 0 && (!gregorian || point.year % 100 !== 0 || point.year % 400 === 0)
      return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][point.precision === 'year' ? 0 : point.month - 1]!
    }
    const points = date.kind === 'point' ? [date.value] : [date.from, date.to].filter((point): point is DatePoint => !!point)
    if (points.some((point) => point.precision === 'day' && point.day > days(point))) {
      issues.push({ severity: 'error', code: 'INVALID_CALENDAR_DATE', message: `Неможливий день у календарі ${date.calendar}: ${date.raw}.`, recordIds: records([claim]), entityIds: [claim.id] })
    }
    // Compare stated bounds without inventing a precise day for a year/month.
    const bound = (point: DatePoint, end: boolean) => point.year * 10000
      + (point.precision === 'year' ? (end ? 12 : 1) : point.month) * 100
      + (point.precision === 'day' ? point.day : end ? (point.precision === 'year' ? 31 : days(point)) : 1)
    if (date.kind !== 'point' && date.from && date.to && bound(date.from, false) > bound(date.to, true)) {
      issues.push({ severity: 'error', code: 'REVERSED_DATE_RANGE', message: `Початок пізніший за кінець: ${date.raw}.`, recordIds: records([claim]), entityIds: [claim.id] })
    }
  }
}

async function checkAssets(data: FamilyData, assetsRoot: string, issues: Diagnostic[]) {
  for (const media of data.media) for (const asset of mediaFiles(media)) {
    try { await readAsset(assetsRoot, asset) } catch (error) {
      issues.push({ severity: 'error', code: 'INVALID_DECLARED_FILE', message: error instanceof Error ? error.message : String(error),
        entityIds: [media.id], recordIds: records([media]), path: asset.path })
    }
  }
}

function checkMediaRoles(data: FamilyData, issues: Diagnostic[]) {
  const media = new Map(data.media.map((item) => [item.id, item]))
  function needType(id: string, prefix: string, owner: string) {
    const item = media.get(id)
    if (item && !item.mimeType.startsWith(prefix)) issues.push({ severity: 'error', code: 'INVALID_MEDIA_ROLE',
      message: `${owner}: потрібен тип ${prefix}, оголошено ${item.mimeType}.`, entityIds: [id], path: item.path })
  }
  for (const person of data.people) {
    person.photoIds.forEach((id) => needType(id, 'image/', person.id))
    if (person.portraitId) needType(person.portraitId, 'image/', person.id)
  }
  for (const room of data.config.rooms) if (room.backgroundMediaId) needType(room.backgroundMediaId, 'image/', `room:${room.personId}`)
  for (const id of [...data.config.audio.musicMediaIds, ...data.config.audio.effectMediaIds]) needType(id, 'audio/', 'config.audio')
  for (const link of data.evidenceLinks) {
    const fragment = link.fragment
    if (!fragment || (!fragment.page && !fragment.region)) continue
    if (!fragment.mediaId) {
      issues.push({ severity: 'error', code: 'INVALID_MEDIA_ROLE', message: 'Сторінка PDF або область зображення потребує явного mediaId.', entityIds: [link.id] })
      continue
    }
    if (fragment.page) needType(fragment.mediaId, 'application/pdf', link.id)
    if (fragment.region) needType(fragment.mediaId, 'image/', link.id)
  }
}

/** Validates arbitrary JSON as well as freshly converted data. Never mutates input. */
export async function validateData(input: unknown, options: { assetsRoot: string; conversion?: ConversionReport }) {
  const issues: Diagnostic[] = []
  const parsed = familyDataSchema.safeParse(input)
  if (!parsed.success) return validationReport(parsed.error.issues.map((issue) => ({
    severity: 'error', code: 'INVALID_SCHEMA', message: issue.message, path: issue.path.join('.'),
  })))
  const data = parsed.data
  const counts = Object.fromEntries(['people', 'relationships', 'events', 'claims', 'places', 'sources', 'media', 'evidenceLinks', 'memories']
    .map((key) => [key, data[key as 'people'].length]))
  try { assertReferences(data) } catch (error) {
    issues.push({ severity: 'error', code: 'INVALID_REFERENCE_OR_ID', message: error instanceof Error ? error.message : String(error) })
  }
  checkGraph(data, options.conversion, issues)
  checkDates(data, issues)
  checkMediaRoles(data, issues)
  if (options.conversion) {
    const conversion = options.conversion
    checkReview(data, conversion, issues)
    for (const entry of conversion.unhandledNodes) {
      issues.push({ severity: 'error', code: 'UNSUPPORTED_STRUCTURE',
        message: `Непідтриманий ${entry.tag}: ${entry.value ?? '(без значення)'}. Відомості не можна мовчки втратити.`,
        recordIds: entry.recordId ? [entry.recordId] : [], path: entry.path, line: entry.line })
    }
    for (const warning of conversion.warnings.filter((entry) => entry.code !== 'POSSIBLE_DUPLICATE_FAMILY')) {
      issues.push({ severity: 'warning', code: warning.code, message: warning.message,
        recordIds: warning.recordId ? [warning.recordId] : [], path: warning.path })
    }
    Object.assign(counts, { families: conversion.rawFamilies.length,
      childLinks: conversion.rawFamilies.reduce((sum, family) => sum + family.childIds.length, 0) })
  }
  issues.push({ severity: 'info', code: 'OPTIONAL_CONTENT',
    message: `Без портрета: ${data.people.filter((person) => !person.portraitId).length}; місць без координат: ${data.places.filter((place) => !place.coordinates).length}; медіа: ${data.media.length}; джерел: ${data.sources.length}; спогадів: ${data.memories.length}. Неоголошені матеріали необов’язкові.` })
  await checkAssets(data, options.assetsRoot, issues)
  return validationReport(issues, counts)
}
