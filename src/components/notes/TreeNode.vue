<template>
  <div class="tree-node">
    <!-- ===== 文件夹行 ===== -->
    <div
      v-if="node.isDirectory"
      class="tree-row tree-row--folder"
      :class="{ 'tree-row--expanded': expanded, 'tree-row--context': isContextActive }"
      :style="{ paddingLeft: depth * 16 + 8 + 'px' }"
      @click="toggleExpand"
      @contextmenu.prevent="onContextMenu"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointerleave="onPointerCancel"
      @pointercancel="onPointerCancel"
    >
      <span class="folder-arrow" :class="{ expanded }">▸</span>
      <span class="folder-name">{{ node.name }}</span>
    </div>

    <!-- ===== 子节点（折叠动画 + 缩进辅助线） ===== -->
    <Transition name="collapse">
      <div v-if="node.isDirectory && expanded" class="tree-children-grid">
        <div
          class="tree-children-inner"
          :class="{ 'tree-children--guide': node.children.length > 0 }"
        >
          <TreeNode
            v-for="child in node.children"
            :key="child.path"
            :node="child"
            :depth="depth + 1"
            :active-id="activeId"
            @select="$emit('select', $event)"
            @contextmenu="(n, e) => $emit('contextmenu', n, e)"
          />
        </div>
      </div>
    </Transition>

    <!-- ===== 文件行 ===== -->
    <div
      v-if="!node.isDirectory && node.note"
      class="tree-row tree-row--file"
      :class="{ active: activeId === node.note.id, 'tree-row--context': isContextActive }"
      :style="{ paddingLeft: depth * 16 + 24 + 'px' }"
      @click="goToNote"
      @contextmenu.prevent="onContextMenu"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointerleave="onPointerCancel"
      @pointercancel="onPointerCancel"
    >
      <span class="file-icon">—</span>
      <span class="file-name">{{ node.name.replace('.md', '') }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import type { TreeNode as TreeNodeType } from '@/utils/tree'

const props = defineProps<{
  node: TreeNodeType
  depth: number
  activeId?: string
}>()

const emit = defineEmits<{
  (e: 'select', id: string): void
  (e: 'contextmenu', node: TreeNodeType, event: { x: number; y: number }): void
}>()

const router = useRouter()

// ===== 文件夹展开状态缓存 =====
const CACHE_KEY = 'syncedeck-tree-state'

function loadTreeCache(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function saveTreeState(path: string, expanded: boolean) {
  const cache = loadTreeCache()
  if (expanded) {
    cache[path] = true
  } else {
    delete cache[path] // 默认折叠的不需要存
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch { /* quota exceeded, silently skip */ }
}

function getInitialExpanded(): boolean {
  // 优先读缓存
  const cache = loadTreeCache()
  if (props.node.path in cache) return cache[props.node.path]
  // 默认：前两层展开，更深层折叠
  return props.depth < 2
}

const expanded = ref(getInitialExpanded())
const isContextActive = ref(false)

function toggleExpand() {
  expanded.value = !expanded.value
  saveTreeState(props.node.path, expanded.value)
}

// ===== 导航 =====
function goToNote() {
  if (!props.node.note) return
  emit('select', props.node.note.id)
  router.push(`/notes/${encodeURIComponent(props.node.note.id)}`)
}

// ===== 右键菜单（文件夹 + 文件通用） =====
function onContextMenu(e: MouseEvent) {
  isContextActive.value = true
  emit('contextmenu', props.node, { x: e.clientX, y: e.clientY })
  setTimeout(() => { isContextActive.value = false }, 300)
}

// ===== 长按检测（移动端 / 触屏） =====
let longPressTimer: ReturnType<typeof setTimeout> | null = null

function onPointerDown() {
  isContextActive.value = false
  longPressTimer = setTimeout(() => {
    isContextActive.value = true
    // 长按无法获取精确坐标，菜单出现在屏幕中央偏上
    emit('contextmenu', props.node, {
      x: window.innerWidth / 2,
      y: window.innerHeight / 3,
    })
    setTimeout(() => { isContextActive.value = false }, 300)
  }, 500)
}

function onPointerUp() {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

function onPointerCancel() {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
  isContextActive.value = false
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

// ===== 行基础样式 =====
.tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px;
  cursor: pointer;
  border-radius: @radius-sm;
  user-select: none;
  transition: background @transition-fast;
  margin: 1px 4px 1px 0;

  &:hover {
    background: @color-surface;
  }

  &--folder {
    color: @color-text-secondary;
    -webkit-user-select: none;
    -webkit-touch-callout: none; // 禁止 iOS 长按弹出系统菜单
  }

  &--expanded {
    .folder-name { color: @color-text-primary; }
  }

  &--context {
    background: @color-surface;
    outline: 1px solid @color-border-hover;
  }

  &--file {
    text-decoration: none;
    color: @color-text-primary;

    &.active {
      background: rgba(108, 92, 231, 0.12);

      .file-name {
        color: @color-accent;
        font-weight: 600;
      }

      .file-icon {
        filter: grayscale(0);
      }
    }
  }
}

// ===== 文件夹组件 =====
.folder-arrow {
  font-size: 10px;
  color: @color-text-muted;
  width: 14px;
  flex-shrink: 0;
  text-align: center;
  transition: transform 150ms ease;
  display: inline-block;

  &.expanded {
    transform: rotate(90deg);
  }
}

.folder-name {
  font-size: @font-size-sm;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// ===== 文件组件 =====
.file-icon {
  font-size: 11px;
  flex-shrink: 0;
  color: @color-text-muted;
  width: 14px;
  text-align: center;
}

.file-name {
  font-size: @font-size-sm;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color @transition-fast;
}

// ===== 缩进辅助线 (Indent Guides) =====
.tree-children-inner {
  min-height: 0;
  overflow: hidden;
}

.tree-children--guide {
  border-left: 1px solid @color-border;
  margin-left: 20px;
}

// ===== 折叠动画 (CSS Grid 技巧) =====
.tree-children-grid {
  display: grid;
  grid-template-rows: 1fr;
}

// Vue Transition: collapse
.collapse-enter-active,
.collapse-leave-active {
  transition: grid-template-rows 0.2s ease;
}

.collapse-enter-from,
.collapse-leave-to {
  grid-template-rows: 0fr;
}
</style>
