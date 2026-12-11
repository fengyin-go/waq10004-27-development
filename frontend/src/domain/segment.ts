// 层段深度区间的纯领域规则：解析、相交、边界归属与核销去重。
// 约定深度单位为厘米，区间一律写成 [top, bottom)：
// 深度恰好落在下分界上的样本归更深的一层（例如恰在 30 厘米取到的样本归 30–40 厘米段）。

export interface DepthRange {
  top: number
  bottom: number
}

export interface SegmentLike extends DepthRange {
  id: string
}

const RANGE_SEPARATOR = '(?:–|—|-|~|～|至|到)'
const NUMBER = '\\d+(?:\\.\\d+)?'
const UNIT = '(?:\\s*(?:cm|CM|厘米|m|米))?'

const RANGE_RE = new RegExp(
  `(${NUMBER})${UNIT}\\s*${RANGE_SEPARATOR}\\s*(${NUMBER})${UNIT}`,
)
const POINT_RE = new RegExp(`(${NUMBER})${UNIT}`)

function toNumber(text: string): number {
  const value = Number(text)
  return Number.isFinite(value) ? value : NaN
}

function roundDepth(value: number): number {
  // 避免 29.999999 之类的浮点噪声影响边界比较。
  return Math.round(value * 1000) / 1000
}

export function normalizeRange(top: number, bottom: number): DepthRange | null {
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null
  const a = roundDepth(top)
  const b = roundDepth(bottom)
  if (a === b) return null
  return { top: Math.min(a, b), bottom: Math.max(a, b) }
}

/** 从 “20–40 厘米”、“20-40cm”、“0～20”、“20至40” 等文本解析区间。 */
export function parseDepthRange(text: unknown): DepthRange | null {
  if (typeof text !== 'string') return null
  const matched = text.match(RANGE_RE)
  if (matched) {
    return normalizeRange(toNumber(matched[1]), toNumber(matched[2]))
  }
  return null
}

/** 解析单个取样深度（厘米）。 */
export function parseDepthPoint(text: unknown): number | null {
  if (typeof text !== 'number' && typeof text !== 'string') return null
  if (typeof text === 'number') return Number.isFinite(text) ? roundDepth(text) : null
  const matched = text.match(POINT_RE)
  if (!matched) return null
  const value = toNumber(matched[1])
  return Number.isFinite(value) ? roundDepth(value) : null
}

export function formatDepth(value: number): string {
  return Number.isInteger(value) ? String(value) : String(roundDepth(value))
}

export function formatRange(range: DepthRange): string {
  return `${formatDepth(range.top)}–${formatDepth(range.bottom)} 厘米`
}

export function sameRange(a: DepthRange | null | undefined, b: DepthRange | null | undefined): boolean {
  if (!a || !b) return false
  return a.top === b.top && a.bottom === b.bottom
}

/** 两个区间是否有正长度交叠；仅在端点相接（如 20–30 与 30–40）不算交叠。 */
export function rangesOverlap(a: DepthRange, b: DepthRange): boolean {
  return Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom)
}

export function intersection(a: DepthRange, b: DepthRange): DepthRange | null {
  const top = Math.max(a.top, b.top)
  const bottom = Math.min(a.bottom, b.bottom)
  return top < bottom ? { top: roundDepth(top), bottom: roundDepth(bottom) } : null
}

export function overlapLength(a: DepthRange, b: DepthRange): number {
  const hit = intersection(a, b)
  return hit ? roundDepth(hit.bottom - hit.top) : 0
}

/**
 * 把取样深度归属到层段。半开区间 [top, bottom)：
 * d === bottom 时不属于本层，继续落到以该深度为 top 的更深层，
 * 因此恰好在 30 厘米边界取到的样本归 30–40 厘米段。
 */
export function attributeDepth<T extends SegmentLike>(depth: number, segments: T[]): T | null {
  const d = roundDepth(depth)
  const ordered = [...segments].sort((a, b) => a.top - b.top || a.bottom - b.bottom)
  const strict = ordered.find((seg) => d >= seg.top && d < seg.bottom)
  if (strict) return strict
  // 边界点兜底：优先归到 top 恰好等于该深度的更深层。
  const atBoundary = ordered.find((seg) => d === seg.top)
  return atBoundary ?? null
}

/** 把若干相邻层段合并成一个完整区间；不相邻时返回 null。 */
export function unionRange(segments: SegmentLike[]): DepthRange | null {
  if (!segments.length) return null
  const ordered = [...segments].sort((a, b) => a.top - b.top)
  let top = ordered[0].top
  let bottom = ordered[0].bottom
  for (let i = 1; i < ordered.length; i += 1) {
    const seg = ordered[i]
    if (Math.abs(seg.top - bottom) > 0.001) return null
    bottom = Math.max(bottom, seg.bottom)
  }
  return normalizeRange(top, bottom)
}

/** 一份材料的全部分界深度（含地表与孔底），用于两套边界比对。 */
export function boundaryDepths(segments: SegmentLike[]): number[] {
  const values = new Set<number>()
  segments.forEach((seg) => {
    values.add(roundDepth(seg.top))
    values.add(roundDepth(seg.bottom))
  })
  return [...values].sort((a, b) => a - b)
}

export interface BoundaryConflict {
  /** 第一套材料独有（或位置不同）的分界 */
  first: number
  /** 第二套材料对应的分界 */
  second: number
  /** 冲突两侧的层段深度区间，便于界面说明 */
  aroundUpper: DepthRange | null
  aroundLower: DepthRange | null
}

function nearestBoundary(depth: number, boundaries: number[]): number | null {
  if (!boundaries.length) return null
  return boundaries.reduce((best, current) =>
    Math.abs(current - depth) < Math.abs(best - depth) ? current : best,
  )
}

/**
 * 比对同一孔位两套分层边界，找出位置不一致的中间分界。
 * 例如 A 套在 40 处分界、B 套在 30 处分界，即返回 { first: 40, second: 30 }。
 */
export function findBoundaryConflicts(
  firstSegments: SegmentLike[],
  secondSegments: SegmentLike[],
): BoundaryConflict[] {
  const firstBounds = boundaryDepths(firstSegments)
  const secondBounds = boundaryDepths(secondSegments)
  const conflicts: BoundaryConflict[] = []
  const seen = new Set<string>()
  for (const depth of firstBounds) {
    const near = nearestBoundary(depth, secondBounds)
    if (near === null || Math.abs(near - depth) <= 0.01) continue
    // 只把“两套都在该深度附近存在分层”的中间分界算作冲突，跳过地表/孔底差异。
    const key = `${depth}>${near}`
    if (seen.has(key)) continue
    seen.add(key)
    const aroundUpper = firstSegments.find((s) => s.bottom === depth) ?? null
    const aroundLower = firstSegments.find((s) => s.top === depth) ?? null
    conflicts.push({ first: depth, second: near, aroundUpper: aroundUpper ? { top: aroundUpper.top, bottom: aroundUpper.bottom } : null, aroundLower: aroundLower ? { top: aroundLower.top, bottom: aroundLower.bottom } : null })
  }
  return conflicts.sort((a, b) => a.first - b.first)
}

export interface WriteOffLedgerEntry {
  sampleCode: string
  label: string
  weightG: number
  depth: number
  attributedRange: DepthRange
  interval: DepthRange
  at: string
}

export interface LedgerIssue {
  code: string
  message: string
}

/**
 * 核销台账校验：
 * 1) 同一样本原编号只能核销一次；
 * 2) 交叠区间不得对同一笔重量重复计重（按样本编号去重后，再检查区间交叠的计重）。
 */
export function verifyWriteOffLedger(entries: WriteOffLedgerEntry[]): LedgerIssue[] {
  const issues: LedgerIssue[] = []
  const byCode = new Map<string, WriteOffLedgerEntry[]>()
  entries.forEach((entry) => {
    const list = byCode.get(entry.sampleCode) ?? []
    list.push(entry)
    byCode.set(entry.sampleCode, list)
  })
  byCode.forEach((list, code) => {
    if (list.length > 1) {
      issues.push({ code, message: `样本原编号 ${code} 被重复核销 ${list.length} 次，交叠区间不得重复计重` })
    }
  })
  const unique = entries.filter(
    (entry, index) => entries.findIndex((other) => other.sampleCode === entry.sampleCode) === index,
  )
  for (let i = 0; i < unique.length; i += 1) {
    for (let j = i + 1; j < unique.length; j += 1) {
      const a = unique[i]
      const b = unique[j]
      if (a.sampleCode !== b.sampleCode && rangesOverlap(a.interval, b.interval)) {
        issues.push({
          code: `${a.sampleCode}/${b.sampleCode}`,
          message: `核销区间 ${formatRange(a.interval)} 与 ${formatRange(b.interval)} 交叠，需按样本原编号核对，不能重复计重`,
        })
      }
    }
  }
  return issues
}

/** 区间内累计已核销重量（克），按样本原编号去重。 */
export function summedWeightInRange(entries: WriteOffLedgerEntry[], range: DepthRange): number {
  const counted = new Set<string>()
  let total = 0
  for (const entry of entries) {
    if (counted.has(entry.sampleCode)) continue
    if (rangesOverlap(entry.interval, range)) {
      counted.add(entry.sampleCode)
      total += entry.weightG
    }
  }
  return roundDepth(total)
}
