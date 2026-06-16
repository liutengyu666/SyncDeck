import { createRouter, createWebHashHistory } from 'vue-router'
import ReviewView from '@/views/ReviewView.vue'
import NotesView from '@/views/NotesView.vue'
import NoteDetail from '@/views/NoteDetail.vue'
import SettingsView from '@/views/SettingsView.vue'

const routes = [
  { path: '/', name: 'review', component: ReviewView },
  { path: '/notes', name: 'notes', component: NotesView },
  { path: '/notes/:id', name: 'note-detail', component: NoteDetail },
  { path: '/settings', name: 'settings', component: SettingsView },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

export default router
