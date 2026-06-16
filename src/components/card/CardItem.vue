<template>
  <div
    class="card-item"
    :class="{
      'card-item--swiping': isSwiping,
      'card-item--flipped': isFlipped,
      'card-item--swipe-left': swipeOut === 'left',
      'card-item--swipe-right': swipeOut === 'right',
    }"
    :style="cardStyle"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
  >
    <!-- ===== 正面：问题 / 骨架屏 ===== -->
    <div class="card-face card-face--front" @dblclick="flip">
      <!-- AI 处理中骨架屏 -->
      <div v-if="isLoading && !card.aiGenerated" class="card-content card-skeleton">
        <div class="skeleton-brain">🧠</div>
        <div class="skeleton-bar skeleton-bar--long"></div>
        <div class="skeleton-bar skeleton-bar--medium"></div>
        <div class="skeleton-bar skeleton-bar--short"></div>
        <p class="skeleton-text">AI 正在为您提取核心考点...</p>
      </div>
      <!-- 正常问题 -->
      <div v-else class="card-content">
        <Quote class="quote-icon" :size="28" :stroke-width="1" />
        <h2 class="card-question serif">{{ card.question }}</h2>
        <div class="divider"></div>
        <button class="btn-flip-hint" @pointerdown.stop @click.stop="flip">
          <RotateCcw :size="13" :stroke-width="1.5" />
          <span>翻转查看答案</span>
        </button>
        <router-link
          v-if="card.noteFileName"
          :to="`/notes/${card.noteId}`"
          class="card-source"
          @click.stop
        >
          <FileText :size="11" :stroke-width="1.5" />
          <span>{{ card.noteFileName }}</span>
        </router-link>
      </div>
    </div>

    <!-- ===== 背面：参考答案 + 评分按钮 ===== -->
    <div class="card-face card-face--back" @dblclick="flip">
      <!-- 加载中占位 -->
      <div v-if="isLoading && !card.aiGenerated" class="card-content back-content">
        <p class="card-answer muted">等待 AI 生成答案...</p>
      </div>
      <!-- 正常答案 -->
      <template v-else>
        <div class="card-content back-content">
          <p class="card-answer-label">参考答案</p>
          <p class="card-answer">{{ card.answer }}</p>
          <div v-if="card.highlightSnippet" class="card-highlight">
            {{ card.highlightSnippet }}
          </div>
          <div v-if="card.noteSummary" class="card-summary-box">
            <div class="summary-label">
              <Sparkles :size="11" :stroke-width="1.5" />
              <span>AI 笔记摘要</span>
            </div>
            <p class="summary-text">{{ card.noteSummary }}</p>
          </div>
        </div>
        <div class="card-actions">
          <button class="btn-rating" @click="rate(1)">遗忘</button>
          <div class="action-divider"></div>
          <button class="btn-rating" @click="rate(3)">模糊</button>
          <div class="action-divider"></div>
          <button class="btn-rating primary" @click="rate(5)">掌握</button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, inject, watch } from 'vue'
import { Quote, FileText, RotateCcw, Sparkles } from 'lucide-vue-next'
import { useCardStore } from '@/stores/card'
import { scoreAnswer, type ScoreResult } from '@/services/scorer'
import type { Card, ReviewRating, SwipeDirection } from '@/types'

const props = defineProps<{
  card: Card
  stackIndex: number
}>()

const emit = defineEmits<{
  (e: 'swipe', direction: SwipeDirection, rating: ReviewRating): void
  (e: 'flip'): void
}>()

const cardStore = useCardStore()

/** 当前卡片是否正在被 AI 处理 */
const isLoading = computed(() => cardStore.loadingCardIds.has(props.card.id))

// ===== 注册 flip 方法供键盘快捷键调用（仅顶层卡片，响应式跟随） =====
const registerFlip = inject<(fn: () => void) => void>('registerFlip', undefined)
watch(() => props.stackIndex, (newIdx) => {
  if (newIdx === 0 && registerFlip) {
    registerFlip(flip)
  }
}, { immediate: true })

// ===== 手势 =====
const isFlipped = ref(false)
const isSwiping = ref(false)
const swipeOut = ref<SwipeDirection | null>(null)
const translateX = ref(0)
const translateY = ref(0)
const rotate = ref(0)
const startX = ref(0)
const startY = ref(0)
const currentX = ref(0)
const currentY = ref(0)
const SWIPE_THRESHOLD = 80

// ===== 本地关键词评分（保留以备后续使用） =====
const userAnswer = ref('')
const scoreResult = ref<ScoreResult | null>(null)

function submitAnswer() {
  if (!userAnswer.value.trim()) return
  scoreResult.value = scoreAnswer(userAnswer.value.trim(), props.card.keywords || [])
}

function labelFor(r: number): string {
  const m: Record<number, string> = {
    1: '完全错误', 2: '少部分相关', 3: '基本正确', 4: '大部分正确', 5: '完全正确',
  }
  return m[r] || ''
}

// ===== 3D 变换 =====
const cardStyle = computed(() => {
  if (swipeOut.value) {
    const xDir = swipeOut.value === 'right' ? 1 : -1
    return {
      transform: `translate3d(${xDir * 800}px, ${translateY.value}px, 0) rotate(${xDir * 30}deg)`,
      opacity: 0,
      transition: 'all 400ms cubic-bezier(0.25, 0.8, 0.25, 1)',
      zIndex: 100,
    }
  }
  if (isSwiping.value) {
    return {
      transform: `translate3d(${translateX.value}px, ${translateY.value}px, 0) rotate(${rotate.value}deg)`,
      transition: 'none',
      cursor: 'grabbing',
      zIndex: 100,
    }
  }
  const yOffset = props.stackIndex * 16
  const scale = 1 - props.stackIndex * 0.06
  const tilt = props.stackIndex % 2 === 0 ? props.stackIndex * 2 : props.stackIndex * -2
  const brightness = 1 - props.stackIndex * 0.15
  return {
    transform: props.stackIndex > 0
      ? `translateY(${-yOffset}px) scale(${scale}) rotate(${tilt}deg)`
      : 'translate3d(0, 0, 0)',
    filter: props.stackIndex > 0 ? `brightness(${brightness})` : 'none',
    transition: 'all 350ms cubic-bezier(0.25, 0.8, 0.25, 1)',
    cursor: 'grab',
    zIndex: 10 - props.stackIndex,
  }
})

// ===== 手势 =====
function onPointerDown(e: PointerEvent) {
  if (props.stackIndex > 0) return
  if (e.pointerType === 'mouse') {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  isSwiping.value = true
  startX.value = e.clientX
  startY.value = e.clientY
}
function onPointerMove(e: PointerEvent) {
  if (!isSwiping.value) return
  currentX.value = e.clientX
  currentY.value = e.clientY
  translateX.value = currentX.value - startX.value
  translateY.value = currentY.value - startY.value
  rotate.value = translateX.value * 0.05
}
function onPointerUp(_e: PointerEvent) {
  if (!isSwiping.value) return
  isSwiping.value = false
  if (Math.abs(translateX.value) > SWIPE_THRESHOLD) {
    const direction: SwipeDirection = translateX.value > 0 ? 'right' : 'left'
    // 无论左划右划都算掌握
    swipeOut.value = direction
    setTimeout(() => emit('swipe', direction, 5 as ReviewRating), 400)
  } else {
    translateX.value = 0; translateY.value = 0; rotate.value = 0
  }
}
function onPointerLeave(e: PointerEvent) {
  if (isSwiping.value && e.pointerType !== 'mouse') onPointerUp(e)
}

function flip() {
  if (isSwiping.value) return
  isFlipped.value = !isFlipped.value
  emit('flip')
}
function rate(rating: ReviewRating) {
  const direction: SwipeDirection = rating >= 3 ? 'right' : 'left'
  swipeOut.value = direction
  setTimeout(() => emit('swipe', direction, rating), 400)
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.card-item {
  position: absolute;
  top: 0; left: 0;
  width: 100%;
  height: 100%;
  perspective: 800px;
  transform-style: preserve-3d;
  will-change: transform, opacity;
  /* 修复：禁止浏览器默认的左右滑动手势（前进/后退），仅允许上下滚动 */
  touch-action: pan-y;
}

.card-face {
  position: absolute;
  top: 0; left: 0;
  width: 100%;
  height: 100%;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  border-radius: @radius-sm;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: @color-bg-card;
  border: 1px solid @color-border;
  box-shadow: @shadow-card;
  /* 修复：transition 放在基础类上，保证翻转和翻回都有动画 */
  transition: transform 400ms cubic-bezier(0.4, 0, 0.2, 1);
}

.card-face--front {
  background: @color-bg-card-front;
}
.card-face--back {
  background: @color-bg-card-back;
  transform: rotateY(180deg);
}

.card-item--flipped {
  .card-face--front { transform: rotateY(180deg); }
  .card-face--back  { transform: rotateY(0deg); }
}

.card-content {
  flex: 1;
  padding: @space-xl @space-xl @space-xxl;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;

  &::-webkit-scrollbar { width: 4px; }
  &::-webkit-scrollbar-thumb { background: @color-border-hover; border-radius: 2px; }
}

// ===== 点睛之笔：图标、字体与分割线 =====
.quote-icon {
  color: @color-border-hover;
  margin-bottom: @space-lg;
  flex-shrink: 0;
}

.serif {
  font-family: @font-family-serif;
}

.card-question {
  font-size: 22px;
  line-height: 1.8;
  color: @color-text-primary;
  max-width: 320px;
  font-weight: 600;
}

.divider {
  width: 40px;
  height: 1px;
  background: @color-border-hover;
  margin: @space-xl 0 @space-lg;
  flex-shrink: 0;
}

.card-answer-label {
  font-size: @font-size-xs;
  color: @color-text-muted;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-bottom: @space-xs;
  font-weight: 600;
}

.card-answer {
  font-size: @font-size-base;
  line-height: 1.8;
  color: @color-text-secondary;
  max-width: 320px;
  text-align: justify;

  &.muted {
    color: @color-text-muted;
  }
}

.card-summary-box {
  margin-top: @space-lg;
  padding: @space-sm @space-md;
  background: linear-gradient(135deg, rgba(138, 131, 119, 0.04), rgba(168, 92, 80, 0.02));
  border: 1px solid @color-border;
  border-radius: @radius-sm;
  border-left: 2px solid @color-warning;
  text-align: left;
}

.summary-label {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: @space-xs;
  font-size: 10px;
  font-weight: 600;
  color: @color-text-muted;
  text-transform: uppercase;
  letter-spacing: 0.5px;

  svg {
    color: @color-warning;
  }
}

.summary-text {
  font-size: @font-size-xs;
  color: @color-text-secondary;
  line-height: 1.7;
  margin: 0;
}

.btn-flip-hint {
  display: inline-flex;
  align-items: center;
  gap: @space-xs;
  padding: @space-xs @space-md;
  font-size: @font-size-xs;
  color: @color-text-muted;
  background: transparent;
  border: 1px solid @color-border;
  border-radius: @radius-full;
  letter-spacing: 0.05em;
  transition: all @transition-fast;
  cursor: pointer;

  &:hover {
    color: @color-text-primary;
    border-color: @color-border-hover;
    background: @color-surface;
  }
}

.card-source {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: @space-sm;
  padding: 2px @space-sm;
  font-size: 11px;
  color: @color-text-muted;
  background: @color-surface;
  border-radius: @radius-sm;
  text-decoration: none;
  transition: all @transition-fast;

  &:hover {
    color: @color-text-secondary;
    background: @color-border;
  }
}

.card-highlight {
  margin-top: @space-lg;
  padding: @space-sm @space-md;
  background: rgba(138, 131, 119, 0.08);
  border-left: 2px solid @color-accent;
  color: @color-text-primary;
  font-family: @font-family-serif;
  font-style: italic;
  font-size: @font-size-sm;
  max-width: 320px;
  text-align: left;
  width: 100%;
}

// ===== 极简底部按钮 =====
.card-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: @space-md;
  padding: @space-md;
  border-top: 1px solid @color-border;
  flex-shrink: 0;
}

.btn-rating {
  font-size: @font-size-sm;
  color: @color-text-muted;
  padding: @space-sm @space-md;
  transition: color @transition-fast;
  letter-spacing: 0.1em;

  &:hover { color: @color-text-primary; }
  &.primary { color: @color-text-primary; font-weight: 600; }
}

.action-divider {
  width: 1px;
  height: 12px;
  background: @color-border;
}

// ===== 骨架屏 =====
.card-skeleton {
  gap: @space-md;
}

.skeleton-brain {
  font-size: 48px;
  margin-bottom: @space-sm;
  animation: skeleton-pulse 2s ease-in-out infinite;
}

.skeleton-text {
  font-size: @font-size-sm;
  color: @color-text-muted;
  margin-top: @space-md;
  letter-spacing: 0.05em;
}

.skeleton-bar {
  height: 14px;
  border-radius: 7px;
  background: linear-gradient(
    90deg,
    @color-surface 25%,
    @color-border 50%,
    @color-surface 75%
  );
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.8s ease-in-out infinite;
}

.skeleton-bar--long {
  width: 85%;
}

.skeleton-bar--medium {
  width: 60%;
}

.skeleton-bar--short {
  width: 35%;
}

@keyframes skeleton-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

@keyframes skeleton-pulse {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 1; }
}
</style>
