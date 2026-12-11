<template>
  <section class="adoption-panel" data-testid="root-adoption-panel">
    <header class="adoption-head">
      <div>
        <h3>层段采用单（土壤剖面证据移交）</h3>
        <p class="adoption-desc">
          采用单标出原孔位、深度区间与所属确认批次；同一孔位同一深度不跨孔借用，边界更正后原申请深度保持不变。
        </p>
      </div>
      <RouterLink class="btn" to="/soil/evidence" data-testid="panel-open-evidence">
        打开层段证据对照视图
      </RouterLink>
    </header>

    <div class="adoption-stats" data-testid="adoption-stats">
      <span class="adoption-stat"><b>{{ state.slips.length }}</b> 张采用单</span>
      <span class="adoption-stat"><b>{{ activeSlips.length }}</b> 在办</span>
      <span class="adoption-stat"><b>{{ wholeRecheckCount }}</b> 整单待重核</span>
      <span class="adoption-stat"><b>{{ state.tasks.filter((t) => t.status !== '已完成').length }}</b> 个复核任务</span>
    </div>

    <div v-if="handoffSlip" class="handoff-banner" data-testid="selection-handoff">
      证据对照视图已选深度并切换到根系采样：
      <b>{{ handoffSlip.depthText }}</b>（原孔位 {{ handoffSlip.boreholeName }} · 批次 {{ handoffSlip.batchId }}）
      <RouterLink class="link" :to="`/root/adoption/${handoffSlip.id}`" data-testid="handoff-open-slip">
        打开层段采用单 {{ handoffSlip.id }} 凭据 →
      </RouterLink>
    </div>

    <div class="table-scroll">
      <table class="data-table adoption-table" data-testid="adoption-list">
        <thead>
          <tr>
            <th>层段采用编号</th>
            <th>原孔位</th>
            <th>深度区间</th>
            <th>所属确认批次</th>
            <th>状态</th>
            <th>边界关联</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="slip in state.slips"
            :key="slip.id"
            :data-testid="`adoption-row-${slip.id}`"
            :data-status="slip.status"
          >
            <td class="mono slip-id-cell">{{ slip.id }}</td>
            <td>{{ slip.boreholeId }}<br /><small>{{ slip.boreholeName }}</small></td>
            <td><b>{{ slip.depthText }}</b></td>
            <td class="mono">{{ slip.batchId }}</td>
            <td><span class="status-pill" :data-status="slip.status">{{ slip.status }}</span></td>
            <td>
              <span v-if="slip.boundaryLink" class="link-warn">
                {{ slip.boundaryLink.oldDepth }}→{{ slip.boundaryLink.newDepth }} 厘米已更正
              </span>
              <span v-else class="muted">原边界</span>
            </td>
            <td class="row-actions">
              <RouterLink
                class="link"
                :to="`/root/adoption/${slip.id}`"
                :data-testid="`open-adoption-${slip.id}`"
              >
                打开根系凭据
              </RouterLink>
            </td>
          </tr>
          <tr v-if="!state.slips.length">
            <td colspan="7" class="empty-state">还没有层段采用单，请到土壤剖面的层段证据对照视图选择深度提交。</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="task-section">
      <h4>边界复核任务（交给能领任务的剖面员）</h4>
      <div class="worker-row" data-testid="worker-board">
        <span
          v-for="worker in state.workers"
          :key="worker.id"
          class="worker-chip"
          :class="{ available: worker.available }"
          :data-testid="`worker-${worker.id}`"
        >
          <b>{{ worker.name }}</b>（{{ worker.id }} · 剖面员）
          <em>{{ worker.available ? '可领任务' : `不可领：${worker.reason}` }}</em>
        </span>
      </div>
      <div class="table-scroll">
        <table class="data-table task-table" data-testid="task-list">
          <thead>
            <tr>
              <th>任务编号</th>
              <th>原采用号</th>
              <th>办理方式</th>
              <th>复核范围</th>
              <th>承办剖面员</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="task in state.tasks" :key="task.id" :data-testid="`task-row-${task.id}`" :data-status="task.status">
              <td class="mono">{{ task.id }}</td>
              <td class="mono">{{ task.slipNo }}</td>
              <td>{{ task.mode === 'gap-fill' ? '按原号补缺（仅 30–40）' : '整单重核（20–40 全范围）' }}</td>
              <td><b>{{ task.scopeText }}</b></td>
              <td>{{ task.assigneeName }}<small v-if="!task.assigneeCanClaim">（当前不可领）</small></td>
              <td><span class="status-pill" :data-status="task.status">{{ task.status }}</span></td>
              <td class="row-actions">
                <button
                  v-if="task.status === '待领取'"
                  class="link"
                  type="button"
                  :data-testid="`panel-claim-task-${task.id}`"
                  @click="claim(task.id)"
                >
                  剖面员领取
                </button>
                <RouterLink class="link" :to="`/root/adoption/${task.slipId}`">办理详情</RouterLink>
              </td>
            </tr>
            <tr v-if="!state.tasks.length">
              <td colspan="7" class="empty-state">
                暂无复核任务：签领采用单并选择办理方式后，任务会实际派发给可领任务的剖面员。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { clearHandoff, readHandoff, type AdoptionSlip } from '@/data/evidence'
import { useEvidence } from '@/composables/useEvidence'

const { state, store } = useEvidence()
const handoffSlip = ref<AdoptionSlip | null>(null)

const activeSlips = computed(() => state.value.slips.filter((slip) => !['已撤回', '已完成', '已核销'].includes(slip.status)))
const wholeRecheckCount = computed(() => state.value.slips.filter((slip) => slip.status === '整单待重核').length)

onMounted(() => {
  const handoff = readHandoff()
  if (handoff) {
    handoffSlip.value = state.value.slips.find((slip) => slip.id === handoff.slipId) ?? null
    clearHandoff()
  }
})

function claim(taskId: string) {
  const outcome = store.claimTask(taskId)
  if (!outcome.ok) {
    window.alert(outcome.message)
  }
}
</script>

<style scoped>
.adoption-panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
  margin: 18px 0;
}
.adoption-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 14px;
  flex-wrap: wrap;
}
.adoption-head h3 { margin: 0 0 6px; font-size: 18px; }
.adoption-desc { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.6; max-width: 760px; }
.adoption-stats { display: flex; gap: 10px; flex-wrap: wrap; margin: 14px 0; }
.adoption-stat {
  background: #eef4f0;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 13px;
  color: #344e40;
}
.adoption-stat b { font-family: 'IBM Plex Mono', monospace; font-size: 16px; margin-right: 4px; color: var(--brand); }
.handoff-banner {
  background: #e3edff;
  border: 1px solid #a9c4f5;
  color: #1f4fa8;
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin-bottom: 12px;
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.adoption-table td small { color: var(--muted); }
.mono { font-family: 'IBM Plex Mono', monospace; font-size: 12px; }
.slip-id-cell { font-weight: 700; color: var(--brand); white-space: nowrap; }
.status-pill {
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  background: #eef2f7;
  color: #344e40;
  white-space: nowrap;
}
.status-pill[data-status='待办理'] { background: #eef2f7; }
.status-pill[data-status='已签领'] { background: #e7f0e9; color: #2c6b41; }
.status-pill[data-status='整单待重核'] { background: #fdf0d9; color: #9a5b06; }
.status-pill[data-status='复核中'] { background: #e3edff; color: #1f4fa8; }
.status-pill[data-status='已核销'] { background: #eaf6ec; color: #1d6b35; }
.status-pill[data-status='已完成'] { background: #dce9cc; color: #163e32; }
.link-warn { color: #b42318; font-size: 12px; }
.muted { color: var(--muted); font-size: 12px; }
.task-section { margin-top: 18px; }
.task-section h4 { margin: 0 0 10px; font-size: 15px; }
.worker-row { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.worker-chip {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 8px 12px;
  font-size: 12.5px;
  background: #f6f8f6;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.worker-chip.available { border-color: #9ec7ab; background: #eef7f0; }
.worker-chip em { font-style: normal; color: var(--muted); font-size: 11.5px; }
.worker-chip.available em { color: #1d6b35; }
</style>
