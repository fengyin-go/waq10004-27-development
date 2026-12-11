import { onMounted, onUnmounted, shallowRef } from 'vue'

import { evidenceStore, type EvidenceState } from '@/data/evidence'

// 把框架无关的 evidenceStore 接到 Vue 响应式上；跨窗口 storage 事件会触发 reload。
export function useEvidence() {
  const state = shallowRef<EvidenceState>(evidenceStore.getState())
  const sync = () => {
    state.value = evidenceStore.getState()
  }
  let unsubscribe: (() => void) | null = null
  onMounted(() => {
    evidenceStore.reload()
    sync()
    unsubscribe = evidenceStore.subscribe(sync)
  })
  onUnmounted(() => {
    if (unsubscribe) unsubscribe()
  })
  return { state, store: evidenceStore }
}
