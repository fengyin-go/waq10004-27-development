<template>
  <section class="evidence-page" data-testid="evidence-view">
    <header class="evidence-head">
      <div>
        <RouterLink class="back-link" to="/soil" data-testid="evidence-back">← 返回土壤剖面</RouterLink>
        <h2>层段证据对照</h2>
        <p class="page-desc">
          同一孔位的两份土层深度材料并排核对；勾选可选层段后，可向根系采样提交层段采用单。
          深度更正会关联根系采用状态，但不会自动改写已开申请的原深度。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="manual-check" @click="openManualCheck">
          手工核验区间边界
        </button>
        <button class="btn ghost" type="button" data-testid="reset-evidence" @click="resetScenario">
          重置证据场景
        </button>
      </div>
    </header>

    <p v-if="notice" class="evidence-notice" :class="{ ok: notice.ok }" data-testid="evidence-message" role="status">
      {{ notice.text }}
    </p>

    <div class="evidence-layout">
      <!-- 左：孔位列表（分页 + 检索，任何时候只渲染一页，保证数据行有上限） -->
      <aside class="borehole-rail" data-testid="borehole-rail">
        <label class="borehole-search">
          <span>孔位检索</span>
          <input
            v-model="keyword"
            type="search"
            data-testid="borehole-search"
            placeholder="输入孔位编号 / 名称"
          />
        </label>
        <p class="rail-count">共 {{ filteredBoreholes.length }} 个孔位 · 每页 {{ BOREHOLE_PAGE_SIZE }} 条</p>
        <ul class="borehole-list" data-testid="borehole-list">
          <li v-for="item in pagedBoreholes" :key="item.boreholeId">
            <button
              type="button"
              class="borehole-item"
              :class="{ active: item.boreholeId === currentBoreholeId }"
              :data-testid="`borehole-item-${item.boreholeId}`"
              :data-borehole="item.boreholeId"
              :aria-pressed="item.boreholeId === currentBoreholeId"
              @click="selectBorehole(item.boreholeId)"
            >
              <span class="borehole-id">{{ item.label }}</span>
              <span class="borehole-meta">
                <em v-if="item.featured" class="tag tag-featured">对照孔</em>
                <em v-if="item.hasTwoMaterials" class="tag tag-two">两份材料</em>
                <em class="tag">{{ item.layerCount }} 层</em>
              </span>
            </button>
          </li>
        </ul>
        <div class="pager" data-testid="borehole-pager">
          <button class="btn small" type="button" data-testid="borehole-prev" :disabled="boreholePage <= 1" @click="boreholePage -= 1">
            上一页
          </button>
          <span data-testid="borehole-page">第 {{ boreholePage }} / {{ boreholePageCount }} 页</span>
          <button class="btn small" type="button" data-testid="borehole-next" :disabled="boreholePage >= boreholePageCount" @click="boreholePage += 1">
            下一页
          </button>
        </div>
      </aside>

      <!-- 右：同一孔位两份材料并排对照 -->
      <main class="evidence-main">
        <div class="borehole-title-bar">
          <h3 data-testid="current-borehole">{{ currentBorehole?.label ?? '未选择孔位' }}</h3>
          <span class="borehole-id-text">原孔位编号：{{ currentBoreholeId }}</span>
        </div>

        <!-- 边界冲突与更正 -->
        <div
          v-if="conflicts.length && !correctionResolved"
          class="conflict-banner"
          data-testid="boundary-conflict"
        >
          <div class="conflict-text">
            <strong>两套分层边界冲突</strong>
            <p v-for="conflict in conflicts" :key="`${conflict.first}-${conflict.second}`">
              材料一在 <b>{{ conflict.first }} 厘米</b> 设中间分界，材料二在 <b>{{ conflict.second }} 厘米</b> 设分界；
              根系采样已打开 20–40 厘米采用申请，未领用的中间分界需剖面组更正。
            </p>
          </div>
          <button class="btn primary" type="button" data-testid="open-correction" @click="openCorrection">
            更正中间分界为 {{ conflicts[0]?.second }} 厘米
          </button>
        </div>
        <div v-else-if="correctionResolved" class="resolved-banner" data-testid="boundary-resolved">
          <strong>边界更正已留痕</strong>
          <p>
            中间分界已由 {{ latestCorrection?.boundaryOld }} 厘米改为 {{ latestCorrection?.boundaryNew }} 厘米
            （{{ latestCorrection?.actor }} · {{ latestCorrection?.changedAt }}）。
            同孔位根系采用单仍保留原深度区间，更正状态已关联。
          </p>
        </div>

        <!-- 关联的根系采用状态 -->
        <section v-if="linkedSlips.length" class="linked-slips" data-testid="linked-slips">
          <h4>根系采用状态关联</h4>
          <div
            v-for="slip in linkedSlips"
            :key="slip.id"
            class="linked-slip-row"
            :data-testid="`evidence-linked-slip-${slip.id}`"
          >
            <span class="slip-no">{{ slip.id }}</span>
            <span>原孔位 {{ slip.boreholeName }}</span>
            <span>深度区间 <b>{{ slip.depthText }}</b></span>
            <span>确认批次 {{ slip.batchId }}</span>
            <span class="status-pill" :data-status="slip.status">{{ slip.status }}</span>
            <span v-if="slip.boundaryLink" class="link-warn">
              边界 {{ slip.boundaryLink.oldDepth }}→{{ slip.boundaryLink.newDepth }} 已更正，原申请深度不变
            </span>
            <RouterLink class="link" :to="`/root/adoption/${slip.id}`" data-testid="goto-slip-from-evidence">
              在根系采样打开凭据
            </RouterLink>
          </div>
        </section>

        <div class="material-grid">
          <article
            v-for="(material, index) in comparisonMaterials"
            :key="material.id"
            class="material-card"
            :data-testid="index === 0 ? 'material-panel-a' : 'material-panel-b'"
            :data-material-id="material.id"
          >
            <header class="material-head">
              <div>
                <h4>{{ material.title }}</h4>
                <p class="material-batch">
                  所属确认批次：<b data-testid="material-batch">{{ material.batchId }}</b>
                  <span class="tag" :data-status="material.status">{{ material.status }}</span>
                </p>
                <p class="material-sign">确认人：{{ material.confirmedBy }} · {{ material.confirmedAt }}</p>
              </div>
              <button
                class="btn small"
                type="button"
                :data-testid="index === 0 ? 'open-record-a' : 'open-record-b'"
                @click="openRecord(material.id)"
              >
                查看层段记录
              </button>
            </header>

            <div class="table-scroll segment-scroll">
              <table class="data-table segment-table">
                <thead>
                  <tr>
                    <th class="col-pick">选用</th>
                    <th>层段编号</th>
                    <th>深度区间</th>
                    <th>土壤类型</th>
                    <th>边界状态</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="seg in pagedSegments(material)"
                    :key="seg.id"
                    class="segment-row"
                    data-testid="evidence-segment-row"
                    :data-segment-id="seg.id"
                    :data-material-id="material.id"
                  >
                    <td class="col-pick">
                      <input
                        type="checkbox"
                        :checked="isSelected(material.id, seg.id)"
                        :data-testid="`segment-select-${seg.id}`"
                        :aria-label="`选用 ${material.title} ${seg.depthText}`"
                        @change="toggleSegment(material, seg, $event)"
                      />
                    </td>
                    <td class="mono">{{ seg.code }}</td>
                    <td>
                      <span :class="{ 'depth-corrected': correctedOldText(material, seg) }">{{ seg.depthText }}</span>
                      <small v-if="correctedOldText(material, seg)" class="old-depth">原 {{ correctedOldText(material, seg) }}</small>
                    </td>
                    <td>{{ seg.soilType || '—' }}</td>
                    <td>
                      <em v-if="isCorrectedSegment(material, seg)" class="tag tag-corrected">边界已更正</em>
                      <em v-else class="tag">原始边界</em>
                    </td>
                  </tr>
                  <tr v-if="!material.segments.length">
                    <td colspan="5" class="empty-state">该材料暂无层段数据</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="material.segments.length > SEGMENT_PAGE_SIZE" class="pager segment-pager">
              <button class="btn small" type="button" :disabled="segmentPageOf(material.id) <= 1" @click="bumpSegmentPage(material.id, -1)">上一页</button>
              <span>{{ segmentPageOf(material.id) }} / {{ segmentPageCount(material) }}</span>
              <button class="btn small" type="button" :disabled="segmentPageOf(material.id) >= segmentPageCount(material)" @click="bumpSegmentPage(material.id, 1)">下一页</button>
            </div>
          </article>

          <!-- 仅有通用土壤登记表行、没有专属对照材料时的派生列 -->
          <article v-if="!evidenceMaterials.length" class="material-card derived-card" data-testid="material-panel-derived">
            <header class="material-head">
              <div>
                <h4>土壤剖面登记表派生层段</h4>
                <p class="material-batch">数据来源：通用土壤剖面表（{{ soilDerived.length }} 行）</p>
                <p class="material-sign">深度文本自动解析，未形成两份确认批次对照，暂不可直接提交采用单</p>
              </div>
            </header>
            <div class="table-scroll segment-scroll">
              <table class="data-table segment-table">
                <thead>
                  <tr><th>层段编号</th><th>深度文本</th><th>土壤类型</th></tr>
                </thead>
                <tbody>
                  <tr v-for="seg in soilDerivedPage" :key="seg.id" data-testid="evidence-derived-row">
                    <td class="mono">{{ seg.code }}</td>
                    <td>{{ seg.depthText }}</td>
                    <td>{{ seg.soilType || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div v-if="soilDerived.length > SEGMENT_PAGE_SIZE" class="pager segment-pager">
              <button class="btn small" type="button" :disabled="derivedPage <= 1" @click="derivedPage -= 1">上一页</button>
              <span>{{ derivedPage }} / {{ Math.ceil(soilDerived.length / SEGMENT_PAGE_SIZE) }}</span>
              <button class="btn small" type="button" :disabled="derivedPage >= Math.ceil(soilDerived.length / SEGMENT_PAGE_SIZE)" @click="derivedPage += 1">下一页</button>
            </div>
          </article>
        </div>

        <!-- 选深度后的提交条 -->
        <div class="selection-dock" data-testid="selection-dock">
          <div class="selection-summary">
            <template v-if="selectedSummary">
              已选深度：<b data-testid="selected-depth">{{ selectedSummary.text }}</b>
              <span class="selection-meta">原孔位 {{ currentBoreholeId }} · 所属确认批次 {{ selectedSummary.batchId }} · {{ selectedSummary.count }} 个层段</span>
            </template>
            <span v-else class="muted">在两侧层段表勾选可选层段（同一采用单只能来自一份确认批次材料）</span>
          </div>
          <div class="selection-actions">
            <button class="btn ghost" type="button" data-testid="clear-selection" :disabled="!selectedSegmentIds.length" @click="clearSelection">
              清除选择
            </button>
            <button class="btn ghost" type="button" data-testid="switch-to-root" :disabled="!selectedSegmentIds.length" @click="switchToRoot">
              选深度后切换根系采样
            </button>
            <button class="btn primary" type="button" data-testid="submit-adoption" :disabled="!selectedSegmentIds.length || submitting" @click="submitAdoption">
              {{ submitting ? '提交中…' : '提交层段采用单并切换根系采样' }}
            </button>
          </div>
        </div>
      </main>
    </div>

    <!-- 两个层段记录的质检查看弹窗（两个页签对应同一孔位的两份记录） -->
    <div v-if="recordModalOpen" class="modal-backdrop" data-testid="material-record-modal" @click.self="recordModalOpen = false">
      <div class="modal modal-wide" role="dialog" aria-label="同一孔位的两个层段记录">
        <div class="modal-head">
          <h3>同一孔位的两个层段记录</h3>
          <button class="btn small" type="button" data-testid="close-record-modal" @click="recordModalOpen = false">关闭</button>
        </div>
        <div class="record-tabs" role="tablist">
          <button
            v-for="material in evidenceMaterials"
            :key="material.id"
            type="button"
            class="record-tab"
            :class="{ active: activeRecordMaterialId === material.id }"
            :data-testid="`record-tab-${material.id === evidenceMaterials[0]?.id ? 'a' : 'b'}`"
            role="tab"
            @click="activeRecordMaterialId = material.id"
          >
            {{ material.title }}
          </button>
        </div>
        <div v-for="material in evidenceMaterials" :key="`record-${material.id}`" v-show="activeRecordMaterialId === material.id" class="record-body" :data-testid="`material-record-${material.id === evidenceMaterials[0]?.id ? 'a' : 'b'}`">
          <dl class="record-meta">
            <div><dt>孔位</dt><dd>{{ material.boreholeId }} · {{ material.boreholeName }}</dd></div>
            <div><dt>所属确认批次</dt><dd>{{ material.batchId }}（{{ material.batchLabel }}）</dd></div>
            <div><dt>状态</dt><dd>{{ material.status }}</dd></div>
            <div><dt>确认人 / 时间</dt><dd>{{ material.confirmedBy }} · {{ material.confirmedAt }}</dd></div>
            <div><dt>来源登记</dt><dd>{{ material.sourceRefs.join('、') }}</dd></div>
            <div><dt>材料版本</dt><dd>v{{ material.revision }}</dd></div>
          </dl>
          <table class="data-table">
            <thead><tr><th>层段编号</th><th>深度区间</th><th>土壤类型</th></tr></thead>
            <tbody>
              <tr v-for="seg in material.segments" :key="seg.id" data-testid="material-record-segment-row">
                <td class="mono">{{ seg.code }}</td>
                <td>{{ seg.depthText }}</td>
                <td>{{ seg.soilType }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 边界更正弹窗 -->
    <div v-if="correctionModalOpen" class="modal-backdrop" data-testid="correction-modal" @click.self="correctionModalOpen = false">
      <form class="modal" @submit.prevent="confirmCorrection">
        <h3>更正未领用的中间分界</h3>
        <p class="modal-hint">
          孔位 {{ currentBoreholeId }}；更正只更新对照材料的分层边界并关联根系采用状态，
          旧 20–40 厘米原申请不会被授权自动改变实际采样深度。
        </p>
        <label class="create-field">
          <span>被更正的原分界深度（厘米）</span>
          <input v-model.number="correctionOld" type="number" min="0" step="1" data-testid="correction-old" required />
        </label>
        <label class="create-field">
          <span>更正后的分界深度（厘米，按对照材料为 30）</span>
          <input v-model.number="correctionNew" type="number" min="0" step="1" data-testid="correction-new" required />
        </label>
        <label class="create-field">
          <span>更正说明</span>
          <input v-model="correctionNote" type="text" data-testid="correction-note" placeholder="剖面组更正未领用中间分界" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="correctionModalOpen = false">取消</button>
          <button class="btn primary" type="submit" data-testid="confirm-correction">确认更正分界</button>
        </div>
      </form>
    </div>

    <!-- 手工核验弹窗 -->
    <div v-if="checkModalOpen" class="modal-backdrop" data-testid="manual-check-modal" @click.self="checkModalOpen = false">
      <div class="modal modal-wide" role="dialog" aria-label="手工核验区间边界">
        <div class="modal-head">
          <h3>手工核验区间边界</h3>
          <button class="btn small" type="button" @click="checkModalOpen = false">关闭</button>
        </div>
        <p class="modal-hint">复查原孔位历史与已收到的样本，按样本原编号核对区间边界；恰在 30 厘米边界的样本归 30–40 厘米段。</p>
        <table class="data-table" data-testid="manual-check-sample-table">
          <thead><tr><th>样本原编号</th><th>样品标签</th><th>取样深度</th><th>归属层段</th><th>重量</th><th>核销</th></tr></thead>
          <tbody>
            <tr v-for="sample in checkSamples" :key="sample.code" data-testid="manual-check-sample-row">
              <td class="mono">{{ sample.code }}</td>
              <td class="mono">{{ sample.label }}</td>
              <td>{{ sample.depth }} 厘米</td>
              <td>{{ attributionOf(sample) }}</td>
              <td>{{ sample.weightG }} 克</td>
              <td>{{ sample.used ? '已核销' : '未标已用' }}</td>
            </tr>
            <tr v-if="!checkSamples.length"><td colspan="6" class="empty-state">该孔位暂无已收到样本</td></tr>
          </tbody>
        </table>
        <label class="create-field" style="margin-top:12px">
          <span>核验记录备注</span>
          <input v-model="checkNote" type="text" data-testid="manual-check-note" placeholder="例如：两套边界已按 30 厘米对齐，4 克样本原号可复核" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="checkModalOpen = false">取消</button>
          <button class="btn primary" type="button" data-testid="confirm-manual-check" @click="confirmManualCheck">确认记录手工核验</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  SCENARIO,
  buildBoreholeSummaries,
  segmentsFromSoilRows,
  writeHandoff,
  type LayerMaterial,
  type LayerSegment,
} from '@/data/evidence'
import { useEvidence } from '@/composables/useEvidence'
import {
  attributeDepth,
  findBoundaryConflicts,
  formatRange,
  type BoundaryConflict,
} from '@/domain/segment'

const BOREHOLE_PAGE_SIZE = 50
const SEGMENT_PAGE_SIZE = 40

const route = useRoute()
const router = useRouter()
const { state, store } = useEvidence()

const soilRows = ref<EntryRow[]>([])
const keyword = ref('')
const boreholePage = ref(1)
const currentBoreholeId = ref<string>(String(route.query.borehole ?? SCENARIO.boreholeId))

const selectedMaterialId = ref('')
const selectedSegmentIds = ref<string[]>([])
const submitting = ref(false)
const notice = ref<{ ok: boolean; text: string } | null>(null)

const recordModalOpen = ref(false)
const activeRecordMaterialId = ref('')
const correctionModalOpen = ref(false)
const correctionOld = ref<number>(SCENARIO.conflictOld)
const correctionNew = ref<number>(SCENARIO.conflictNew)
const correctionNote = ref('')
const checkModalOpen = ref(false)
const checkNote = ref('')
const segmentPages = ref<Record<string, number>>({})
const derivedPage = ref(1)

onMounted(() => {
  soilRows.value = listRows('soil')
  if (!route.query.borehole && state.value.materials.some((m) => m.boreholeId === SCENARIO.boreholeId)) {
    currentBoreholeId.value = SCENARIO.boreholeId
  }
})

watch(
  () => route.query.borehole,
  (value) => {
    if (typeof value === 'string' && value) currentBoreholeId.value = value
  },
)

watch(keyword, () => {
  boreholePage.value = 1
})

const boreholes = computed(() => buildBoreholeSummaries(soilRows.value, state.value))
const filteredBoreholes = computed(() => {
  const word = keyword.value.trim().toLowerCase()
  if (!word) return boreholes.value
  return boreholes.value.filter(
    (item) => item.boreholeId.toLowerCase().includes(word) || item.label.toLowerCase().includes(word),
  )
})
const boreholePageCount = computed(() => Math.max(1, Math.ceil(filteredBoreholes.value.length / BOREHOLE_PAGE_SIZE)))
const pagedBoreholes = computed(() => {
  const page = Math.min(boreholePage.value, boreholePageCount.value)
  const start = (page - 1) * BOREHOLE_PAGE_SIZE
  return filteredBoreholes.value.slice(start, start + BOREHOLE_PAGE_SIZE)
})
const currentBorehole = computed(() => boreholes.value.find((item) => item.boreholeId === currentBoreholeId.value) ?? null)

const evidenceMaterials = computed<LayerMaterial[]>(() =>
  state.value.materials.filter((material) => material.boreholeId === currentBoreholeId.value),
)
const comparisonMaterials = computed<LayerMaterial[]>(() => evidenceMaterials.value)
const soilDerived = computed<LayerSegment[]>(() => segmentsFromSoilRows(soilRows.value, currentBoreholeId.value))
const soilDerivedPage = computed(() => {
  const page = Math.min(derivedPage.value, Math.max(1, Math.ceil(soilDerived.value.length / SEGMENT_PAGE_SIZE)))
  return soilDerived.value.slice((page - 1) * SEGMENT_PAGE_SIZE, page * SEGMENT_PAGE_SIZE)
})

const conflicts = computed<BoundaryConflict[]>(() => {
  if (evidenceMaterials.value.length < 2) return []
  return findBoundaryConflicts(evidenceMaterials.value[0].segments, evidenceMaterials.value[1].segments)
})
const latestCorrection = computed(() => state.value.corrections.find((c) => c.boreholeId === currentBoreholeId.value) ?? null)
const correctionResolved = computed(() => {
  if (!conflicts.value.length) return Boolean(latestCorrection.value)
  const correction = latestCorrection.value
  return Boolean(correction && conflicts.value.every((c) => correction.boundaryNew === c.second || correction.boundaryOld === c.first))
})

const linkedSlips = computed(() => state.value.slips.filter((slip) => slip.boreholeId === currentBoreholeId.value))
const checkSamples = computed(() => state.value.samples.filter((sample) => sample.boreholeId === currentBoreholeId.value))

function selectBorehole(id: string) {
  currentBoreholeId.value = id
  clearSelection()
  derivedPage.value = 1
  segmentPages.value = {}
}

function showNotice(ok: boolean, text: string) {
  notice.value = { ok, text }
}

function segmentPageOf(materialId: string): number {
  return segmentPages.value[materialId] ?? 1
}
function segmentPageCount(material: LayerMaterial): number {
  return Math.max(1, Math.ceil(material.segments.length / SEGMENT_PAGE_SIZE))
}
function pagedSegments(material: LayerMaterial): LayerSegment[] {
  const page = Math.min(segmentPageOf(material.id), segmentPageCount(material))
  return material.segments.slice((page - 1) * SEGMENT_PAGE_SIZE, page * SEGMENT_PAGE_SIZE)
}
function bumpSegmentPage(materialId: string, delta: number) {
  segmentPages.value[materialId] = (segmentPages.value[materialId] ?? 1) + delta
}

function isSelected(materialId: string, segmentId: string): boolean {
  return selectedMaterialId.value === materialId && selectedSegmentIds.value.includes(segmentId)
}

function toggleSegment(material: LayerMaterial, segment: LayerSegment, event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  if (checked) {
    if (selectedMaterialId.value && selectedMaterialId.value !== material.id) {
      selectedSegmentIds.value = []
    }
    selectedMaterialId.value = material.id
    if (!selectedSegmentIds.value.includes(segment.id)) selectedSegmentIds.value = [...selectedSegmentIds.value, segment.id]
  } else {
    selectedSegmentIds.value = selectedSegmentIds.value.filter((id) => id !== segment.id)
    if (!selectedSegmentIds.value.length) selectedMaterialId.value = ''
  }
}

function clearSelection() {
  selectedMaterialId.value = ''
  selectedSegmentIds.value = []
}

const selectedSummary = computed(() => {
  if (!selectedSegmentIds.value.length || !selectedMaterialId.value) return null
  const material = evidenceMaterials.value.find((m) => m.id === selectedMaterialId.value)
  if (!material) return null
  const chosen = material.segments.filter((seg) => selectedSegmentIds.value.includes(seg.id)).sort((a, b) => a.top - b.top)
  if (!chosen.length) return null
  const contiguous = chosen.every((seg, index) => index === 0 || Math.abs(seg.top - chosen[index - 1].bottom) <= 0.001)
  const range = contiguous
    ? { top: chosen[0].top, bottom: chosen[chosen.length - 1].bottom }
    : { top: Math.min(...chosen.map((s) => s.top)), bottom: Math.max(...chosen.map((s) => s.bottom)) }
  return {
    text: chosen.length === 1 ? chosen[0].depthText : `${formatRange(range)}（${chosen.length} 个连续层段）`,
    batchId: material.batchId,
    count: chosen.length,
    materialId: material.id,
  }
})

async function submitAdoption() {
  if (!selectedMaterialId.value || !selectedSegmentIds.value.length) return
  submitting.value = true
  notice.value = null
  try {
    const outcome = store.createAdoption({
      boreholeId: currentBoreholeId.value,
      materialId: selectedMaterialId.value,
      segmentIds: selectedSegmentIds.value,
    })
    if (!outcome.ok) {
      showNotice(false, outcome.message)
      return
    }
    if (outcome.slipId) {
      writeHandoff({ slipId: outcome.slipId, boreholeId: currentBoreholeId.value, at: new Date().toISOString() })
      showNotice(true, `${outcome.message}；正在切换到根系采样凭据…`)
      await router.push(`/root/adoption/${outcome.slipId}`)
    } else {
      showNotice(false, outcome.message)
    }
  } catch (error) {
    showNotice(false, error instanceof Error ? error.message : '提交层段采用单失败')
  } finally {
    submitting.value = false
  }
}

function openRecord(materialId: string) {
  activeRecordMaterialId.value = materialId
  recordModalOpen.value = true
}

function switchToRoot() {
  if (!selectedMaterialId.value || !selectedSegmentIds.value.length) {
    void router.push('/root')
    return
  }
  const material = evidenceMaterials.value.find((m) => m.id === selectedMaterialId.value)
  const chosen = (material?.segments ?? [])
    .filter((seg) => selectedSegmentIds.value.includes(seg.id))
    .sort((a, b) => a.top - b.top)
  const top = chosen[0]?.top
  const bottom = chosen[chosen.length - 1]?.bottom
  const matched = state.value.slips.find(
    (slip) =>
      slip.boreholeId === currentBoreholeId.value &&
      (!material || slip.batchId === material.batchId) &&
      slip.range.top === top &&
      slip.range.bottom === bottom &&
      slip.status !== '已撤回',
  )
  if (matched) {
    writeHandoff({ slipId: matched.id, boreholeId: currentBoreholeId.value, at: new Date().toISOString() })
  }
  void router.push('/root')
}

function openCorrection() {
  const conflict = conflicts.value[0]
  if (conflict) {
    correctionOld.value = conflict.first
    correctionNew.value = conflict.second
  }
  correctionNote.value = ''
  correctionModalOpen.value = true
}

function confirmCorrection() {
  const material = evidenceMaterials.value[0]
  if (!material) {
    showNotice(false, '当前孔位缺少可更正的材料')
    correctionModalOpen.value = false
    return
  }
  const outcome = store.applyBoundaryCorrection({
    boreholeId: currentBoreholeId.value,
    materialId: material.id,
    boundaryOld: Number(correctionOld.value),
    boundaryNew: Number(correctionNew.value),
    note: correctionNote.value || undefined,
  })
  correctionModalOpen.value = false
  showNotice(outcome.ok, outcome.message)
}

function openManualCheck() {
  checkNote.value = ''
  checkModalOpen.value = true
}

function attributionOf(sample: { depth: number }): string {
  const materials = evidenceMaterials.value
  const material = materials[0]
  if (!material) return '—'
  const attributed = attributeDepth(Number(sample.depth), material.segments)
  return attributed ? `${attributed.code}（${attributed.depthText}）` : '未落入任何层段'
}

function confirmManualCheck() {
  const outcome = store.recordManualCheck({
    boreholeId: currentBoreholeId.value,
    slipId: linkedSlips.value[0]?.id,
    note: checkNote.value || undefined,
  })
  checkModalOpen.value = false
  showNotice(outcome.ok, outcome.message)
}

function resetScenario() {
  store.reset()
  clearSelection()
  boreholePage.value = 1
  keyword.value = ''
  showNotice(true, '证据对照场景已重置为初始冲突状态（20–40 原申请 + 4 克待核样品）')
}

function correctedOldText(material: LayerMaterial, seg: LayerSegment): string | null {
  if (material.revision <= 1 || !material.versions.length) return null
  const previous = material.versions[material.versions.length - 1].segments.find((item) => item.code === seg.code)
  if (previous && (previous.top !== seg.top || previous.bottom !== seg.bottom)) {
    return `${previous.top}–${previous.bottom} 厘米`
  }
  return null
}

function isCorrectedSegment(material: LayerMaterial, seg: LayerSegment): boolean {
  return Boolean(correctedOldText(material, seg))
}
</script>

<style scoped>
.evidence-page {
  background: #f2f5f0;
  min-height: calc(100vh - 0px);
}
.evidence-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.back-link {
  display: inline-block;
  font-size: 13px;
  margin-bottom: 6px;
}
.evidence-head h2 {
  margin: 0 0 6px;
}
.evidence-notice {
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin: 0 0 12px;
  background: #fdecec;
  border: 1px solid #f3b4ad;
  color: #b42318;
}
.evidence-notice.ok {
  background: #eaf6ec;
  border-color: #b7dcc0;
  color: #1d6b35;
}
.evidence-layout {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.borehole-rail {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  position: sticky;
  top: 12px;
  max-height: calc(100vh - 24px);
  display: flex;
  flex-direction: column;
}
.borehole-search input {
  width: 100%;
  margin-top: 4px;
  padding: 8px;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  font: inherit;
}
.rail-count {
  font-size: 12px;
  color: var(--muted);
  margin: 8px 0;
}
.borehole-list {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}
.borehole-item {
  width: 100%;
  text-align: left;
  border: 1px solid var(--border);
  background: #fafdfb;
  border-radius: 8px;
  padding: 8px 10px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font: inherit;
}
.borehole-item.active {
  border-color: var(--brand);
  background: #e6ede7;
  box-shadow: inset 3px 0 0 var(--brand);
}
.borehole-id {
  font-size: 13px;
  font-weight: 600;
  color: #192e27;
  word-break: break-all;
}
.borehole-meta {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.tag {
  display: inline-block;
  font-style: normal;
  font-size: 11px;
  border-radius: 999px;
  padding: 1px 8px;
  background: #eef2f7;
  color: #50665e;
  white-space: nowrap;
}
.tag-featured { background: #fdf0d9; color: #9a5b06; }
.tag-two { background: #e3edff; color: #1f4fa8; }
.tag-corrected { background: #fde7e1; color: #b42318; }
.pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--muted);
}
.btn.small { min-height: 32px; padding: 4px 10px; font-size: 12px; }
.evidence-main { min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.borehole-title-bar {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}
.borehole-title-bar h3 { margin: 0; font-size: 18px; }
.borehole-id-text { font-size: 13px; color: var(--muted); font-family: 'IBM Plex Mono', monospace; }
.conflict-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  background: #fff7ed;
  border: 1px solid #f0c98a;
  border-radius: 10px;
  padding: 12px 14px;
}
.conflict-text p { margin: 6px 0 0; font-size: 13px; line-height: 1.6; }
.resolved-banner {
  background: #eaf6ec;
  border: 1px solid #b7dcc0;
  border-radius: 10px;
  padding: 12px 14px;
  font-size: 13px;
}
.resolved-banner p { margin: 6px 0 0; line-height: 1.6; }
.linked-slips {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
}
.linked-slips h4 { margin: 0 0 8px; font-size: 14px; }
.linked-slip-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12.5px;
  padding: 8px 0;
  border-bottom: 1px dashed var(--border);
}
.linked-slip-row:last-child { border-bottom: none; }
.slip-no { font-family: 'IBM Plex Mono', monospace; font-weight: 700; color: var(--brand); }
.status-pill {
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  background: #eef2f7;
  color: #344e40;
}
.status-pill[data-status='整单待重核'] { background: #fdf0d9; color: #9a5b06; }
.status-pill[data-status='复核中'] { background: #e3edff; color: #1f4fa8; }
.status-pill[data-status='已核销'] { background: #eaf6ec; color: #1d6b35; }
.link-warn { color: #b42318; }
.material-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: start;
}
.material-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px;
  min-width: 0;
}
.material-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 10px;
}
.material-head h4 { margin: 0 0 6px; font-size: 15px; line-height: 1.4; }
.material-batch { margin: 0 0 4px; font-size: 12.5px; color: #344e40; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.material-sign { margin: 0; font-size: 12px; color: var(--muted); }
.segment-scroll { max-height: 420px; }
.segment-table th, .segment-table td { padding: 8px; font-size: 12.5px; }
.col-pick { width: 42px; text-align: center; }
.col-pick input { width: 16px; height: 16px; cursor: pointer; }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 12px; }
.depth-corrected { font-weight: 700; color: #b42318; }
.old-depth { display: block; color: var(--muted); text-decoration: line-through; font-size: 11px; }
.segment-pager { justify-content: center; }
.selection-dock {
  background: #173c32;
  color: #eef5f0;
  border-radius: 12px;
  padding: 12px 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  box-shadow: 0 10px 30px rgb(23 60 50 / 18%);
  margin-top: 2px;
}
.selection-summary { font-size: 13px; }
.selection-summary .muted { color: #b9cdc2; }
.selection-meta { display: block; font-size: 12px; color: #b9cdc2; margin-top: 4px; }
.selection-actions { display: flex; gap: 10px; }
.selection-dock .btn.ghost { background: transparent; border-color: #4d7566; color: #eef5f0; }
.modal-wide { width: min(860px, 100%); }
.modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.modal-hint { font-size: 13px; color: var(--muted); line-height: 1.7; }
.record-tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.record-tab {
  border: 1px solid var(--border);
  background: #f6f8f6;
  border-radius: 999px;
  padding: 6px 14px;
  cursor: pointer;
  font: inherit;
  font-size: 13px;
}
.record-tab.active { background: var(--brand); border-color: var(--brand); color: #fff; }
.record-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
  margin: 0 0 12px;
}
.record-meta dt { font-size: 12px; color: var(--muted); }
.record-meta dd { margin: 2px 0 0; font-size: 13px; }
@media (max-width: 1100px) {
  .evidence-layout { grid-template-columns: 1fr; }
  .borehole-rail { position: static; max-height: 320px; }
  .material-grid { grid-template-columns: 1fr; }
}
</style>
