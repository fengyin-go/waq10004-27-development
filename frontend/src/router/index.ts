import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import SoilEvidenceView from '@/views/SoilEvidenceView.vue'
import AdoptionDetailView from '@/views/AdoptionDetailView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/soil/evidence', name: 'soil-evidence', component: SoilEvidenceView },
    { path: '/root/adoption/:id', name: 'root-adoption-detail', component: AdoptionDetailView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
