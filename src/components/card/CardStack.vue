<template>
  <div class="card-stack" @dblclick="handleFlip">
    <!-- 空状态 -->
    <div v-if="cards.length === 0" class="card-stack__empty">
      <div class="empty-icon">📇</div>
      <p class="empty-title">暂无复习卡片</p>
      <p class="empty-desc">
        导入 Markdown 笔记仓库或文件夹<br />SyncDeck 将自动生成复习卡片
      </p>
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

    <!-- 进度 -->
    <div v-if="cards.length > 0" class="card-stack__progress">
      <div class="progress-bar">
        <div
          class="progress-fill"
          :style="{ width: groupProgressPercent + '%' }"
        />
      </div>
      <span class="progress-text">{{ progressText }}</span>
    </div>

    <!-- 组间休息弹窗 -->
    <div v-if="showGroupBreak" class="break-overlay">
      <div class="break-card">
        <div class="break-icon">☕</div>
        <h3 class="serif">本组完成</h3>
        <p class="break-sub">
          已连续复习 <strong>{{ cardStore.groupReviewed }}</strong> 张卡片
        </p>
        <div class="break-divider"></div>
        <p class="break-hint">休息一下，准备好了再继续</p>
        <button class="btn-continue" @click="cardStore.continueNextGroup()">
          继续下一组
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch, ref, provide, onMounted, onUnmounted } from "vue";
import { storeToRefs } from "pinia";
import { useCardStore } from "@/stores/card";
import { useSettingsStore } from "@/stores/settings";
import CardItem from "./CardItem.vue";
import type { SwipeDirection, ReviewRating } from "@/types";

const cardStore = useCardStore();
const settingsStore = useSettingsStore();
const {
  visibleCards,
  cards,
  currentCard,
  reviewedToday,
  groupReviewed,
  showGroupBreak,
} = storeToRefs(cardStore);

// ===== 键盘快捷键：provide/inject 桥接 CardItem.flip() =====
const flipCurrent = ref<(() => void) | null>(null);
provide("registerFlip", (fn: () => void) => {
  flipCurrent.value = fn;
});

function handleKeydown(e: KeyboardEvent) {
  if (!currentCard.value) return;
  // 避免在输入框中误触
  if (
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return;

  switch (e.key) {
    case " ":
    case "Enter":
      e.preventDefault();
      flipCurrent.value?.();
      break;
    case "1":
      e.preventDefault();
      handleSwipe("left", 1 as ReviewRating);
      break;
    case "2":
      e.preventDefault();
      handleSwipe("left", 3 as ReviewRating);
      break;
    case "3":
      e.preventDefault();
      handleSwipe("right", 5 as ReviewRating);
      break;
    case "ArrowLeft":
      e.preventDefault();
      handleSwipe("left", 1 as ReviewRating);
      break;
    case "ArrowRight":
      e.preventDefault();
      handleSwipe("right", 5 as ReviewRating);
      break;
  }
}

onMounted(() => window.addEventListener("keydown", handleKeydown));
onUnmounted(() => window.removeEventListener("keydown", handleKeydown));

// ===== JIT 按需出题（仅处理当前卡片，预热由 ReviewView 后台队列负责） =====
watch(currentCard, (card) => {
  if (!card) return;

  // 当前卡片未处理 → 立即处理（骨架屏 + 实时调用）
  if (!card.aiGenerated && !cardStore.loadingCardIds.has(card.id)) {
    cardStore.processPendingCard(card);
  }
});

const groupSize = computed(() => settingsStore.settings.cardsPerGroup || 10);

const groupProgressPercent = computed(() => {
  if (groupSize.value === 0) return 0;
  return Math.min(
    100,
    Math.round((groupReviewed.value / groupSize.value) * 100),
  );
});

const progressText = computed(() => {
  const g = groupReviewed.value;
  const s = groupSize.value;
  return `组 ${g}/${s} · 今日 ${reviewedToday.value}`;
});

/** 可见卡片背后显示几张"虚卡片"来体现堆叠厚度（最多 5 张，懒渲染） */
const deckBaseCount = computed(() =>
  Math.min(Math.max(cards.value.length - visibleCards.value.length, 0), 5),
);

function deckPlateStyle(n: number) {
  const depth = visibleCards.value.length + n - 1;

  // 与 CardItem 保持完全一致的视觉参数
  const yOffset = depth * 14;
  const scale = 1 - depth * 0.045;
  const rotations = [0, 1.2, -0.8, 0.5, -1];
  const tilt = rotations[depth % rotations.length];
  const alpha = 1 - depth * 0.15;

  return {
    transform: `translateY(${yOffset}px) scale(${scale}) rotate(${tilt}deg)`,
    opacity: Math.max(0, alpha), // 限制最小透明度不为负数
    zIndex: 10 - depth,
  };
}

function handleSwipe(direction: SwipeDirection, rating: ReviewRating) {
  if (!currentCard.value) return;

  const reviewResult = {
    cardId: currentCard.value.id,
    rating,
    direction,
    timestamp: Date.now(),
  };

  // 修复：必须传入 reviewResult，Store 才会更新 FSRS 状态并持久化
  cardStore.swipeCard(direction, reviewResult);

  // 后台写入复习记录
  cardStore.commitReview(reviewResult);
}

function handleFlip() {
  // 双击翻转时不需要额外的 store 操作，CardItem 自行管理翻转状态
}
</script>

<style lang="less" scoped>
@import "@/styles/variables.less";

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
  border-radius: @radius-sm; // 修正：与真实的卡片圆角保持一致
  border: 1px solid @color-border;
  background: @color-bg-card;
  box-shadow: @shadow-card; // 修正：加上阴影，才会有真正的层次感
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

// ===== 组间休息弹窗 =====
.break-overlay {
  position: absolute;
  inset: 0;
  background: rgba(247, 245, 240, 0.85);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 200;
  animation: breakFadeIn 0.35s ease;
}

@keyframes breakFadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.break-card {
  width: 280px;
  background: #fefdfc;
  border: 1px solid @color-border;
  border-radius: @radius-md;
  box-shadow: 0 12px 48px rgba(58, 53, 47, 0.1);
  padding: @space-xl @space-lg;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;

  .break-icon {
    font-size: 40px;
    margin-bottom: @space-sm;
  }

  h3 {
    font-size: @font-size-lg;
    color: @color-text-primary;
    margin-bottom: @space-xs;
  }

  .break-sub {
    font-size: @font-size-sm;
    color: @color-text-secondary;

    strong {
      color: @color-text-primary;
      font-weight: 700;
    }
  }
}

.break-divider {
  width: 40px;
  height: 1px;
  background: @color-border-hover;
  margin: @space-md 0;
}

.break-hint {
  font-size: @font-size-xs;
  color: @color-text-muted;
  margin-bottom: @space-lg;
}

.btn-continue {
  width: 100%;
  padding: 12px;
  background: @color-text-primary;
  color: #fefdfc;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 500;
  letter-spacing: 0.08em;
  transition: transform @transition-fast;

  &:active {
    transform: scale(0.97);
  }
}
</style>
