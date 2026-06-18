<template>
  <div class="review-view">
    <!-- 加载中 -->
    <div v-if="loading" class="gen-status">
      <div class="spinner" />
      <p>加载卡片...</p>
    </div>

    <!-- 无笔记：引导导入 -->
    <div v-else-if="!notesExist" class="gen-prompt">
      <div class="gen-icon">📇</div>
      <p class="gen-title">暂无复习素材</p>
      <p class="gen-desc">导入 Markdown 笔记后，AI 将按需为您生成复习卡片</p>
      <router-link to="/settings" class="btn-generate" style="display: inline-block; text-decoration: none;">
        ⚙ 去导入笔记
      </router-link>
    </div>

    <!-- 卡片栈（JIT：卡片在展示时按需 AI 生成） -->
    <CardStack v-else />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useCardStore } from '@/stores/card'
import { useSettingsStore } from '@/stores/settings'
import { loadAllNotes, loadAllCards } from '@/services/storage'
import type { Card, NoteSource } from '@/types'
import CardStack from '@/components/card/CardStack.vue'

const cardStore = useCardStore()
const settingsStore = useSettingsStore()

const loading = ref(true)
const notesExist = ref(false)

onMounted(async () => {
  try {
    // 0. Pinia store 跨路由保留：已有卡片则复用，不重载（clearCardsAndReviews 会 reset）
    if (cardStore.remaining > 0) {
      console.log(`[ReviewView] 复用已有 ${cardStore.remaining} 张卡片，保持当前位置`)
      notesExist.value = true
      loading.value = false
      cardStore.startBackgroundPrewarm(10)
      return
    }

    // 1. 加载已有卡片
    let savedCards: Card[] = []
    try {
      savedCards = await loadAllCards()
    } catch (e) {
      console.warn('[ReviewView] 加载卡片失败', e)
      savedCards = []
    }
    const hasGeneratedCards = savedCards.some((c) => c.aiGenerated)

    console.log(
      `[ReviewView] 加载到 ${savedCards.length} 张卡片，` +
      `aiGenerated=${savedCards.filter(c => c.aiGenerated).length}，` +
      `pending=${savedCards.filter(c => !c.aiGenerated).length}`
    )

    if (hasGeneratedCards) {
      // 已有 AI 生成的卡片，直接进入复习
      cardStore.loadCards(savedCards)
      notesExist.value = true // 有卡片就不用显示"无复习素材"
      loading.value = false
      // 后台检查是否有新笔记需要创建 pending 卡片，然后启动预热
      checkNewNotes().then(() => {
        cardStore.startBackgroundPrewarm(10)
      })
      return
    }

    // 2. 无 AI 卡片 → 加载笔记，按需创建 pending 卡片
    let notes: NoteSource[] = []
    try {
      notes = await loadAllNotes()
    } catch (e) {
      console.warn('[ReviewView] 加载笔记失败', e)
      notes = []
    }
    notesExist.value = notes.length > 0

    if (notes.length > 0) {
      const dailyLimit = settingsStore.settings.dailyNewCards || 20
      await cardStore.ensureCardsForNotes(
        notes.map(n => ({ id: n.id, fileName: n.fileName, path: n.path })),
        dailyLimit
      )

      // 立即触发首张卡片的 AI 处理
      if (cardStore.currentCard && !cardStore.currentCard.aiGenerated) {
        cardStore.processPendingCard(cardStore.currentCard)
      }
    } else {
      cardStore.loadCards([])
    }

    loading.value = false

    // 启动后台预热队列：不阻塞 UI，静默处理前 10 张待出题卡片
    cardStore.startBackgroundPrewarm(10)
  } catch (e) {
    console.warn('[ReviewView] 加载失败', e)
    loading.value = false
    // 只要 store 中有卡片就展示卡片栈，不掩盖为空状态
    notesExist.value = cardStore.cards.length > 0
  }
})

/** 静默检查是否有新笔记需要建卡（已有复习中的卡片时调用） */
async function checkNewNotes() {
  try {
    const notes = await loadAllNotes()
    if (notes.length === 0) return
    const dailyLimit = settingsStore.settings.dailyNewCards || 20
    await cardStore.ensureCardsForNotes(
      notes.map(n => ({ id: n.id, fileName: n.fileName, path: n.path })),
      dailyLimit
    )
  } catch {
    // 静默失败
  }
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.review-view {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

// ===== 生成提示页（无笔记） =====
.gen-prompt {
  text-align: center;
  color: @color-text-muted;
  max-width: 280px;
}

.gen-icon {
  font-size: 56px;
  margin-bottom: @space-lg;
}

.gen-title {
  font-size: @font-size-lg;
  color: @color-text-secondary;
  margin-bottom: @space-sm;
  font-weight: 600;
}

.gen-desc {
  font-size: @font-size-sm;
  line-height: 1.6;
  margin-bottom: @space-xl;
}

.btn-generate {
  padding: @space-sm @space-xl;
  border-radius: @radius-sm;
  font-size: @font-size-base;
  font-weight: 600;
  background: @color-accent;
  color: @color-bg-card;
  transition: all @transition-fast;

  &:hover { background: @color-accent-hover; transform: scale(1.03); }
}

// ===== 加载状态 =====
.gen-status {
  text-align: center;
  color: @color-text-secondary;

  p {
    margin: @space-md 0 @space-xs;
    font-size: @font-size-sm;
  }

  .spinner {
    width: 32px; height: 32px;
    border: 3px solid @color-border;
    border-top-color: @color-accent;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    margin: 0 auto;
  }
}

@keyframes spin { to { transform: rotate(360deg); } }
</style>
