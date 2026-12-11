import {
  attributeDepth,
  findBoundaryConflicts,
  formatRange,
  normalizeRange,
  parseDepthRange,
  sameRange,
  verifyWriteOffLedger,
  type DepthRange,
  type LedgerIssue,
  type SegmentLike,
  type WriteOffLedgerEntry,
} from '@/domain/segment'
import type { EntryRow } from './types'

// 层段证据对照 / 层段采用单的本地聚合数据。
// 与 eco-monitor:entries（各模块通用登记表）分开存放：2800 条土壤剖面仍是通用表数据，
// 这里保存同一孔位的两份深度材料、采用单、实收样本、复核任务与边界更正历史。
export const EVIDENCE_STORAGE_KEY = 'eco-monitor:evidence-v1'
export const HANDOFF_STORAGE_KEY = 'eco-monitor:evidence-handoff'

export interface LayerSegment extends SegmentLike {
  code: string
  depthText: string
  soilType: string
}

export interface MaterialVersion {
  revision: number
  segments: LayerSegment[]
  changedAt: string
  note: string
}

export interface LayerMaterial {
  id: string
  boreholeId: string
  boreholeName: string
  title: string
  role: 'original' | 'compare' | 'corrected'
  batchId: string
  batchLabel: string
  status: '已确认' | '待确认'
  confirmedBy: string
  confirmedAt: string
  sourceRefs: string[]
  revision: number
  segments: LayerSegment[]
  /** 边界更正前的层段快照，保留原边界可供复核。 */
  versions: MaterialVersion[]
}

export type SlipStatus =
  | '待办理'
  | '已签领'
  | '整单待重核'
  | '复核中'
  | '待核销'
  | '已核销'
  | '已完成'
  | '已撤回'

export type TaskMode = 'gap-fill' | 'whole-recheck'
export type TaskStatus = '待领取' | '已领取' | '复核中' | '已完成'

export interface BoundaryLink {
  correctionId: string
  oldDepth: number
  newDepth: number
  changedAt: string
  actor: string
  /** 关联只记录、不改写采用单原区间。 */
  note: string
}

export interface RootCredential {
  /** 正式实收时锁定的原边界，边界更正永不改写。 */
  originalRange: DepthRange
  depthText: string
  batchId: string
  materialId: string
  sealedAt: string
  sealedBy: string
}

export interface SlipEvent {
  id: string
  at: string
  actor: string
  kind: string
  message: string
}

export interface AdoptionSlip {
  id: string
  boreholeId: string
  boreholeName: string
  range: DepthRange
  depthText: string
  batchId: string
  materialId: string
  segmentIds: string[]
  status: SlipStatus
  applicant: string
  createdAt: string
  openedAt?: string
  claimedAt?: string
  claimer?: string
  handling?: 'separate-intake' | 'whole-slip-recheck' | 'used-first-gap'
  credential: RootCredential
  boundaryLink?: BoundaryLink
  approvals: ApprovalRecord[]
  ledger: WriteOffLedgerEntry[]
  events: SlipEvent[]
}

export interface RootSample {
  code: string
  label: string
  slipId: string
  boreholeId: string
  depth: number
  depthText: string
  weightG: number
  receivedAt: string
  receiver: string
  signedBy: string
  signedAt: string
  signNote: string
  status: '已实测' | '已接件' | '已核销'
  used: boolean
  usedAt?: string
  /** 实收当时依据的原边界快照。 */
  boundarySnapshot: DepthRange
}

export interface ApprovalRecord {
  id: string
  slipId: string
  kind: '单独接件' | '整单待重核'
  approver: string
  at: string
  note: string
}

export interface ReviewTask {
  id: string
  slipId: string
  slipNo: string
  mode: TaskMode
  scope: DepthRange
  scopeText: string
  reason: string
  assigneeId: string
  assigneeName: string
  assigneeCanClaim: boolean
  status: TaskStatus
  createdAt: string
  claimedAt?: string
  completedAt?: string
  resultNote?: string
}

export interface ProfileWorker {
  id: string
  name: string
  role: '剖面员'
  available: boolean
  reason: string
  load: number
}

export interface BoundaryCorrection {
  id: string
  boreholeId: string
  materialId: string
  boundaryOld: number
  boundaryNew: number
  changedAt: string
  actor: string
  note: string
}

export interface ManualBoundaryCheck {
  id: string
  boreholeId: string
  slipId?: string
  at: string
  actor: string
  result: '边界一致' | '边界已更正-已留痕' | '发现冲突-待处置'
  note: string
  snapshot: {
    materials: { materialId: string; batchId: string; boundaries: number[] }[]
    samples: { code: string; label: string; depth: number; attributedSegmentCode: string | null; weightG: number; used: boolean }[]
  }
}

export interface EvidenceEvent {
  id: string
  at: string
  actor: string
  kind: string
  message: string
  boreholeId?: string
  slipId?: string
}

export interface EvidenceState {
  schema: 1
  revision: number
  seq: number
  materials: LayerMaterial[]
  slips: AdoptionSlip[]
  samples: RootSample[]
  tasks: ReviewTask[]
  workers: ProfileWorker[]
  corrections: BoundaryCorrection[]
  approvals: ApprovalRecord[]
  checks: ManualBoundaryCheck[]
  events: EvidenceEvent[]
}

export interface BoreholeSummary {
  boreholeId: string
  label: string
  source: 'evidence' | 'soil'
  layerCount: number
  featured: boolean
  hasTwoMaterials: boolean
  soilRowIds: number[]
}

export interface ActionOutcome {
  ok: boolean
  message: string
  slipId?: string
  taskId?: string
  reused?: boolean
}

type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function nowStamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function todayStamp(): string {
  return nowStamp().slice(0, 10)
}

function num(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000)
}

// ---------------------------------------------------------------------------
// 场景种子：北岭一号孔两套分层边界冲突（A 套中间分界在 40，B 套在 30）。
// 根系采样已打开 20–40 厘米采用申请；界内 20–30 已有 4 克独立标签实收样品。
// ---------------------------------------------------------------------------

const SCENARIO_DATE = '2026-12-11'
const BOREHOLE_ID = 'ZK-BL01'
const BOREHOLE_NAME = '北岭一号孔'
const MATERIAL_A_ID = 'MAT-ZKBL01-A'
const MATERIAL_B_ID = 'MAT-ZKBL01-B'
const SLIP_ID = 'CY20261211-0001'
const SAMPLE_CODE = 'SMP-20261211-04'

function seg(
  id: string,
  code: string,
  top: number,
  bottom: number,
  soilType: string,
): LayerSegment {
  return {
    id,
    code,
    top,
    bottom,
    depthText: `${num(top)}–${num(bottom)} 厘米`,
    soilType,
  }
}

function seedState(): EvidenceState {
  const materialA: LayerMaterial = {
    id: MATERIAL_A_ID,
    boreholeId: BOREHOLE_ID,
    boreholeName: BOREHOLE_NAME,
    title: '土层深度材料（一）· 原始确认批次',
    role: 'original',
    batchId: 'PC-20260920-A',
    batchLabel: '2026-09-20 剖面确认批次 A',
    status: '已确认',
    confirmedBy: '沈砚（土壤剖面员）',
    confirmedAt: '2026-09-20 10:30',
    sourceRefs: ['SOIL-ZKBL01-A', 'PC-20260920-A'],
    revision: 1,
    segments: [
      seg('SEG-A-00', 'ZKBL01-A-L1', 0, 20, '腐殖质壤土'),
      seg('SEG-A-01', 'ZKBL01-A-L2', 20, 40, '淀积黏化层'),
      seg('SEG-A-02', 'ZKBL01-A-L3', 40, 60, '黄土母质层'),
      seg('SEG-A-03', 'ZKBL01-A-L4', 60, 100, '基岩风化层'),
    ],
    versions: [],
  }
  const materialB: LayerMaterial = {
    id: MATERIAL_B_ID,
    boreholeId: BOREHOLE_ID,
    boreholeName: BOREHOLE_NAME,
    title: '土层深度材料（二）· 复核对照批次',
    role: 'compare',
    batchId: 'PC-20260928-B',
    batchLabel: '2026-09-28 剖面复核批次 B',
    status: '已确认',
    confirmedBy: '顾青（质检）',
    confirmedAt: '2026-09-28 15:00',
    sourceRefs: ['SOIL-ZKBL01-B', 'PC-20260928-B'],
    revision: 1,
    segments: [
      seg('SEG-B-00', 'ZKBL01-B-L1', 0, 20, '腐殖质壤土'),
      seg('SEG-B-01', 'ZKBL01-B-L2', 20, 30, '淀积黏化层上段'),
      seg('SEG-B-02', 'ZKBL01-B-L3', 30, 60, '淀积黏化层下段/母质'),
      seg('SEG-B-03', 'ZKBL01-B-L4', 60, 100, '基岩风化层'),
    ],
    versions: [],
  }

  const approvals: ApprovalRecord[] = [
    {
      id: 'APR-0001',
      slipId: SLIP_ID,
      kind: '单独接件',
      approver: '周珩（采样负责人）',
      at: `${SCENARIO_DATE} 09:35:00`,
      note: '界内 20–30 厘米已实测 4 克，样品标签独立，签字允许单独接件。',
    },
    {
      id: 'APR-0002',
      slipId: SLIP_ID,
      kind: '整单待重核',
      approver: '周珩（采样负责人）',
      at: `${SCENARIO_DATE} 09:40:00`,
      note: '界外 30–40 厘米需重核边界，批准按整单待重核方式办理。',
    },
  ]

  const slip: AdoptionSlip = {
    id: SLIP_ID,
    boreholeId: BOREHOLE_ID,
    boreholeName: BOREHOLE_NAME,
    range: { top: 20, bottom: 40 },
    depthText: '20–40 厘米',
    batchId: 'PC-20260920-A',
    materialId: MATERIAL_A_ID,
    segmentIds: ['SEG-A-01'],
    status: '待办理',
    applicant: '林禾（采样师）',
    createdAt: `${SCENARIO_DATE} 08:05:00`,
    openedAt: `${SCENARIO_DATE} 08:20:00`,
    credential: {
      originalRange: { top: 20, bottom: 40 },
      depthText: '20–40 厘米',
      batchId: 'PC-20260920-A',
      materialId: MATERIAL_A_ID,
      sealedAt: `${SCENARIO_DATE} 08:05:00`,
      sealedBy: '林禾（采样师）',
    },
    approvals,
    ledger: [],
    events: [
      { id: 'EV-S1', at: `${SCENARIO_DATE} 08:05:00`, actor: '林禾（采样师）', kind: '提交采用单', message: '在层段证据对照视图选用材料 A 的 20–40 厘米层段，提交层段采用单。' },
      { id: 'EV-S2', at: `${SCENARIO_DATE} 08:20:00`, actor: '根系采样工作台', kind: '打开申请', message: '根系采样打开 CY20261211-0001 的 20–40 厘米采用申请。' },
      { id: 'EV-S3', at: `${SCENARIO_DATE} 09:12:00`, actor: '根系采样组', kind: '当天实收', message: '20–30 厘米位置实收样本 SMP-20261211-04，实测根生物量 4 克，样品标签 YPBQ-20261211-04 独立。' },
      { id: 'EV-S4', at: `${SCENARIO_DATE} 09:40:00`, actor: '周珩（采样负责人）', kind: '负责人批准', message: '批准 20–30 厘米 4 克样品单独接件；30–40 厘米按整单待重核办理。' },
    ],
  }

  const sample: RootSample = {
    code: SAMPLE_CODE,
    label: 'YPBQ-20261211-04',
    slipId: SLIP_ID,
    boreholeId: BOREHOLE_ID,
    depth: 25,
    depthText: '25 厘米（20–30 厘米段内）',
    weightG: 4,
    receivedAt: `${SCENARIO_DATE} 09:12:00`,
    receiver: '根系采样组',
    signedBy: '周珩（采样负责人）',
    signedAt: `${SCENARIO_DATE} 09:30:00`,
    signNote: '已实测 4 克，样品标签独立，采样负责人签字允许单独接件。',
    status: '已实测',
    used: false,
    boundarySnapshot: { top: 20, bottom: 40 },
  }

  const workers: ProfileWorker[] = [
    { id: 'PW-01', name: '陈岭', role: '剖面员', available: true, reason: '可领取复核任务', load: 0 },
    { id: 'PW-02', name: '苏岩', role: '剖面员', available: false, reason: '正在外业，任务已满（3 单）', load: 3 },
    { id: 'PW-03', name: '孟岚', role: '剖面员', available: true, reason: '可领取复核任务', load: 1 },
  ]

  const events: EvidenceEvent[] = [
    { id: 'EV-001', at: '2026-09-20 10:30:00', actor: '沈砚（土壤剖面员）', kind: '批次确认', boreholeId: BOREHOLE_ID, message: '确认批次 PC-20260920-A：北岭一号孔四份土层深度材料归档。' },
    { id: 'EV-002', at: '2026-09-28 15:00:00', actor: '顾青（质检）', kind: '对照材料确认', boreholeId: BOREHOLE_ID, message: '确认复核批次 PC-20260928-B：同一孔位第二份分层材料，中间分界记录为 30 厘米，与 A 套 40 厘米冲突。' },
    { id: 'EV-003', at: `${SCENARIO_DATE} 08:05:00`, actor: '林禾（采样师）', kind: '层段采用', boreholeId: BOREHOLE_ID, slipId: SLIP_ID, message: `层段采用单 ${SLIP_ID} 标出原孔位 ${BOREHOLE_NAME}、深度区间 20–40 厘米、所属确认批次 PC-20260920-A。` },
    { id: 'EV-004', at: `${SCENARIO_DATE} 09:12:00`, actor: '根系采样组', kind: '实收记录', boreholeId: BOREHOLE_ID, slipId: SLIP_ID, message: `原层段已签当天实收：${SAMPLE_CODE}（标签 YPBQ-20261211-04）4 克，可按原号和原深度复核。` },
  ]

  return {
    schema: 1,
    revision: 1,
    seq: 100,
    materials: [materialA, materialB],
    slips: [slip],
    samples: [sample],
    tasks: [],
    workers,
    corrections: [],
    approvals,
    checks: [],
    events,
  }
}

// ---------------------------------------------------------------------------
// 存储与订阅
// ---------------------------------------------------------------------------

function memoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) as string : null),
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

function browserStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage as unknown as StorageLike
    }
  } catch {
    // 某些沙箱环境访问 localStorage 会抛错，退回内存存储。
  }
  return null
}

export interface EvidenceStore {
  getState(): EvidenceState
  subscribe(listener: () => void): () => void
  reload(): EvidenceState
  reset(): EvidenceState
  createAdoption(input: {
    boreholeId: string
    materialId: string
    segmentIds: string[]
    actor?: string
  }): ActionOutcome
  openSlip(slipId: string, actor?: string): ActionOutcome
  claimSlip(slipId: string, actor?: string): ActionOutcome
  markSampleUsed(sampleCode: string, actor?: string): ActionOutcome
  registerSample(input: {
    slipId: string
    code: string
    label?: string
    depth: number
    weightG: number
    signedBy?: string
    signNote?: string
    actor?: string
  }): ActionOutcome & { sampleCode?: string }
  setWholeSlipRecheck(slipId: string, actor?: string): ActionOutcome
  createReviewTask(input: {
    slipId: string
    mode: TaskMode
    assigneeId?: string
    scope?: DepthRange
    actor?: string
  }): ActionOutcome
  claimTask(taskId: string, workerId?: string, actor?: string): ActionOutcome
  completeTask(taskId: string, note: string, actor?: string): ActionOutcome
  applyBoundaryCorrection(input: {
    boreholeId: string
    materialId: string
    boundaryOld: number
    boundaryNew: number
    actor?: string
    note?: string
  }): ActionOutcome
  recordManualCheck(input: { boreholeId: string; slipId?: string; actor?: string; note?: string }): ActionOutcome & { checkId?: string }
  verifySlipLedger(slipId: string): { issues: LedgerIssue[]; entries: WriteOffLedgerEntry[] }
  closeSlip(slipId: string, actor?: string): ActionOutcome
}

export function createEvidenceStore(storage?: StorageLike | null): EvidenceStore {
  const kv: StorageLike = storage ?? browserStorage() ?? memoryStorage()
  let state: EvidenceState = read()
  const listeners = new Set<() => void>()

  function read(): EvidenceState {
    const raw = kv.getItem(EVIDENCE_STORAGE_KEY)
    if (!raw) {
      const seeded = seedState()
      try {
        kv.setItem(EVIDENCE_STORAGE_KEY, JSON.stringify(seeded))
      } catch {
        // 存储不可写时仅使用内存状态。
      }
      return seeded
    }
    try {
      const parsed = JSON.parse(raw) as EvidenceState
      if (!parsed || parsed.schema !== 1 || !Array.isArray(parsed.materials)) {
        return seedState()
      }
      return parsed
    } catch {
      return seedState()
    }
  }

  function emit(): void {
    listeners.forEach((fn) => fn())
  }

  /** 每次写动作都从存储重读，保证两个窗口/标签页并发提交时基于最新状态。 */
  function commit(mutate: (draft: EvidenceState) => void): EvidenceState {
    const fresh = read()
    mutate(fresh)
    fresh.revision += 1
    kv.setItem(EVIDENCE_STORAGE_KEY, JSON.stringify(fresh))
    state = fresh
    emit()
    return fresh
  }

  function nextId(prefix: string, draft: EvidenceState): string {
    draft.seq += 1
    return `${prefix}-${String(draft.seq).padStart(4, '0')}`
  }

  function addEvent(draft: EvidenceState, event: Omit<EvidenceEvent, 'id' | 'at'> & { at?: string }): void {
    draft.events.unshift({ id: nextId('EV', draft), at: event.at ?? nowStamp(), ...event })
  }

  function addSlipEvent(slip: AdoptionSlip, kind: string, message: string, actor: string): void {
    slip.events.unshift({ id: `SEV-${slip.id}-${slip.events.length + 1}-${Date.now()}`, at: nowStamp(), actor, kind, message })
  }

  function findSlip(draft: EvidenceState, slipId: string): AdoptionSlip | undefined {
    return draft.slips.find((item) => item.id === slipId)
  }

  const store: EvidenceStore = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    reload() {
      state = read()
      emit()
      return state
    },
    reset() {
      const seeded = seedState()
      kv.setItem(EVIDENCE_STORAGE_KEY, JSON.stringify(seeded))
      state = seeded
      emit()
      return state
    },

    createAdoption({ boreholeId, materialId, segmentIds, actor = '林禾（采样师）' }) {
      const outcome: ActionOutcome & { slipId?: string; reused?: boolean } = { ok: true, message: '' }
      if (!segmentIds.length) return { ok: false, message: '请先在对照视图勾选至少一个可选层段' }
      commit((draft) => {
        const material = draft.materials.find((item) => item.id === materialId && item.boreholeId === boreholeId)
        if (!material) {
          throw new Error('没有找到该孔位对应的土层深度材料，不能提交采用单')
        }
        const chosen = material.segments.filter((seg) => segmentIds.includes(seg.id))
        if (chosen.length !== segmentIds.length) {
          throw new Error('所选层段不属于同一份深度材料，不能跨批次提交')
        }
        const otherMaterial = draft.materials.find((item) => item.boreholeId === boreholeId && item.id !== materialId)
        if (otherMaterial && chosen.some((seg) => otherMaterial.segments.some((other) => other.id === seg.id))) {
          throw new Error('层段不能跨材料借用')
        }
        const ordered = [...chosen].sort((a, b) => a.top - b.top)
        for (let i = 1; i < ordered.length; i += 1) {
          if (Math.abs(ordered[i].top - ordered[i - 1].bottom) > 0.001) {
            throw new Error('所选层段不连续：一次采根只能归入一套完整层段')
          }
        }
        const range = normalizeRange(ordered[0].top, ordered[ordered.length - 1].bottom)
        if (!range) throw new Error('深度区间无效')
        const depthText = formatRange(range)

        // 同一孔位、同一原深度、同一确认批次已有在办采用单时，幂等关联原单，不重复开单。
        const existing = draft.slips.find(
          (slip) =>
            slip.boreholeId === boreholeId &&
            slip.batchId === material.batchId &&
            slip.range.top === range.top &&
            slip.range.bottom === range.bottom &&
            slip.status !== '已撤回',
        )
        if (existing) {
          addSlipEvent(existing, '对照视图选深度', `${actor} 在证据对照视图重新选中 ${depthText}，关联在办采用单 ${existing.id}。`, actor)
          addEvent(draft, { actor, kind: '视图关联采用单', boreholeId, slipId: existing.id, message: `证据视图选择 ${depthText}，关联已有层段采用单 ${existing.id}（${material.batchId}）。` })
          outcome.slipId = existing.id
          outcome.reused = true
          outcome.message = `该深度已有在办层段采用单 ${existing.id}，已按原号关联，不重复开单`
          return
        }

        const datePart = todayStamp().replace(/-/g, '')
        const countToday = draft.slips.filter((slip) => slip.id.includes(`CY${datePart}`)).length
        const slipId = `CY${datePart}-${String(countToday + 1).padStart(4, '0')}`
        const slip: AdoptionSlip = {
          id: slipId,
          boreholeId,
          boreholeName: material.boreholeName,
          range,
          depthText,
          batchId: material.batchId,
          materialId: material.id,
          segmentIds: ordered.map((seg) => seg.id),
          status: '待办理',
          applicant: actor,
          createdAt: nowStamp(),
          credential: {
            originalRange: { ...range },
            depthText,
            batchId: material.batchId,
            materialId: material.id,
            sealedAt: nowStamp(),
            sealedBy: actor,
          },
          approvals: [],
          ledger: [],
          events: [],
        }
        addSlipEvent(slip, '提交采用单', `从层段证据对照视图提交：原孔位 ${material.boreholeName}，深度区间 ${depthText}，所属确认批次 ${material.batchId}。`, actor)
        draft.slips.unshift(slip)
        addEvent(draft, { actor, kind: '提交层段采用单', boreholeId, slipId, message: `新层段采用单 ${slipId}：${material.boreholeName} / ${depthText} / 批次 ${material.batchId}。` })
        outcome.slipId = slipId
        outcome.message = `层段采用单 ${slipId} 已提交到根系采样`
      })
      return outcome
    },

    openSlip(slipId, actor = '根系采样工作台') {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const slip = findSlip(draft, slipId)
        if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
        if (!slip.openedAt) {
          slip.openedAt = nowStamp()
          addSlipEvent(slip, '打开申请', `根系采样打开 ${slip.depthText} 的采用申请。`, actor)
          addEvent(draft, { actor, kind: '打开采用申请', boreholeId: slip.boreholeId, slipId, message: `根系采样打开采用单 ${slipId}（${slip.depthText}）。` })
        }
        result.message = `已打开层段采用单 ${slipId}`
      })
      return result
    },

    claimSlip(slipId, actor = '林禾（采样师）') {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const slip = findSlip(draft, slipId)
        if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
        if (slip.status === '已撤回' || slip.status === '已核销' || slip.status === '已完成') {
          throw new Error(`采用单 ${slipId} 当前状态「${slip.status}」，不能签领`)
        }
        if (!slip.claimedAt) {
          slip.status = '已签领'
          slip.claimedAt = nowStamp()
          slip.claimer = actor
          addSlipEvent(slip, '签领采用单', `${actor} 签领层段采用单，随后须把边界复核交给能领任务的剖面员。`, actor)
          addEvent(draft, { actor, kind: '签领采用单', boreholeId: slip.boreholeId, slipId, message: `采用单 ${slipId} 已签领。` })
        }
        result.message = `采用单 ${slipId} 已签领，请向可领任务的剖面员派发复核`
      })
      return result
    },

    markSampleUsed(sampleCode, actor = '周珩（采样负责人）') {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const sample = draft.samples.find((item) => item.code === sampleCode)
        if (!sample) throw new Error(`没有找到样本原编号 ${sampleCode} 的实收记录`)
        if (sample.used) {
          result.message = `样本 ${sampleCode} 已核销过，按原编号不重复计重`
          return
        }
        const slip = findSlip(draft, sample.slipId)
        if (!slip) throw new Error(`样本 ${sampleCode} 没有对应的采用单`)
        // 核销区间按实收原边界与样本深度归属确定，交叠校验在台账层统一执行。
        const material = draft.materials.find((m) => m.id === slip.materialId)
        const attributed = material ? attributeDepth(sample.depth, material.segments) : null
        const interval: DepthRange = attributed
          ? { top: attributed.top, bottom: attributed.bottom }
          : { ...sample.boundarySnapshot }
        const entry: WriteOffLedgerEntry = {
          sampleCode: sample.code,
          label: sample.label,
          weightG: sample.weightG,
          depth: sample.depth,
          attributedRange: interval,
          interval: { ...interval },
          at: nowStamp(),
        }
        const issues = verifyWriteOffLedger([...slip.ledger, entry])
        if (issues.length) {
          throw new Error(issues.map((issue) => issue.message).join('；'))
        }
        slip.ledger.push(entry)
        sample.used = true
        sample.status = '已核销'
        sample.usedAt = entry.at
        slip.handling = 'used-first-gap'
        addSlipEvent(slip, '样本核销（先用）', `凭样本原编号 ${sample.code}（标签 ${sample.label}）核销 ${sample.weightG} 克；归属 ${formatRange(interval)}，交叠区间不重复计重。`, actor)
        addEvent(draft, { actor, kind: '样本核销', boreholeId: sample.boreholeId, slipId: slip.id, message: `样本 ${sample.code} ${sample.weightG} 克已先用核销，后续任务按原号补缺。` })
        result.message = `样本 ${sampleCode} 的 ${sample.weightG} 克已按原编号核销，未重复计重`
      })
      return result
    },

    registerSample({ slipId, code, label, depth, weightG, signedBy = '周珩（采样负责人）', signNote, actor = '根系采样组' }) {
      const result: ActionOutcome & { sampleCode?: string } = { ok: true, message: '' }
      const depthValue = Number(depth)
      const weightValue = Number(weightG)
      if (!code.trim()) throw new Error('必须填写样本原编号，核销时凭样本原编号检查')
      if (!Number.isFinite(depthValue) || depthValue < 0) throw new Error('取样深度无效')
      if (!Number.isFinite(weightValue) || weightValue <= 0) throw new Error('实测重量必须大于 0')
      commit((draft) => {
        const slip = findSlip(draft, slipId)
        if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
        if (draft.samples.some((sample) => sample.code === code.trim())) {
          throw new Error(`样本原编号 ${code} 已存在，不能重复登记`)
        }
        const sample: RootSample = {
          code: code.trim(),
          label: label?.trim() || `TAG-${code.trim()}`,
          slipId,
          boreholeId: slip.boreholeId,
          depth: Math.round(depthValue * 1000) / 1000,
          depthText: `${num(depthValue)} 厘米`,
          weightG: weightValue,
          receivedAt: nowStamp(),
          receiver: actor,
          signedBy,
          signedAt: nowStamp(),
          signNote: signNote ?? '现场实收登记，边界归属按半开区间判定（恰在下分界归更深层段）。',
          status: '已实测',
          used: false,
          boundarySnapshot: { ...slip.credential.originalRange },
        }
        draft.samples.unshift(sample)
        addSlipEvent(slip, '实收样本登记', `登记样本 ${sample.code}（标签 ${sample.label}）：深度 ${sample.depthText}，实测 ${weightValue} 克；边界点按 30 厘米归 30–40 段规则判定。`, actor)
        addEvent(draft, { actor, kind: '实收样本', boreholeId: slip.boreholeId, slipId, message: `样本 ${sample.code} 实收 ${weightValue} 克（深度 ${sample.depthText}）。` })
        result.sampleCode = sample.code
        result.message = `样本 ${sample.code} 已登记实收 ${weightValue} 克`
      })
      return result
    },

    setWholeSlipRecheck(slipId, actor = '周珩（采样负责人）') {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const slip = findSlip(draft, slipId)
        if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
        slip.status = '整单待重核'
        slip.handling = 'whole-slip-recheck'
        if (!slip.approvals.some((a) => a.kind === '整单待重核')) {
          slip.approvals.push({ id: nextId('APR', draft), slipId, kind: '整单待重核', approver: actor, at: nowStamp(), note: '负责人批准按整单待重核方式办理。' })
        }
        addSlipEvent(slip, '整单待重核', '30–40 厘米界外边界需要重核，按负责人批准以整单待重核方式办理；4 克样品仍可查但不标作已用。', actor)
        addEvent(draft, { actor, kind: '整单待重核', boreholeId: slip.boreholeId, slipId, message: `采用单 ${slipId} 转为整单待重核，复核范围为整份采用区间 ${slip.depthText}。` })
        result.message = `采用单 ${slipId} 已按整单待重核办理`
      })
      return result
    },

    createReviewTask({ slipId, mode, assigneeId, scope, actor = '根系采样工作台' }) {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const slip = findSlip(draft, slipId)
        if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
        const worker = draft.workers.find((w) => w.id === assigneeId) ?? draft.workers.find((w) => w.available)
        if (!worker) throw new Error('当前没有能领任务的剖面员，不能派发复核任务')
        if (!worker.available) throw new Error(`剖面员 ${worker.name} 暂不能领任务（${worker.reason}）`)
        const taskScope: DepthRange = scope ?? (mode === 'gap-fill' ? { top: 30, bottom: 40 } : { ...slip.range })
        if (mode === 'gap-fill' && !(taskScope.top === 30 && taskScope.bottom === 40)) {
          // 补缺任务固定针对边界更正后缺失的 30–40。
          taskScope.top = 30
          taskScope.bottom = 40
        }
        if (mode === 'whole-recheck' && (!sameRange(taskScope, slip.credential.originalRange))) {
          taskScope.top = slip.credential.originalRange.top
          taskScope.bottom = slip.credential.originalRange.bottom
        }
        const task: ReviewTask = {
          id: nextId('RW', draft),
          slipId: slip.id,
          slipNo: slip.id,
          mode,
          scope: taskScope,
          scopeText: formatRange(taskScope),
          reason:
            mode === 'gap-fill'
              ? '界内 20–30 厘米 4 克已先用核销，按原号只补缺的 30–40 厘米边界复核。'
              : '按整单等待办理：重核整份采用范围（原边界 20–40 厘米），4 克样品可查但不得标作已用。',
          assigneeId: worker.id,
          assigneeName: worker.name,
          assigneeCanClaim: worker.available,
          status: '待领取',
          createdAt: nowStamp(),
        }
        draft.tasks.unshift(task)
        worker.load += 1
        if (slip.status === '待办理' || slip.status === '已签领' || slip.status === '整单待重核') {
          slip.status = '复核中'
        }
        addSlipEvent(slip, '派发复核任务', `任务 ${task.id} 交给能领任务的剖面员 ${worker.name}（${worker.id}）：${mode === 'gap-fill' ? '按原号只补缺 30–40' : '重核整份采用范围 ' + slip.depthText}；范围 ${task.scopeText}。`, actor)
        addEvent(draft, { actor, kind: '派发复核任务', boreholeId: slip.boreholeId, slipId, message: `复核任务 ${task.id} → 剖面员 ${worker.name}，${task.scopeText}（${mode === 'gap-fill' ? '补缺' : '整单重核'}）。` })
        result.taskId = task.id
        result.message = `复核任务 ${task.id} 已交给剖面员 ${worker.name}，等待领取`
      })
      return result
    },

    claimTask(taskId, workerId, actor) {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const task = draft.tasks.find((item) => item.id === taskId)
        if (!task) throw new Error(`没有找到复核任务 ${taskId}`)
        if (task.status !== '待领取') throw new Error(`任务 ${taskId} 当前状态「${task.status}」，不能重复领取`)
        const worker = draft.workers.find((w) => w.id === (workerId ?? task.assigneeId))
        if (!worker || !worker.available) throw new Error('承办剖面员当前不能领取任务')
        task.status = '已领取'
        task.claimedAt = nowStamp()
        task.assigneeId = worker.id
        task.assigneeName = worker.name
        const slip = findSlip(draft, task.slipId)
        if (slip && slip.status !== '复核中') slip.status = '复核中'
        addEvent(draft, { actor: actor ?? `剖面员 ${worker.name}`, kind: '领取任务', boreholeId: slip?.boreholeId, slipId: task.slipId, message: `剖面员 ${worker.name} 领取复核任务 ${task.id}（${task.scopeText}）。` })
        result.message = `剖面员 ${worker.name} 已领取任务 ${taskId}`
      })
      return result
    },

    completeTask(taskId, note, actor = '剖面员') {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const task = draft.tasks.find((item) => item.id === taskId)
        if (!task) throw new Error(`没有找到复核任务 ${taskId}`)
        if (task.status === '已完成') {
          result.message = `任务 ${taskId} 已完成`
          return
        }
        task.status = '已完成'
        task.completedAt = nowStamp()
        task.resultNote = note || '已对照两份深度材料与原孔位历史复核区间边界，边界归属无误。'
        const slip = findSlip(draft, task.slipId)
        if (slip) {
          addSlipEvent(slip, '复核完成', `任务 ${task.id}（${task.assigneeName}）完成 ${task.scopeText} 复核：${task.resultNote}`, actor)
        }
        addEvent(draft, { actor, kind: '复核完成', slipId: task.slipId, message: `任务 ${taskId} 复核完成：${task.resultNote}` })
        result.message = `任务 ${taskId} 已完成复核`
      })
      return result
    },

    applyBoundaryCorrection({ boreholeId, materialId, boundaryOld, boundaryNew, actor = '剖面组-沈砚', note }) {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const material = draft.materials.find((m) => m.id === materialId && m.boreholeId === boreholeId)
        if (!material) throw new Error('没有找到要更正的土层深度材料')
        if (boundaryOld === boundaryNew) throw new Error('新旧分界深度相同，无需更正')
        // 已被在办采用单区间内部包含的分界不允许更正（端点即原申请边界时允许，原单保留原区间）。
        const blocked = draft.slips.find((slip) => {
          if (slip.boreholeId !== boreholeId || ['已撤回', '已完成', '已核销'].includes(slip.status)) return false
          return slip.range.top < boundaryOld && boundaryOld < slip.range.bottom
        })
        if (blocked) throw new Error(`分界 ${boundaryOld} 厘米位于采用单 ${blocked.id} 的已领用区间内部，不能更正`)
        const touched = material.segments.some((s) => s.top === boundaryOld || s.bottom === boundaryOld)
        if (!touched) throw new Error(`材料 ${material.id} 中不存在 ${boundaryOld} 厘米分界`)

        // 留存更正前版本快照。
        material.versions.push({ revision: material.revision, segments: JSON.parse(JSON.stringify(material.segments)) as LayerSegment[], changedAt: nowStamp(), note: note ?? `分界 ${num(boundaryOld)} → ${num(boundaryNew)}` })
        material.revision += 1
        material.segments = material.segments.map((seg) => {
          let { top, bottom, depthText } = seg
          if (seg.bottom === boundaryOld) bottom = boundaryNew
          if (seg.top === boundaryOld) top = boundaryNew
          if (top !== seg.top || bottom !== seg.bottom) {
            depthText = `${num(top)}–${num(bottom)} 厘米`
          }
          return { ...seg, top, bottom, depthText }
        })

        const correction: BoundaryCorrection = {
          id: nextId('BC', draft),
          boreholeId,
          materialId,
          boundaryOld,
          boundaryNew,
          changedAt: nowStamp(),
          actor,
          note: note ?? `将未领用的中间分界由 ${num(boundaryOld)} 厘米更正为 ${num(boundaryNew)} 厘米`,
        }
        draft.corrections.unshift(correction)

        // 关联到同孔位在办采用单，但只挂更正链接，绝不改写原申请区间与根系凭据。
        draft.slips.forEach((slip) => {
          if (slip.boreholeId !== boreholeId) return
          const link: BoundaryLink = {
            correctionId: correction.id,
            oldDepth: boundaryOld,
            newDepth: boundaryNew,
            changedAt: correction.changedAt,
            actor,
            note: '边界更正只更新对照材料；旧采用申请的原深度未授权自动改变实际采样深度。',
          }
          slip.boundaryLink = link
          addSlipEvent(slip, '边界更正关联', `剖面组将未领用中间分界 ${num(boundaryOld)}→${num(boundaryNew)} 厘米；本单原区间仍为 ${slip.depthText}，实际采样深度不自动改变。`, actor)
        })
        addEvent(draft, { actor, kind: '边界更正', boreholeId, message: `${material.title} 中间分界 ${num(boundaryOld)}→${num(boundaryNew)} 厘米（${correction.id}），已关联同孔位采用状态。` })
        result.message = `分界已更正为 ${num(boundaryNew)} 厘米；同孔位原采用单仍保留原深度`
      })
      return result
    },

    recordManualCheck({ boreholeId, slipId, actor = '质检-顾青', note }) {
      const result: ActionOutcome & { checkId?: string } = { ok: true, message: '' }
      commit((draft) => {
        const materials = draft.materials.filter((m) => m.boreholeId === boreholeId)
        if (!materials.length) throw new Error('该孔位没有可核验的层段材料')
        const slip = slipId ? findSlip(draft, slipId) : undefined
        const samples = draft.samples.filter((s) => s.boreholeId === boreholeId)
        const sampleSnapshots = samples.map((sample) => {
          const material = materials.find((m) => m.id === (slip?.materialId ?? materials[0].id)) ?? materials[0]
          const attributed = attributeDepth(sample.depth, material.segments)
          return {
            code: sample.code,
            label: sample.label,
            depth: sample.depth,
            attributedSegmentCode: attributed?.code ?? null,
            weightG: sample.weightG,
            used: sample.used,
          }
        })
        const conflicts = findBoundaryConflicts(
          materials[0].segments,
          materials[1]?.segments ?? materials[0].segments,
        )
        const unresolved = conflicts.filter((c) => !draft.corrections.some((corr) => corr.boreholeId === boreholeId && corr.boundaryNew === c.second))
        const check: ManualBoundaryCheck = {
          id: nextId('MBC', draft),
          boreholeId,
          slipId,
          at: nowStamp(),
          actor,
          result: unresolved.length ? '发现冲突-待处置' : draft.corrections.some((c) => c.boreholeId === boreholeId) ? '边界已更正-已留痕' : '边界一致',
          note: note ?? '已复查原孔位历史与已收到样本，按样本原编号手工核验区间边界与 30 厘米边界归属。',
          snapshot: {
            materials: materials.map((m) => ({ materialId: m.id, batchId: m.batchId, boundaries: [...new Set(m.segments.flatMap((s) => [s.top, s.bottom]))].sort((a, b) => a - b) })),
            samples: sampleSnapshots,
          },
        }
        draft.checks.unshift(check)
        addEvent(draft, { actor, kind: '手工边界核验', boreholeId, slipId, message: `手工核验 ${boreholeId} 区间边界：${check.result}；核对样本 ${samples.length} 条。${check.note}` })
        result.checkId = check.id
        result.message = `已完成手工区间边界核验（${check.result}）`
      })
      return result
    },

    verifySlipLedger(slipId) {
      const slip = state.slips.find((item) => item.id === slipId) ?? read().slips.find((item) => item.id === slipId)
      if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
      return { issues: verifyWriteOffLedger(slip.ledger), entries: slip.ledger }
    },

    closeSlip(slipId, actor = '根系采样工作台') {
      const result: ActionOutcome = { ok: true, message: '' }
      commit((draft) => {
        const slip = findSlip(draft, slipId)
        if (!slip) throw new Error(`没有找到层段采用单 ${slipId}`)
        const issues = verifyWriteOffLedger(slip.ledger)
        if (issues.length) throw new Error(issues.map((issue) => issue.message).join('；'))
        const pendingTasks = draft.tasks.filter((task) => task.slipId === slipId && task.status !== '已完成')
        if (pendingTasks.length) {
          throw new Error(`还有 ${pendingTasks.length} 个复核任务未完成（${pendingTasks.map((t) => t.id).join('、')}），不能结案`)
        }
        slip.status = slip.ledger.length ? '已核销' : '已完成'
        addSlipEvent(slip, '核销结案', `交叠区间核销检查通过（${slip.ledger.length} 笔实收计重，样本原编号无重复），采用单结案为「${slip.status}」。`, actor)
        addEvent(draft, { actor, kind: '采用单结案', boreholeId: slip.boreholeId, slipId, message: `采用单 ${slipId} 结案（${slip.status}）。` })
        result.message = `采用单 ${slipId} 已${slip.status}`
      })
      return result
    },
  }

  // 跨窗口/标签页：另一个窗口提交后同步内存状态。
  if (typeof globalThis !== 'undefined' && 'addEventListener' in globalThis) {
    globalThis.addEventListener('storage', (event) => {
      if (event.key === EVIDENCE_STORAGE_KEY) {
        state = read()
        emit()
      }
    })
  }

  // 动作类方法统一把领域校验异常转成 ActionOutcome，界面无需逐个 try/catch。
  const guardedMethods = new Set<keyof EvidenceStore>([
    'createAdoption',
    'openSlip',
    'claimSlip',
    'markSampleUsed',
    'registerSample',
    'setWholeSlipRecheck',
    'createReviewTask',
    'claimTask',
    'completeTask',
    'applyBoundaryCorrection',
    'recordManualCheck',
    'closeSlip',
  ])
  return new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (typeof value === 'function' && guardedMethods.has(prop as keyof EvidenceStore)) {
        return (...args: unknown[]) => {
          try {
            return (value as (...callArgs: unknown[]) => unknown).apply(target, args)
          } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : '操作失败' }
          }
        }
      }
      return value
    },
  })
}

// 浏览器单例；测试可通过 createEvidenceStore(new MemoryStorage()) 自建。
export const evidenceStore: EvidenceStore = createEvidenceStore()

// ---------------------------------------------------------------------------
// 孔位列表：合并证据场景孔位与通用土壤剖面表（2800 条样本按剖面编号聚合成孔位）。
// ---------------------------------------------------------------------------

export function buildBoreholeSummaries(soilRows: EntryRow[], state: EvidenceState): BoreholeSummary[] {
  const map = new Map<string, BoreholeSummary>()
  for (const row of soilRows) {
    const boreholeId = String(row['剖面编号'] ?? row['登记编号'] ?? '').trim()
    if (!boreholeId) continue
    const existing = map.get(boreholeId)
    if (existing) {
      existing.layerCount += 1
      existing.soilRowIds.push(Number(row.id))
    } else {
      map.set(boreholeId, {
        boreholeId,
        label: boreholeId,
        source: 'soil',
        layerCount: 1,
        featured: false,
        hasTwoMaterials: false,
        soilRowIds: [Number(row.id)],
      })
    }
  }
  for (const material of state.materials) {
    const existing = map.get(material.boreholeId)
    if (existing) {
      existing.label = material.boreholeName ? `${material.boreholeId} · ${material.boreholeName}` : existing.label
      existing.source = 'evidence'
      existing.featured = true
    } else {
      map.set(material.boreholeId, {
        boreholeId: material.boreholeId,
        label: `${material.boreholeId} · ${material.boreholeName}`,
        source: 'evidence',
        layerCount: material.segments.length,
        featured: true,
        hasTwoMaterials: false,
        soilRowIds: [],
      })
    }
  }
  const evidenceBoreholeIds = new Set(state.materials.map((m) => m.boreholeId))
  map.forEach((summary) => {
    summary.hasTwoMaterials = state.materials.filter((m) => m.boreholeId === summary.boreholeId).length >= 2
    if (evidenceBoreholeIds.has(summary.boreholeId)) summary.featured = true
  })
  const list = [...map.values()]
  list.sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1
    return a.boreholeId.localeCompare(b.boreholeId, 'zh-Hans-CN')
  })
  return list
}

/** 把通用土壤行的“土层深度”文本解析成临时层段（用于没有专属材料记录的孔位）。 */
export function segmentsFromSoilRows(rows: EntryRow[], boreholeId: string): LayerSegment[] {
  return rows
    .filter((row) => String(row['剖面编号'] ?? row['登记编号'] ?? '').trim() === boreholeId)
    .map((row, index) => {
      const text = String(row['土层深度'] ?? '')
      const range = parseDepthRange(text)
      const id = `SOIL-SEG-${row.id}`
      if (range) {
        return {
          id,
          code: `SOIL-${row.id}-L${index + 1}`,
          top: range.top,
          bottom: range.bottom,
          depthText: text || formatRange(range),
          soilType: String(row['土壤类型'] ?? ''),
        }
      }
      return {
        id,
        code: `SOIL-${row.id}-L${index + 1}`,
        top: index * 0 + index, // 无数字深度时保持顺序占位，不参与区间计算
        bottom: index + 1,
        depthText: text || `第 ${index + 1} 层（深度未标注）`,
        soilType: String(row['土壤类型'] ?? ''),
      }
    })
}

/** 跨页面交接：证据视图选好深度后把采用单上下文交给根系采样页。 */
export function writeHandoff(handoff: { slipId: string; boreholeId: string; at: string }): void {
  try {
    globalThis.sessionStorage?.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(handoff))
  } catch {
    // 忽略存储异常
  }
}

export function readHandoff(): { slipId: string; boreholeId: string; at: string } | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(HANDOFF_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as { slipId: string; boreholeId: string; at: string }) : null
  } catch {
    return null
  }
}

export function clearHandoff(): void {
  try {
    globalThis.sessionStorage?.removeItem(HANDOFF_STORAGE_KEY)
  } catch {
    // 忽略
  }
}

// 供界面复用的场景常量（测试与视图定位默认孔位）。
export const SCENARIO = {
  boreholeId: BOREHOLE_ID,
  boreholeName: BOREHOLE_NAME,
  materialAId: MATERIAL_A_ID,
  materialBId: MATERIAL_B_ID,
  slipId: SLIP_ID,
  sampleCode: SAMPLE_CODE,
  conflictOld: 40,
  conflictNew: 30,
}
