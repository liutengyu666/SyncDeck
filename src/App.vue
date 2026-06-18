<template>
  <AppLayout v-if="ready" />
  <div v-else class="app-loading">
    <div class="spinner" />
    <p>SyncDeck 启动中...</p>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import AppLayout from '@/components/layout/AppLayout.vue'
import { runStartupImport } from '@/services/startup'
import { clearCardsAndReviews } from '@/services/storage'

const ready = ref(false)
const CLEAR_FLAG = 'syncedeck-clear-cards-v6'

onMounted(async () => {
  console.log(`[SyncDeck] App 启动，检查清除标记: ${CLEAR_FLAG}=${localStorage.getItem(CLEAR_FLAG) || '未设置'}`)

  if (!localStorage.getItem(CLEAR_FLAG)) {
    localStorage.setItem(CLEAR_FLAG, '1')
    try {
      await clearCardsAndReviews()
      console.log(`[SyncDeck] ✅ 旧卡片已清除（标记: ${CLEAR_FLAG}）`)
    } catch (e) {
      console.warn('[SyncDeck] 清除卡片失败', e)
    }
  } else {
    console.log(`[SyncDeck] 清除标记已存在，跳过`)
  }

  // 先清卡再导入，最后才渲染子组件，防止 ReviewView 读到旧数据
  await runStartupImport()
  ready.value = true
})
</script>

<style scoped>
.app-loading {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: #F7F5F0;
  color: #8A8377;
  font-size: 14px;
}

.spinner {
  width: 32px;
  height: 32px;
  border: 3px solid #E0DCD3;
  border-top-color: #A85C50;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }
</style>
