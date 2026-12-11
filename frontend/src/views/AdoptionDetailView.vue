<template>
  <section class="adoption-detail" data-testid="adoption-detail">
    <header class="detail-head">
      <div>
        <RouterLink class="back-link" to="/root" data-testid="adoption-back">← 返回根系采样</RouterLink>
        <h2>
          层段采用单 {{ slipId }}
          <span v-if="slip" class="status-pill large" :data-status="slip.status" data-testid="adoption-status">{{ slip.status }}</span>
        </h2>
        <p class="page-desc">根系凭据记录曾经正式实收的原边界；边界更正与多窗口并发提交都不改写凭据快照。</p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" data-testid="reload-credential" @click="reload">重新读取凭据</button>
        <RouterLink class="btn" :to="`/soil/evidence?borehole=${slip?.boreholeId ?? ''}`" data-testid="detail-to-evidence">
          回到证据对照
        </RouterLink>
      </div>
    </header>

    <p v-if="message" class="detail-message" :class="{ ok: message.ok }" data-testid="detail-message" role="status">
      {{ message.text }}
    </p>

    <div v-if="!slip" class="modal" data-testid="adoption-missing">
      <h3>没有找到层段采用单 {{ slipId }}</h3>
      <p>它可能已在另一个窗口被撤回或存储被重置。</p>
      <RouterLink class="btn primary" to="/root">返回根系采样</RouterLink>
    </div>

    <template v-else>
      <!-- 采用单要素 -->
      <section class="card" data-testid="adoption-fields">
        <h3>采用单要素</h3>
        <dl class="field-grid">
          <div><dt>层段采用编号</dt><dd class="mono" data-testid="adoption-id">{{ slip.id }}</dd></div>
          <div><dt>原孔位</dt><dd data-testid="adoption-borehole">{{ slip.boreholeId }} · {{ slip.boreholeName }}</dd></div>
          <div><dt>深度区间</dt><dd class="range-strong" data-testid="adoption-range">{{ slip.depthText }}</dd></div>
          <div><dt>所属确认批次</dt><dd class="mono" data-testid="adoption-batch">{{ slip.batchId }}</dd></div>
          <div><dt>依据层段材料</dt><dd class="mono">{{ slip.materialId }}</dd></div>
          <div><dt>提交人 / 时间</dt><dd>{{ slip.applicant }} · {{ slip.createdAt }}</dd></div>
          <div><dt>打开申请时间</dt><dd>{{ slip.openedAt ?? '—' }}</dd></div>
          <div><dt>签领信息</dt><dd>{{ slip.claimedAt ? `${slip.claimer} · ${slip.claimedAt}` : '尚未签领' }}</dd></div>
        </dl>
      </section>

      <!-- 边界更正关联：原申请深度不自动改变 -->
      <section v-if="slip.boundaryLink" class="alert-card warn" data-testid="boundary-link-alert">
        <h3>边界更正关联（不自动改单）</h3>
        <p>
          剖面组已于 {{ slip.boundaryLink.changedAt }} 将未领用中间分界
          <b>{{ slip.boundaryLink.oldDepth }} 厘米 → {{ slip.boundaryLink.newDepth }} 厘米</b>
          （{{ slip.boundaryLink.actor }}，更正单 {{ slip.boundaryLink.correctionId }}）。
        </p>
        <p><b>{{ slip.boundaryLink.note }}</b></p>
        <p>本采用单的实际采样深度仍以原申请 <b data-testid="original-range-unchanged">{{ slip.depthText }}</b> 为准。</p>
      </section>

      <!-- 根系凭据：正式实收原边界与样本 -->
      <section class="card credential-card" data-testid="root-credential">
        <div class="card-head-row">
          <h3>根系凭据 · 正式实收快照</h3>
          <span class="lock-badge">🔒 原边界锁定</span>
        </div>
        <p class="credential-boundary" data-testid="credential-boundary">
          曾经正式实收的原边界：<b>{{ slip.credential.depthText }}</b>
          （批次 {{ slip.credential.batchId }}，{{ slip.credential.sealedAt }} 由 {{ slip.credential.sealedBy }} 封存）
        </p>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>样本原编号</th>
                <th>独立样品标签</th>
                <th>取样深度</th>
                <th>实测重量</th>
                <th>实收 / 签字</th>
                <th>凭据状态</th>
                <th>核销</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="sample in slipSamples" :key="sample.code" data-testid="credential-sample-row">
                <td class="mono" data-testid="credential-sample-code">{{ sample.code }}</td>
                <td class="mono">{{ sample.label }}</td>
                <td>{{ sample.depth }} 厘米<small v-if="sample.depth === 30">（边界点，归 30–40 段）</small></td>
                <td><b>{{ sample.weightG }} 克</b></td>
                <td>
                  {{ sample.receivedAt }}<br />
                  <small>签收：{{ sample.signedBy }}（{{ sample.signedAt }}）</small>
                </td>
                <td>
                  <span class="status-pill" :data-status="sample.used ? '已核销' : '未标已用'">
                    {{ sample.used ? '已核销（已用）' : '可查 · 未标作已用' }}
                  </span>
                  <small v-if="sample.signNote" class="sign-note">{{ sample.signNote }}</small>
                </td>
                <td>
                  <button
                    v-if="!sample.used"
                    class="link"
                    type="button"
                    :data-testid="`writeoff-sample-${sample.code}`"
                    @click="act(store.markSampleUsed(sample.code))"
                  >
                    凭原编号核销
                  </button>
                  <span v-else class="muted">已计重</span>
                </td>
              </tr>
              <tr v-if="!slipSamples.length">
                <td colspan="7" class="empty-state">本单暂无正式实收样本记录</td>
              </tr>
            </tbody>
          </table>
        </div>

        <form class="register-sample" data-testid="register-sample-form" @submit.prevent="registerSample">
          <h4>登记实收样本（含边界点样本）</h4>
          <div class="register-grid">
            <label><span>样本原编号</span><input v-model="newSample.code" data-testid="new-sample-code" placeholder="如 SMP-20261211-05" /></label>
            <label><span>样品标签（独立）</span><input v-model="newSample.label" data-testid="new-sample-label" placeholder="如 YPBQ-20261211-05" /></label>
            <label><span>取样深度（厘米，恰为 30 归 30–40）</span><input v-model.number="newSample.depth" type="number" step="0.1" min="0" data-testid="new-sample-depth" /></label>
            <label><span>实测重量（克）</span><input v-model.number="newSample.weightG" type="number" step="0.1" min="0" data-testid="new-sample-weight" /></label>
            <label class="register-note"><span>签收说明</span><input v-model="newSample.note" data-testid="new-sample-note" placeholder="负责人签字 / 接件说明" /></label>
          </div>
          <button class="btn primary" type="submit" data-testid="register-sample">登记实收样本</button>
        </form>
      </section>

      <!-- 负责人批准 -->
      <section class="card" data-testid="approval-list">
        <h3>采样负责人签批</h3>
        <ul class="approval-items">
          <li v-for="approval in slip.approvals" :key="approval.id" data-testid="approval-item">
            <span class="tag" :class="approval.kind === '整单待重核' ? 'tag-warn' : 'tag-ok'">{{ approval.kind }}</span>
            <div>
              <b>{{ approval.approver }}</b> · {{ approval.at }}
              <p>{{ approval.note }}</p>
            </div>
          </li>
          <li v-if="!slip.approvals.length" class="muted">暂无签批记录</li>
        </ul>
      </section>

      <!-- 办理动作 -->
      <section class="card actions-card" data-testid="adoption-actions">
        <h3>办理层段采用单</h3>
        <div v-if="slip.status === '待办理'" class="action-row">
          <button class="btn primary" type="button" data-testid="claim-slip" @click="act(store.claimSlip(slip.id))">
            签领层段采用单
          </button>
          <span class="muted">签领后必须实际把 30–40 厘米复核交给能领任务的剖面员。</span>
        </div>

        <div class="route-grid">
          <!-- 路线 A：4 克已先用，按原号补缺 30–40 -->
          <article class="route-card" data-testid="route-gap">
            <h4>路线一 · 界内 4 克已先用</h4>
            <p>20–30 厘米已实测 4 克、标签独立且负责人签字允许单独接件。若 4 克已先用，核销后任务按原号只补缺的 30–40 厘米。</p>
            <div class="route-line">
              <button
                class="btn"
                type="button"
                data-testid="writeoff-4g"
                :disabled="sample4g?.used"
                @click="writeOff4g"
              >
                {{ sample4g?.used ? `4 克已按 ${sample4g.code} 核销` : '凭样本原编号核销 4 克（先用）' }}
              </button>
              <span v-if="sample4g?.used" class="tag tag-ok">核销台账已记，不重复计重</span>
            </div>
            <label class="worker-select">
              <span>承复核剖面员（仅列可领任务）</span>
              <select v-model="gapAssignee" data-testid="gap-assignee">
                <option v-for="worker in availableWorkers" :key="worker.id" :value="worker.id">
                  {{ worker.name }}（{{ worker.id }}，{{ worker.reason }}）
                </option>
              </select>
            </label>
            <button class="btn primary" type="button" data-testid="create-gap-task" @click="createGapTask">
              按原号下达补缺任务：只复核 30–40 厘米
            </button>
          </article>

          <!-- 路线 B：整单等待，重核整份范围 -->
          <article class="route-card" data-testid="route-whole">
            <h4>路线二 · 按整单待重核等待</h4>
            <p>30–40 厘米需重核边界，负责人已批准可按整单待重核办理：任务重核整份采用范围 20–40；4 克仍可查但不得标作已用。</p>
            <div class="route-line">
              <button
                class="btn"
                type="button"
                data-testid="set-whole-recheck"
                :disabled="['整单待重核', '复核中', '待核销', '已核销', '已完成'].includes(slip.status)"
                @click="act(store.setWholeSlipRecheck(slip.id))"
              >
                {{ slip.status === '整单待重核' ? '已按整单待重核办理' : '按整单待重核办理' }}
              </button>
              <span class="tag" :class="sample4g?.used ? 'tag-warn' : 'tag-ok'">
                4 克样品：{{ sample4g?.used ? '已标已用（与本路线不符）' : '可查 · 未标已用' }}
              </span>
            </div>
            <label class="worker-select">
              <span>承复核剖面员（仅列可领任务）</span>
              <select v-model="wholeAssignee" data-testid="whole-assignee">
                <option v-for="worker in availableWorkers" :key="worker.id" :value="worker.id">
                  {{ worker.name }}（{{ worker.id }}，{{ worker.reason }}）
                </option>
              </select>
            </label>
            <button class="btn primary" type="button" data-testid="create-whole-task" @click="createWholeTask">
              下达整单复核任务：重核 20–40 厘米全范围
            </button>
          </article>
        </div>

        <div class="ledger-row">
          <button class="btn" type="button" data-testid="verify-ledger" @click="runLedgerCheck">交叠区间核销检查（凭样本原编号）</button>
          <button class="btn" type="button" data-testid="finalize-slip" @click="finalize">核销结案</button>
        </div>
        <pre v-if="ledgerReport" class="ledger-report" data-testid="ledger-result">{{ ledgerReport }}</pre>
      </section>

      <!-- 本单复核任务 -->
      <section class="card" data-testid="slip-task-list">
        <h3>本单复核任务</h3>
        <div v-for="task in slipTasks" :key="task.id" class="task-card" :data-testid="`slip-task-${task.id}`">
          <div class="task-main">
            <span class="mono task-id">{{ task.id }}</span>
            <span class="status-pill" :data-status="task.status">{{ task.status }}</span>
            <span class="tag">{{ task.mode === 'gap-fill' ? '按原号补缺' : '整单重核' }}</span>
            <b>范围 {{ task.scopeText }}</b>
            <span>承办：{{ task.assigneeName }}（{{ task.assigneeId }}）</span>
          </div>
          <p class="task-reason">{{ task.reason }}</p>
          <p v-if="task.resultNote" class="task-result">复核结果：{{ task.resultNote }}（{{ task.completedAt }}）</p>
          <div class="task-actions">
            <button
              v-if="task.status === '待领取'"
              class="btn small"
              type="button"
              :data-testid="`claim-task-${task.id}`"
              @click="act(store.claimTask(task.id))"
            >
              剖面员领取任务
            </button>
            <template v-if="task.status !== '已完成'">
              <input
                v-model="taskNotes[task.id]"
                type="text"
                class="task-note-input"
                :data-testid="`complete-note-${task.id}`"
                placeholder="复核结论（可留空使用默认结论）"
              />
              <button class="btn primary small" type="button" :data-testid="`complete-task-${task.id}`" @click="completeTask(task.id)">
                完成复核
              </button>
            </template>
          </div>
        </div>
        <p v-if="!slipTasks.length" class="muted">尚未派发复核任务。</p>
      </section>

      <!-- 凭据时间线 -->
      <section class="card" data-testid="slip-history">
        <h3>采用单流转历史</h3>
        <ol class="history-list">
          <li v-for="event in slip.events" :key="event.id" :data-testid="`slip-event-${event.id}`">
            <span class="history-at">{{ event.at }}</span>
            <span class="tag">{{ event.kind }}</span>
            <div><b>{{ event.actor }}</b><p>{{ event.message }}</p></div>
          </li>
        </ol>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'

import { useEvidence } from '@/composables/useEvidence'
import type { ActionOutcome } from '@/data/evidence'

const route = useRoute()
const slipId = String(route.params.id ?? '')
const { state, store } = useEvidence()

const message = ref<{ ok: boolean; text: string } | null>(null)
const ledgerReport = ref('')
const gapAssignee = ref('PW-01')
const wholeAssignee = ref('PW-01')
const taskNotes = ref<Record<string, string>>({})
const newSample = ref({ code: '', label: '', depth: 30, weightG: 1, note: '' })

const slip = computed(() => state.value.slips.find((item) => item.id === slipId) ?? null)
const slipSamples = computed(() => state.value.samples.filter((sample) => sample.slipId === slipId))
const sample4g = computed(() => slipSamples.value.find((sample) => sample.weightG === 4) ?? slipSamples.value[0] ?? null)
const slipTasks = computed(() => state.value.tasks.filter((task) => task.slipId === slipId))
const availableWorkers = computed(() => state.value.workers.filter((worker) => worker.available))

function notify(outcome: ActionOutcome) {
  message.value = { ok: outcome.ok, text: outcome.message }
}

function act(outcome: ActionOutcome) {
  notify(outcome)
}

function reload() {
  store.reload()
  message.value = { ok: true, text: '已从本地存储重新读取凭据与最新流转状态' }
}

function writeOff4g() {
  if (!sample4g.value) return
  notify(store.markSampleUsed(sample4g.value.code))
}

function registerSample() {
  const outcome = store.registerSample({
    slipId,
    code: newSample.value.code,
    label: newSample.value.label,
    depth: Number(newSample.value.depth),
    weightG: Number(newSample.value.weightG),
    signNote: newSample.value.note || undefined,
  })
  notify(outcome)
  if (outcome.ok) {
    newSample.value = { code: '', label: '', depth: 30, weightG: 1, note: '' }
  }
}

function createGapTask() {
  notify(
    store.createReviewTask({
      slipId,
      mode: 'gap-fill',
      assigneeId: gapAssignee.value,
      scope: { top: 30, bottom: 40 },
    }),
  )
}

function createWholeTask() {
  notify(
    store.createReviewTask({
      slipId,
      mode: 'whole-recheck',
      assigneeId: wholeAssignee.value,
    }),
  )
}

function completeTask(taskId: string) {
  notify(store.completeTask(taskId, taskNotes.value[taskId] ?? ''))
}

function runLedgerCheck() {
  const report = store.verifySlipLedger(slipId)
  if (!report.entries.length) {
    ledgerReport.value = '台账暂无核销记录；4 克样品未标作已用，整单等待路线下不计重复重量。'
  } else if (report.issues.length) {
    ledgerReport.value = report.issues.map((issue) => `✗ ${issue.code}：${issue.message}`).join('\n')
  } else {
    ledgerReport.value = `✓ 核销检查通过：${report.entries.length} 笔计重均按样本原编号去重，交叠区间未重复计重。\n` +
      report.entries.map((entry) => `· ${entry.sampleCode}（${entry.label}）${entry.weightG} 克 → ${entry.attributedRange.top}–${entry.attributedRange.bottom} 厘米`).join('\n')
  }
}

function finalize() {
  notify(store.closeSlip(slipId))
}
</script>

<style scoped>
.adoption-detail { max-width: 1180px; }
.detail-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
.back-link { display: inline-block; font-size: 13px; margin-bottom: 6px; }
.detail-head h2 { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 0 0 6px; }
.status-pill { border-radius: 999px; padding: 2px 10px; font-size: 12px; background: #eef2f7; color: #344e40; white-space: nowrap; }
.status-pill.large { font-size: 13px; padding: 4px 14px; }
.status-pill[data-status='待办理'] { background: #eef2f7; }
.status-pill[data-status='已签领'] { background: #e7f0e9; color: #2c6b41; }
.status-pill[data-status='整单待重核'] { background: #fdf0d9; color: #9a5b06; }
.status-pill[data-status='复核中'] { background: #e3edff; color: #1f4fa8; }
.status-pill[data-status='已核销'] { background: #eaf6ec; color: #1d6b35; }
.status-pill[data-status='已完成'] { background: #dce9cc; color: #163e32; }
.status-pill[data-status='未标已用'] { background: #fdf0d9; color: #9a5b06; }
.detail-message { border-radius: 8px; padding: 10px 14px; font-size: 13px; margin: 0 0 12px; background: #fdecec; border: 1px solid #f3b4ad; color: #b42318; }
.detail-message.ok { background: #eaf6ec; border-color: #b7dcc0; color: #1d6b35; }
.card { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 18px; margin-bottom: 14px; }
.card h3 { margin: 0 0 12px; font-size: 16px; }
.credential-card .data-table .link { white-space: nowrap; }
.card-head-row { display: flex; justify-content: space-between; align-items: center; }
.lock-badge { font-size: 12px; background: #eef4f0; border: 1px solid var(--border); border-radius: 999px; padding: 3px 12px; color: #2c6b41; }
.field-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px; margin: 0; }
.field-grid dt { font-size: 12px; color: var(--muted); }
.field-grid dd { margin: 3px 0 0; font-size: 14px; }
.range-strong { font-size: 18px !important; font-weight: 700; color: var(--brand); }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 12.5px; }
.alert-card { border-radius: 12px; padding: 16px 18px; margin-bottom: 14px; }
.alert-card.warn { background: #fff7ed; border: 1px solid #f0c98a; }
.alert-card h3 { margin: 0 0 8px; font-size: 15px; color: #9a5b06; }
.alert-card p { margin: 6px 0; font-size: 13px; line-height: 1.7; }
.credential-boundary { font-size: 14px; margin: 0 0 12px; }
.sign-note { display: block; color: var(--muted); margin-top: 4px; max-width: 320px; }
.approval-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.approval-items li { display: flex; gap: 12px; align-items: flex-start; }
.approval-items p { margin: 4px 0 0; font-size: 13px; color: #344e40; line-height: 1.6; }
.tag { display: inline-block; font-style: normal; font-size: 11.5px; border-radius: 999px; padding: 2px 10px; background: #eef2f7; color: #50665e; white-space: nowrap; }
.tag-ok { background: #eaf6ec; color: #1d6b35; }
.tag-warn { background: #fdf0d9; color: #9a5b06; }
.action-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 14px; }
.muted { color: var(--muted); font-size: 13px; }
.route-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.route-card { border: 1px solid var(--border); border-radius: 10px; padding: 14px; background: #fafdfb; display: flex; flex-direction: column; gap: 10px; }
.route-card h4 { margin: 0; font-size: 14.5px; }
.route-card p { margin: 0; font-size: 12.5px; color: #50665e; line-height: 1.7; }
.route-line { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.worker-select { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.worker-select select { padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; }
.ledger-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
.ledger-report { background: #1e293b; color: #d7f0dd; border-radius: 8px; padding: 12px 14px; font-size: 12px; line-height: 1.7; overflow-x: auto; white-space: pre-wrap; margin: 12px 0 0; }
.task-card { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; background: #fafdfb; }
.task-main { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; }
.task-id { font-weight: 700; color: var(--brand); }
.task-reason { margin: 8px 0; font-size: 12.5px; color: #50665e; line-height: 1.6; }
.task-result { margin: 6px 0; font-size: 12.5px; color: #1d6b35; }
.task-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.task-note-input { flex: 1; min-width: 220px; padding: 7px 10px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; font-size: 13px; }
.btn.small { min-height: 32px; padding: 4px 10px; font-size: 12px; }
.history-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
.history-list li { display: grid; grid-template-columns: 150px 90px 1fr; gap: 10px; padding: 10px 0; border-bottom: 1px dashed var(--border); align-items: start; }
.history-list li:last-child { border-bottom: none; }
.history-at { font-size: 12px; color: var(--muted); font-family: 'IBM Plex Mono', monospace; padding-top: 2px; }
.history-list p { margin: 4px 0 0; font-size: 13px; line-height: 1.6; }
.register-sample { margin-top: 14px; border-top: 1px dashed var(--border); padding-top: 14px; }
.register-sample h4 { margin: 0 0 10px; font-size: 14px; }
.register-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 14px; margin-bottom: 10px; }
.register-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.register-grid input { padding: 8px; border: 1px solid #9eafa4; border-radius: 6px; font: inherit; }
.register-note { grid-column: span 2; }
@media (max-width: 900px) {
  .field-grid, .route-grid { grid-template-columns: 1fr; }
  .register-grid { grid-template-columns: 1fr; }
  .register-note { grid-column: span 1; }
  .history-list li { grid-template-columns: 1fr; }
}
</style>
