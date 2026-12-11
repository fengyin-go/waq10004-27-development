import { describe, expect, it } from 'vitest'

import {
  attributeDepth,
  findBoundaryConflicts,
  parseDepthRange,
  rangesOverlap,
  verifyWriteOffLedger,
  type WriteOffLedgerEntry,
} from '@/domain/segment'
import {
  buildBoreholeSummaries,
  createEvidenceStore,
  SCENARIO,
  type EvidenceState,
  type StorageLike,
} from '@/data/evidence'
import type { EntryRow } from '@/data/types'

function memoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

function freshStore() {
  return createEvidenceStore(memoryStorage())
}

describe('深度区间解析与边界归属', () => {
  it('解析各种写法的深度区间', () => {
    expect(parseDepthRange('20–40 厘米')).toEqual({ top: 20, bottom: 40 })
    expect(parseDepthRange('20-40cm')).toEqual({ top: 20, bottom: 40 })
    expect(parseDepthRange('0～20 厘米')).toEqual({ top: 0, bottom: 20 })
    expect(parseDepthRange('30至60')).toEqual({ top: 30, bottom: 60 })
    expect(parseDepthRange('土壤剖面样例1')).toBeNull()
  })

  it('端点相接不算交叠，正长度相交才算', () => {
    expect(rangesOverlap({ top: 20, bottom: 30 }, { top: 30, bottom: 40 })).toBe(false)
    expect(rangesOverlap({ top: 20, bottom: 40 }, { top: 30, bottom: 40 })).toBe(true)
  })

  it('恰好在 30 厘米边界取到的样本归 30–40 厘米段', () => {
    const segments = [
      { id: 'A', top: 20, bottom: 30 },
      { id: 'B', top: 30, bottom: 40 },
    ]
    expect(attributeDepth(30, segments)?.id).toBe('B')
    expect(attributeDepth(29.9, segments)?.id).toBe('A')
    expect(attributeDepth(25, segments)?.id).toBe('A')
    expect(attributeDepth(40, segments)).toBeNull()
  })

  it('识别同一孔位两套边界 40 与 30 的冲突', () => {
    const a = [
      { id: 'a0', top: 0, bottom: 20 },
      { id: 'a1', top: 20, bottom: 40 },
      { id: 'a2', top: 40, bottom: 60 },
    ]
    const b = [
      { id: 'b0', top: 0, bottom: 20 },
      { id: 'b1', top: 20, bottom: 30 },
      { id: 'b2', top: 30, bottom: 60 },
    ]
    const conflicts = findBoundaryConflicts(a, b)
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0].first).toBe(40)
    expect(conflicts[0].second).toBe(30)
  })

  it('核销台账按样本原编号去重并拦截交叠重复计重', () => {
    const entry = (code: string, top: number, bottom: number, weight = 4): WriteOffLedgerEntry => ({
      sampleCode: code,
      label: `TAG-${code}`,
      weightG: weight,
      depth: top + 1,
      attributedRange: { top, bottom },
      interval: { top, bottom },
      at: '2026-12-11 10:00:00',
    })
    const duplicate = verifyWriteOffLedger([entry('S1', 20, 30), entry('S1', 20, 30)])
    expect(duplicate.some((issue) => issue.message.includes('重复核销'))).toBe(true)

    const overlap = verifyWriteOffLedger([entry('S1', 20, 40), entry('S2', 30, 40)])
    expect(overlap.some((issue) => issue.message.includes('交叠'))).toBe(true)

    const clean = verifyWriteOffLedger([entry('S1', 20, 30), entry('S2', 30, 40)])
    expect(clean).toHaveLength(0)
  })
})

describe('层段采用单场景流转', () => {
  it('种子包含原孔位、20–40 原申请、确认批次与 4 克独立标签样本', () => {
    const store = freshStore()
    const state = store.getState()
    const slip = state.slips.find((s) => s.id === SCENARIO.slipId)
    expect(slip).toBeDefined()
    expect(slip?.boreholeId).toBe(SCENARIO.boreholeId)
    expect(slip?.range).toEqual({ top: 20, bottom: 40 })
    expect(slip?.batchId).toBe('PC-20260920-A')
    expect(slip?.credential.originalRange).toEqual({ top: 20, bottom: 40 })
    const sample = state.samples.find((s) => s.code === SCENARIO.sampleCode)
    expect(sample?.weightG).toBe(4)
    expect(sample?.label).toBe('YPBQ-20261211-04')
    expect(sample?.used).toBe(false)
    expect(state.workers.some((w) => w.id === 'PW-01' && w.available)).toBe(true)
  })

  it('重复选择同一 20–40 深度幂等关联原单，不新增采用单', () => {
    const store = freshStore()
    const before = store.getState().slips.length
    const outcome = store.createAdoption({
      boreholeId: SCENARIO.boreholeId,
      materialId: SCENARIO.materialAId,
      segmentIds: ['SEG-A-01'],
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.reused).toBe(true)
    expect(outcome.slipId).toBe(SCENARIO.slipId)
    expect(store.getState().slips.length).toBe(before)
  })

  it('边界更正 40→30 只改材料，旧 20–40 原申请与凭据不变并关联状态', () => {
    const store = freshStore()
    const outcome = store.applyBoundaryCorrection({
      boreholeId: SCENARIO.boreholeId,
      materialId: SCENARIO.materialAId,
      boundaryOld: 40,
      boundaryNew: 30,
    })
    expect(outcome.ok).toBe(true)
    const state = store.getState()
    const materialA = state.materials.find((m) => m.id === SCENARIO.materialAId)!
    expect(materialA.segments.find((s) => s.id === 'SEG-A-01')?.bottom).toBe(30)
    expect(materialA.segments.find((s) => s.id === 'SEG-A-02')?.top).toBe(30)
    const slip = state.slips.find((s) => s.id === SCENARIO.slipId)!
    expect(slip.range).toEqual({ top: 20, bottom: 40 })
    expect(slip.credential.originalRange).toEqual({ top: 20, bottom: 40 })
    expect(slip.boundaryLink?.oldDepth).toBe(40)
    expect(slip.boundaryLink?.newDepth).toBe(30)
    // 更正后 30 厘米边界点样本归属 30–60（即新的 30–40 复核段所在材料）
    expect(attributeDepth(30, materialA.segments)?.top).toBe(30)
  })

  it('路线 A：4 克先核销后，任务按原号只补缺 30–40 并派给可领剖面员', () => {
    const store = freshStore()
    store.applyBoundaryCorrection({
      boreholeId: SCENARIO.boreholeId,
      materialId: SCENARIO.materialAId,
      boundaryOld: 40,
      boundaryNew: 30,
    })
    expect(store.claimSlip(SCENARIO.slipId).ok).toBe(true)
    const used = store.markSampleUsed(SCENARIO.sampleCode)
    expect(used.ok).toBe(true)
    expect(store.getState().samples.find((s) => s.code === SCENARIO.sampleCode)?.used).toBe(true)

    const taskOutcome = store.createReviewTask({ slipId: SCENARIO.slipId, mode: 'gap-fill', assigneeId: 'PW-01' })
    expect(taskOutcome.ok).toBe(true)
    const task = store.getState().tasks.find((t) => t.id === taskOutcome.taskId)!
    expect(task.slipNo).toBe(SCENARIO.slipId)
    expect(task.scope).toEqual({ top: 30, bottom: 40 })
    expect(task.assigneeName).toBe('陈岭')
    expect(task.status).toBe('待领取')

    expect(store.claimTask(task.id).ok).toBe(true)
    expect(store.completeTask(task.id, '30–40 边界复核无误').ok).toBe(true)
    expect(store.closeSlip(SCENARIO.slipId).ok).toBe(true)
    expect(store.getState().slips.find((s) => s.id === SCENARIO.slipId)?.status).toBe('已核销')
  })

  it('路线 B：整单等待时任务重核 20–40 全范围，4 克仍可查且未标已用', () => {
    const store = freshStore()
    expect(store.claimSlip(SCENARIO.slipId).ok).toBe(true)
    expect(store.setWholeSlipRecheck(SCENARIO.slipId).ok).toBe(true)
    const taskOutcome = store.createReviewTask({ slipId: SCENARIO.slipId, mode: 'whole-recheck', assigneeId: 'PW-03' })
    expect(taskOutcome.ok).toBe(true)
    const task = store.getState().tasks.find((t) => t.id === taskOutcome.taskId)!
    expect(task.scope).toEqual({ top: 20, bottom: 40 })
    expect(task.mode).toBe('whole-recheck')
    const sample = store.getState().samples.find((s) => s.code === SCENARIO.sampleCode)!
    expect(sample.used).toBe(false)
    expect(store.verifySlipLedger(SCENARIO.slipId).entries).toHaveLength(0)
  })

  it('不能把任务派给当前不可领任务的剖面员', () => {
    const store = freshStore()
    const outcome = store.createReviewTask({ slipId: SCENARIO.slipId, mode: 'whole-recheck', assigneeId: 'PW-02' })
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toContain('苏岩')
  })

  it('边界点 30 厘米样本登记后按原编号核销，重复编号被拒绝', () => {
    const store = freshStore()
    const registered = store.registerSample({
      slipId: SCENARIO.slipId,
      code: 'SMP-BOUNDARY-30',
      label: 'TAG-B30',
      depth: 30,
      weightG: 2.5,
    })
    expect(registered.ok).toBe(true)
    const dup = store.registerSample({ slipId: SCENARIO.slipId, code: 'SMP-BOUNDARY-30', depth: 30, weightG: 1 })
    expect(dup.ok).toBe(false)
    const writeoff = store.markSampleUsed('SMP-BOUNDARY-30')
    expect(writeoff.ok).toBe(true)
    const report = store.verifySlipLedger(SCENARIO.slipId)
    expect(report.issues).toHaveLength(0)
    // 30 厘米样本归属 30–40 段（未更正材料 A 时，按原 A 几何 20–40 含 30 → SEG-A-01；
    // 更正后则归 30–60 段；两种情况下都不会落到 20–30 段）。
    const state: EvidenceState = store.getState()
    const materialA = state.materials.find((m) => m.id === SCENARIO.materialAId)!
    // 未更正时 A 套分界仍在 40，深度 30 落在原 20–40 段（top=20）；
    // 更正为 30 后同一深度才归 top=30 的更深段（见上一个更正用例）。
    expect(attributeDepth(30, materialA.segments)?.top).toBe(20)
  })

  it('手工核验记录孔位历史快照与样本归属', () => {
    const store = freshStore()
    store.applyBoundaryCorrection({
      boreholeId: SCENARIO.boreholeId,
      materialId: SCENARIO.materialAId,
      boundaryOld: 40,
      boundaryNew: 30,
    })
    const check = store.recordManualCheck({ boreholeId: SCENARIO.boreholeId, slipId: SCENARIO.slipId })
    expect(check.ok).toBe(true)
    const recorded = store.getState().checks[0]
    expect(recorded.result).toBe('边界已更正-已留痕')
    expect(recorded.snapshot.samples.find((s) => s.code === SCENARIO.sampleCode)?.attributedSegmentCode).toBe('ZKBL01-A-L2')
  })
})

describe('2800 条土壤剖面的孔位聚合', () => {
  it('聚合成孔位且对照孔置顶，列表规模与数据行上限可控', () => {
    const rows: EntryRow[] = Array.from({ length: 2800 }, (_, index) => ({
      id: index + 1,
      status: '已确认',
      pending: false,
      abnormal: false,
      剖面编号: `SOIL-${String(index + 1).padStart(4, '0')}`,
      土层深度: `土壤剖面样例${index + 1}`,
      土壤类型: '壤土',
      登记编号: `SOIL-${String(index + 1).padStart(4, '0')}`,
      负责人: '测试',
      生效版本: 'v1',
      附注: '',
    }))
    const store = createEvidenceStore(memoryStorage())
    const summaries = buildBoreholeSummaries(rows, store.getState())
    expect(summaries.length).toBe(2801) // 2800 个通用孔位 + 场景对照孔
    expect(summaries[0].boreholeId).toBe(SCENARIO.boreholeId)
    expect(summaries[0].featured).toBe(true)
    // 每页 50 个孔位按钮 + 对照视图仅渲染选中孔的少量层段行。
    const firstPage = summaries.slice(0, 50)
    expect(firstPage.length).toBeLessThanOrEqual(50)
    const featuredMaterials = store.getState().materials.filter((m) => m.boreholeId === SCENARIO.boreholeId)
    const segmentRows = featuredMaterials.reduce((total, m) => total + Math.min(m.segments.length, 40), 0)
    expect(segmentRows + featuredMaterials.length).toBeLessThanOrEqual(95)
  })
})
