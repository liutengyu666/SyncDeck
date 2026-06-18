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
      <!-- AI 处理中骨架屏（所有未生成卡片均显示，防止空白） -->
      <div v-if="!card.aiGenerated" class="card-content card-skeleton">
        <div class="skeleton-brain">🧠</div>
        <div class="skeleton-bar skeleton-bar--long"></div>
        <div class="skeleton-bar skeleton-bar--medium"></div>
        <div class="skeleton-bar skeleton-bar--short"></div>
        <p class="skeleton-text">AI 正在为您提取核心考点...</p>
      </div>
      <!-- 正常问题 -->
      <div v-else class="card-content">
        <Quote class="quote-icon" :size="28" :stroke-width="1" />
        <!-- 分块标题路径 -->
        <p v-if="displayHeading" class="chunk-heading">
          <FolderTree :size="12" :stroke-width="1.5" />
          {{ displayHeading }}
        </p>
        <h2 class="card-question serif">{{ card.question }}</h2>
        <div class="divider"></div>
        <p class="card-hint">点击翻转 · 滑动切卡</p>
      </div>
      <!-- 来源面包屑（固定底部，永远可见） -->
      <div
        v-if="card.noteId"
        class="card-source-footer"
        @pointerdown.stop
        @click.stop
      >
        <router-link
          :to="`/notes/${encodeURIComponent(card.noteId)}`"
          class="card-source"
        >
          <FileText :size="11" :stroke-width="1.5" />
          <span class="breadcrumb-path">
            <template v-for="(seg, i) in pathSegments" :key="i">
              <span v-if="i > 0" class="breadcrumb-sep">/</span>
              <span
                :class="
                  i === pathSegments.length - 1
                    ? 'breadcrumb-last'
                    : 'breadcrumb-seg'
                "
              >
                {{ seg }}
              </span>
            </template>
          </span>
        </router-link>
      </div>
    </div>

    <!-- ===== 背面：参考答案 + 评分按钮 ===== -->
    <div class="card-face card-face--back" @dblclick="flip">
      <!-- 加载中占位 -->
      <div v-if="!card.aiGenerated" class="card-content back-content">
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
          <button class="btn-rating" @pointerdown.stop @click="rate(1)">
            遗忘
          </button>
          <div class="action-divider"></div>
          <button class="btn-rating" @pointerdown.stop @click="rate(3)">
            模糊
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, inject, watch } from "vue";
import { Quote, FileText, Sparkles, FolderTree } from "lucide-vue-next";
// import { scoreAnswer, type ScoreResult } from '@/services/scorer'
import { stripHeadingMarkdown } from '@/services/chunker'
import type { Card, ReviewRating, SwipeDirection } from "@/types";

const props = defineProps<{
  card: Card;
  stackIndex: number;
}>();

const emit = defineEmits<{
  (e: "swipe", direction: SwipeDirection, rating: ReviewRating): void;
  (e: "flip"): void;
}>();

/** 清理 chunkHeading 中的 Markdown 格式标记，仅展示纯文本 */
const displayHeading = computed(() => {
  const raw = props.card.chunkHeading
  return raw ? stripHeadingMarkdown(raw) : ''
})

/** 面包屑路径分段 */
const pathSegments = computed(() => {
  // notePath > noteFileName > 从 noteId 中提取（格式 local:path/to/file.md）
  let raw = props.card.notePath || props.card.noteFileName || "";
  if (!raw && props.card.noteId) {
    const match = props.card.noteId.match(
      /^(?:local|github):(?:[^:]+[:/])?(.+)/,
    );
    raw = match ? match[1] : props.card.noteId;
  }
  // 处理绝对路径：只取最后 3 段，避免显示 C:/Users/... 等系统路径
  if (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith("/")) {
    const segments = raw.split("/").filter(Boolean);
    raw = segments.slice(-3).join("/");
  }
  return raw.split("/").filter(Boolean);
});

// ===== 注册 flip 方法供键盘快捷键调用（仅顶层卡片，响应式跟随） =====
const registerFlip = inject<(fn: () => void) => void>("registerFlip", () => {});
watch(
  () => props.stackIndex,
  (newIdx) => {
    if (newIdx === 0 && registerFlip) {
      registerFlip(flip);
    }
  },
  { immediate: true },
);

// ===== 手势 =====
const isFlipped = ref(false);
const isSwiping = ref(false);
const swipeOut = ref<SwipeDirection | null>(null);
const translateX = ref(0);
const translateY = ref(0);
const rotate = ref(0);
const startX = ref(0);
const startY = ref(0);
const currentX = ref(0);
const currentY = ref(0);
const SWIPE_THRESHOLD = 80;

// ===== 本地关键词评分（保留以备后续使用） =====
// const userAnswer = ref('')
// const scoreResult = ref<ScoreResult | null>(null)

// function submitAnswer() {
//   if (!userAnswer.value.trim()) return
//   scoreResult.value = scoreAnswer(userAnswer.value.trim(), props.card.keywords || [])
// }

// function labelFor(r: number): string {
//   const m: Record<number, string> = {
//     1: '完全错误', 2: '少部分相关', 3: '基本正确', 4: '大部分正确', 5: '完全正确',
//   }
//   return m[r] || ''
// }

// ===== 3D 变换 =====
const cardStyle = computed(() => {
  if (swipeOut.value) {
    // 飞走动画保持不变
    const xDir = swipeOut.value === "right" ? 1 : -1;
    return {
      transform: `translate3d(${xDir * 800}px, ${translateY.value}px, 0) rotate(${xDir * 30}deg)`,
      opacity: 0,
      transition: "all 400ms cubic-bezier(0.25, 0.8, 0.25, 1)",
      zIndex: 100,
      pointerEvents: "none" as const,
    };
  }

  if (isSwiping.value) {
    return {
      transform: `translate3d(${translateX.value}px, ${translateY.value}px, 0) rotate(${rotate.value}deg)`,
      transition: "none",
      cursor: "grabbing",
      zIndex: 100,
    };
  }

  // 🌟 核心美学优化：沉淀感、微缩放、极弱的自然旋转
  // 预设几个极其微弱的自然旋转角度，取代机械的数学乘法，看起来更像随手放的纸堆
  const rotations = [0, 1.2, -0.8, 0.5, -1];
  const tilt = rotations[props.stackIndex % rotations.length];

  // 改为正数 (props.stackIndex * 14)，让卡片向下堆叠
  const yOffset = props.stackIndex * 14;
  // 缩放比例微调
  const scale = 1 - props.stackIndex * 0.045;
  // 抛弃 brightness 变黑，改用透明度渐淡，保持纸张原本的洁白
  const alpha = 1 - props.stackIndex * 0.15;

  return {
    transform:
      props.stackIndex > 0
        ? `translateY(${yOffset}px) scale(${scale}) rotate(${tilt}deg)`
        : "translate3d(0, 0, 0)",
    opacity: props.stackIndex > 0 ? alpha : 1, // 越靠后的卡片越透明
    transition: "all 350ms cubic-bezier(0.25, 0.8, 0.25, 1)",
    cursor: "grab",
    zIndex: 10 - props.stackIndex,
  };
});

// ===== 手势 =====
function onPointerDown(e: PointerEvent) {
  if (props.stackIndex > 0 || swipeOut.value) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  isSwiping.value = true;
  startX.value = e.clientX;
  startY.value = e.clientY;
}
function onPointerMove(e: PointerEvent) {
  if (!isSwiping.value) return;
  currentX.value = e.clientX;
  currentY.value = e.clientY;
  translateX.value = currentX.value - startX.value;
  translateY.value = currentY.value - startY.value;
  rotate.value = translateX.value * 0.05;
}
function onPointerUp(_e: PointerEvent) {
  if (!isSwiping.value) return;
  isSwiping.value = false;

  const movedX = Math.abs(translateX.value);
  const movedY = Math.abs(translateY.value);

  if (movedX > SWIPE_THRESHOLD) {
    // 滑动 → 切卡（左右滑动均视为掌握，精确评分用底部按钮）
    const direction: SwipeDirection = translateX.value > 0 ? "right" : "left";
    const rating: ReviewRating = 5;
    swipeOut.value = direction;
    setTimeout(() => emit("swipe", direction, rating), 400);
  } else if (movedX < 5 && movedY < 5) {
    // 无位移点击 → 翻转
    translateX.value = 0;
    translateY.value = 0;
    rotate.value = 0;
    flip();
  } else {
    // 小幅拖动 → 回弹
    translateX.value = 0;
    translateY.value = 0;
    rotate.value = 0;
  }
}
function onPointerLeave(e: PointerEvent) {
  if (isSwiping.value && e.pointerType !== "mouse") onPointerUp(e);
}

function flip() {
  if (isSwiping.value) return;
  isFlipped.value = !isFlipped.value;
  emit("flip");
}
function rate(rating: ReviewRating) {
  const direction: SwipeDirection = rating >= 3 ? "right" : "left";
  swipeOut.value = direction;
  setTimeout(() => emit("swipe", direction, rating), 400);
}
</script>

<style lang="less" scoped>
@import "@/styles/variables.less";

.card-item {
  position: absolute;
  top: 0;
  left: 0;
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
  top: 0;
  left: 0;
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
  // 始终保留 transition：前后都有显式 transform 值，不会触发初始动画
  transition: transform 400ms cubic-bezier(0.4, 0, 0.2, 1);
}

.card-face--front {
  background: @color-bg-card-front;
  transform: rotateY(0deg); // 显式初始值
}
.card-face--back {
  background: @color-bg-card-back;
  transform: rotateY(180deg);
}

.card-item--flipped {
  .card-face--front {
    transform: rotateY(180deg);
  }
  .card-face--back {
    transform: rotateY(0deg);
  }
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
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  overflow-wrap: break-word;
  word-break: break-word;

  &::-webkit-scrollbar {
    width: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: @color-border-hover;
    border-radius: 2px;
  }
}

// 背面内容较长需滚动时，justify-content: center 会导致顶部被裁切。
// flex-start + 首个子元素 margin-top: auto（内容短时居中，长时可滚动）
.back-content {
  justify-content: flex-start;

  > :first-child {
    margin-top: auto;
  }

  > :last-child {
    margin-bottom: auto;
  }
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

.chunk-heading {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: @color-text-muted;
  margin-bottom: @space-sm;
  letter-spacing: 0.03em;
  max-width: 320px;

  svg {
    flex-shrink: 0;
    color: @color-border-hover;
  }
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
  background: linear-gradient(
    135deg,
    rgba(138, 131, 119, 0.04),
    rgba(168, 92, 80, 0.02)
  );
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

.card-hint {
  font-size: @font-size-xs;
  color: @color-text-muted;
  letter-spacing: 0.05em;
}

// ===== 来源面包屑（正面固定底部） =====
.card-source-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: @space-sm @space-md;
  border-top: 1px solid @color-border;
  flex-shrink: 0;
}

.card-source {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px @space-sm;
  font-size: 11px;
  color: @color-text-muted;
  background: @color-surface;
  border-radius: @radius-sm;
  text-decoration: none;
  transition: all @transition-fast;
  max-width: 100%;
  overflow: hidden;

  &:hover {
    color: @color-text-secondary;
    background: @color-border;
  }
}

.breadcrumb-path {
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.breadcrumb-sep {
  margin: 0 1px;
  color: @color-border-hover;
  font-size: 10px;
}

.breadcrumb-seg {
  color: @color-text-muted;
}

.breadcrumb-last {
  color: @color-text-secondary;
  font-weight: 500;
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

  &:hover {
    color: @color-text-primary;
  }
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
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

@keyframes skeleton-pulse {
  0%,
  100% {
    opacity: 0.4;
  }
  50% {
    opacity: 1;
  }
}
</style>
