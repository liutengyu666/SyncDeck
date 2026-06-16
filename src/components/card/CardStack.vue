<template>
  <div class="card-stack" @dblclick="handleFlip">
    <!-- 空状态 -->
    <div v-if="cards.length === 0" class="card-stack__empty">
      <div class="empty-icon">📇</div>
      <p class="empty-title">暂无复习卡片</p>
      <p class="empty-desc">导入 Markdown 笔记仓库或文件夹<br />SyncDeck 将自动生成复习卡片</p>
    </div>

    <!-- 卡片栈 -->
    <div v-else class="card-stack__deck-area">
      <TransitionGroup name="card" tag="div" class="card-stack__container">
        <!-- 牌堆底座（静态装饰） -->
        <div
          v-for="n in deckBaseCount"
          :key="'deck-' + n"
          class="deck-plate"
          :style="deckPlateStyle(n)"
        />
        <CardItem
          v-for="(card, index) in visibleCards"
          :key="card.id"
          :card="card"
          :stack-index="index"
          @swipe="handleSwipe"
          @flip="handleFlip"
        />
      </TransitionGroup>
    </div>

    <!-- 进度 + 统计 -->
    <div v-if="cards.length > 0" class="card-stack__progress">
      <div class="progress-bar">
        <div class="progress-fill" :style="{ width: progressPercent + '%' }" />
      </div>
      <span class="progress-text">{{ progressText }}</span>
      <div class="stats-row">
        <span v-if="streak > 0" class="stat-item" title="连续复习天数">
          🔥 {{ streak }} 天
        </span>
        <span v-if="totalReviewed > 0" class="stat-item" title="掌握率">
          📊 {{ retentionRate }}%
        </span>
      </div>
    </div>

    <!-- 快捷键提示 -->
    <div v-if="cards.length > 0" class="card-stack__shortcuts">
      <span class="shortcut-key"><kbd>Space</kbd> 翻转</span>
      <span class="shortcut-key"><kbd>1</kbd> 遗忘</span>
      <span class="shortcut-key"><kbd>2</kbd> 模糊</span>
      <span class="shortcut-key"><kbd>3</kbd> 掌握</span>
      <span class="shortcut-key"><kbd>← →</kbd> 滑动</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch, ref, provide, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { useCardStore } from '@/stores/card'
import CardItem from './CardItem.vue'
import type { SwipeDirection, ReviewRating } from '@/types'

const cardStore = useCardStore()
const { visibleCards, cards, currentCard, remaining, reviewedToday, streak, totalReviewed, retentionRate } =
  storeToRefs(cardStore)

// ===== 键盘快捷键：provide/inject 桥接 CardItem.flip() =====
const flipCurrent = ref<(() => void) | null>(null)
provide('registerFlip', (fn: () => void) => {
  flipCurrent.value = fn
})

function handleKeydown(e: KeyboardEvent) {
  if (!currentCard.value) return
  // 避免在输入框中误触
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

  switch (e.key) {
    case ' ':
    case 'Enter':
      e.preventDefault()
      flipCurrent.value?.()
      break
    case '1':
      e.preventDefault()
      handleSwipe('left', 1 as ReviewRating)
      break
    case '2':
      e.preventDefault()
      handleSwipe('left', 3 as ReviewRating)
      break
    case '3':
      e.preventDefault()
      handleSwipe('right', 5 as ReviewRating)
      break
    case 'ArrowLeft':
      e.preventDefault()
      handleSwipe('left', 1 as ReviewRating)
      break
    case 'ArrowRight':
      e.preventDefault()
      handleSwipe('right', 5 as ReviewRating)
      break
  }
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))

// ===== JIT 按需出题 + 后台预热 =====
// 当切换到新卡片时：处理当前卡片 + 预热后两张
watch(currentCard, (card) => {
  if (!card) return

  // 当前卡片未处理 → 立即处理
  if (!card.aiGenerated && !cardStore.loadingCardIds.has(card.id)) {
    cardStore.processPendingCard(card)
      .then(() => {
        // 当前卡片处理完成后，预热接下来的 2 张
        cardStore.prewarmCards(1, 2)
      })
      .catch(() => {
        // 即使失败也尝试预热
        cardStore.prewarmCards(1, 2)
      })
  } else if (card.aiGenerated) {
    // 当前卡片已就绪，预热后续卡片
    cardStore.prewarmCards(1, 2)
  }
})

const progressPercent = computed(() => {
  const total = reviewedToday.value + remaining.value
  if (total === 0) return 0
  return Math.round((reviewedToday.value / total) * 100)
})

const progressText = computed(() => {
  return `今日 ${reviewedToday.value} / 剩余 ${remaining.value}`
})

/** 可见卡片背后显示几张"虚卡片"来体现堆叠厚度（最多 5 张，懒渲染） */
const deckBaseCount = computed(() =>
  Math.min(Math.max(cards.value.length - visibleCards.value.length, 0), 5)
)

function deckPlateStyle(n: number) {
  const depth = visibleCards.value.length + n - 1
  const offset = depth * 16
  const scale = 1 - depth * 0.06
  const tilt = (depth + 1) % 2 === 0 ? depth * 2 : depth * -2
  const brightness = 1 - depth * 0.15
  return {
    transform: `translateY(${-offset}px) scale(${scale}) rotate(${tilt}deg)`,
    filter: `brightness(${Math.max(0.1, brightness)})`,
    zIndex: 10 - visibleCards.value.length - n,
  }
}

function handleSwipe(direction: SwipeDirection, rating: ReviewRating) {
  if (!currentCard.value) return

  const reviewResult = {
    cardId: currentCard.value.id,
    rating,
    direction,
    timestamp: Date.now(),
  }

  // 修复：必须传入 reviewResult，Store 才会更新 FSRS 状态并持久化
  cardStore.swipeCard(direction, reviewResult)

  // 后台写入复习记录
  cardStore.commitReview(reviewResult)
}

function handleFlip() {
  // 双击翻转时不需要额外的 store 操作，CardItem 自行管理翻转状态
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.card-stack {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.card-stack__deck-area {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 0;
}

.card-stack__container {
  position: relative;
  width: 360px;
  height: 480px;
  max-width: calc(100% - @space-xl * 2);
  max-height: 70vh;
}

// ===== 牌堆底座 =====
.deck-plate {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border-radius: @radius-lg;
  border: 1px solid @color-border;
  background: @color-bg-card;
  pointer-events: none;
  transition: all 350ms cubic-bezier(0.25, 0.8, 0.25, 1);
}

// ===== 卡片进出动画 =====
.card-enter-active {
  transition: all 300ms ease;
  position: absolute;
}

.card-leave-active {
  position: absolute;
}

.card-enter-from {
  opacity: 0;
  transform: translateY(30px) scale(0.95);
}

.card-leave-to {
  // 该阶段由 CardItem 自行处理飞走动画
  opacity: 0;
}

.card-move {
  transition: transform 250ms ease;
}

// ===== 空状态 =====
.card-stack__empty {
  text-align: center;
  color: @color-text-muted;
}

.empty-icon {
  font-size: 48px;
  margin-bottom: @space-md;
}

.empty-title {
  font-size: @font-size-lg;
  color: @color-text-secondary;
  margin-bottom: @space-sm;
}

.empty-desc {
  font-size: @font-size-sm;
  line-height: 1.6;
}

// ===== 进度条 =====
.card-stack__progress {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: @space-sm;
  min-width: 200px;
  padding: @space-md 0 calc(@space-lg + env(safe-area-inset-bottom, 0px));
  flex-shrink: 0;
}

.progress-bar {
  width: 100%;
  height: 4px;
  background: @color-surface;
  border-radius: 2px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: @color-accent;
  border-radius: 2px;
  transition: width 300ms ease;
}

.progress-text {
  font-size: @font-size-xs;
  color: @color-text-muted;
}

.stats-row {
  display: flex;
  align-items: center;
  gap: @space-md;
  margin-top: 2px;
}

.stat-item {
  font-size: @font-size-xs;
  color: @color-text-muted;
}

// ===== 快捷键提示 =====
.card-stack__shortcuts {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: @space-md;
  flex-wrap: wrap;
  padding: 0 @space-md @space-md;
  opacity: 0.5;
  transition: opacity @transition-fast;

  &:hover {
    opacity: 0.8;
  }
}

.shortcut-key {
  font-size: 11px;
  color: @color-text-muted;
  white-space: nowrap;

  kbd {
    display: inline-block;
    padding: 1px 5px;
    font-size: 10px;
    font-family: @font-family;
    color: @color-text-muted;
    background: @color-surface;
    border: 1px solid @color-border;
    border-radius: 3px;
    margin-right: 2px;
    line-height: 1.4;
  }
}
</style>
