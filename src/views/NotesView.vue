<template>
  <div class="notes-view">
    <header class="notes-header">
      <h2>笔记</h2>
      <div class="notes-header-right">
        <span class="notes-count" v-if="notes.length">{{ notes.length }} 篇</span>
        <button class="btn-import" @click="handleImport" :disabled="importing">
          {{ importing ? '导入中...' : '+ 导入' }}
        </button>
      </div>
    </header>

    <!-- 错误信息 -->
    <div v-if="errorMsg" class="import-error">
      <span>{{ errorMsg }}</span>
      <button class="btn-dismiss" @click="errorMsg = ''">✕</button>
    </div>

    <!-- 导入状态 -->
    <div v-if="importing" class="import-status">
      <div class="spinner" />
      <span>正在扫描 Markdown 文件...</span>
    </div>

    <!-- 空状态 -->
    <div v-else-if="notes.length === 0" class="notes-empty">
      <div class="empty-icon">📂</div>
      <p class="empty-title">暂无笔记</p>
      <p class="empty-desc">点击上方按钮，选择本地笔记文件夹<br />支持 Obsidian、Notion 导出的 .md 文件</p>
      <p class="empty-debug" v-if="debugInfo">{{ debugInfo }}</p>
    </div>

    <!-- 文件树 + 搜索 -->
    <template v-else>
      <!-- 快速搜索 -->
      <div class="notes-search">
        <Search :size="15" :stroke-width="1.5" class="search-icon" />
        <input
          v-model="searchQuery"
          type="text"
          class="search-input"
          placeholder="搜索笔记文件名或内容..."
        />
        <button
          v-if="searchQuery"
          class="search-clear"
          @click="searchQuery = ''"
        >
          <X :size="14" :stroke-width="1.5" />
        </button>
      </div>

      <!-- 有搜索关键词 → 平铺搜索结果（含内容片段） -->
      <template v-if="searchQuery.trim()">
        <div class="search-hint">
          找到 {{ searchResults.length }} 篇匹配笔记
        </div>
        <div class="search-results" v-if="searchResults.length > 0">
          <router-link
            v-for="result in searchResults"
            :key="result.note.id"
            :to="`/notes/${result.note.id}`"
            class="search-result-item"
          >
            <div class="result-header">
              <FileText :size="14" :stroke-width="1.5" class="result-icon" />
              <span class="result-name">{{ result.note.fileName }}</span>
              <span class="result-path">{{ folderPath(result.note.path) }}</span>
            </div>
            <p v-if="result.snippet" class="result-snippet">{{ result.snippet }}</p>
          </router-link>
        </div>
        <div v-else class="search-empty">
          <p>未找到匹配的笔记</p>
        </div>
      </template>

      <!-- 无搜索 → 文件树 -->
      <template v-else>
        <div class="notes-tree-wrapper">
          <FileTree
            :notes="notes"
            :active-id="activeId"
            @select="activeId = $event"
            @contextmenu="onFolderContextMenu"
          />
        </div>
      </template>
    </template>

    <!-- 右键/长按菜单 -->
    <ContextMenu ref="contextMenuRef" />

    <!-- 学习规划器弹窗 -->
    <div v-if="showPlanner" class="planner-overlay" @click.self="showPlanner = false">
      <div class="planner-card">
        <div class="planner-icon">✨</div>
        <h3 class="serif">导入完成</h3>
        <p class="planner-subtitle">共提取 <strong>{{ newChunksCount }}</strong> 个核心考点</p>

        <div class="planner-divider"></div>

        <div class="plan-form">
          <label>预计完成期限</label>
          <div class="input-row">
            <button class="btn-stepper" @click="targetDays = Math.max(1, targetDays - 1)">−</button>
            <input
              v-model.number="targetDays"
              type="number"
              min="1"
              max="365"
              class="days-input"
            />
            <button class="btn-stepper" @click="targetDays = Math.min(365, targetDays + 1)">+</button>
            <span class="days-unit">天</span>
          </div>
        </div>

        <div class="plan-result">
          <span class="result-label">建议每日新学</span>
          <span class="result-value">{{ recommendedDaily }} <small>个</small></span>
        </div>

        <button class="btn-confirm" @click="confirmPlan">确认规划，开始复习</button>
        <button class="btn-skip" @click="showPlanner = false">跳过，使用默认设置</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { loadAllNotes, loadNotesTree, removeNotes, clearCardsAndReviews } from '@/services/storage'
import { importFolder } from '@/services/local-fs'
import { chunkNote } from '@/services/chunker'
import { useSettingsStore } from '@/stores/settings'
import FileTree from '@/components/notes/FileTree.vue'
import ContextMenu from '@/components/notes/ContextMenu.vue'
import { collectNoteIds } from '@/utils/tree'
import { Search, X, FileText } from 'lucide-vue-next'
import type { NoteSource } from '@/types'
import type { TreeNode } from '@/utils/tree'

const notes = ref<NoteSource[]>([])
const importing = ref(false)
const activeId = ref<string>()
const errorMsg = ref('')
const debugInfo = ref('')
const searchQuery = ref('')
const contextMenuRef = ref<InstanceType<typeof ContextMenu>>()

const settingsStore = useSettingsStore()

// ===== 学习规划器状态 =====
const showPlanner = ref(false)
const newChunksCount = ref(0)
const targetDays = ref(15)

/** 实时计算每日建议新学量（向上取整） */
const recommendedDaily = computed(() => {
  if (targetDays.value <= 0) return newChunksCount.value
  return Math.ceil(newChunksCount.value / targetDays.value)
})

/** 搜索结果：按文件名/路径/正文内容匹配，附带上下文片段 */
interface SearchResult {
  note: NoteSource
  snippet: string
}

const searchResults = computed<SearchResult[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return []

  return notes.value
    .map((n) => {
      const inName = n.fileName.toLowerCase().includes(q)
      const inPath = n.path.toLowerCase().includes(q)
      const contentIdx = n.content.toLowerCase().indexOf(q)

      if (!inName && !inPath && contentIdx === -1) return null

      // 提取包含关键词的内容片段（前后各 30 字）
      let snippet = ''
      if (contentIdx >= 0) {
        const start = Math.max(0, contentIdx - 30)
        const end = Math.min(n.content.length, contentIdx + q.length + 30)
        snippet = (start > 0 ? '...' : '') + n.content.slice(start, end) + (end < n.content.length ? '...' : '')
      } else if (inName || inPath) {
        snippet = n.content.slice(0, 80) + (n.content.length > 80 ? '...' : '')
      }

      return { note: n, snippet }
    })
    .filter((r): r is SearchResult => r !== null)
})

/** 提取文件夹路径（去掉文件名） */
function folderPath(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, '/')
  const lastSlash = normalized.lastIndexOf('/')
  return lastSlash > 0 ? normalized.slice(0, lastSlash + 1) : ''
}

onMounted(async () => {
  await reloadNotes()
})

// 是否已加载完整内容（用于搜索）
const hasFullContent = ref(false)

async function reloadNotes() {
  try {
    // 轻量加载：仅加载文件树所需字段，不加载 content/rawBody
    const tree = await loadNotesTree()
    notes.value = tree as NoteSource[]
    hasFullContent.value = false
    debugInfo.value =
      tree.length > 0 ? '' : `已加载 0 条笔记 (${new Date().toLocaleTimeString()})`
  } catch (e: any) {
    errorMsg.value = `加载失败: ${e.message || e}`
  }
}

/** 搜索时按需加载完整笔记内容 */
async function ensureFullContent() {
  if (hasFullContent.value) return
  try {
    const full = await loadAllNotes()
    notes.value = full
    hasFullContent.value = true
  } catch {
    // 静默失败，降级使用轻量数据（搜索内容匹配可能不完整）
  }
}

// 监听搜索：用户开始输入时加载完整内容
watch(searchQuery, (q) => {
  if (q.trim()) {
    ensureFullContent()
  }
})

async function handleImport() {
  importing.value = true
  errorMsg.value = ''
  debugInfo.value = ''
  try {
    const imported = await importFolder()
    if (imported.length > 0) {
      // 导入新笔记 → 清除旧卡片，防止新旧混在一起
      await clearCardsAndReviews()
      console.log('[SyncDeck] 导入新笔记，已清除所有旧卡片')

      notes.value = imported

      // 本地运行分块器，统计实际知识点数量
      let totalChunks = 0
      for (const note of imported) {
        const rawBody = note.rawBody || ''
        if (rawBody) {
          totalChunks += chunkNote(rawBody).length
        }
      }
      // 兜底：如果分块结果为 0（rawBody 为空），按笔记数估算
      if (totalChunks === 0) {
        totalChunks = imported.length
      }

      newChunksCount.value = totalChunks
      showPlanner.value = true
    } else {
      debugInfo.value = '未找到 .md 文件，请确认所选文件夹包含 Markdown 文件'
    }
  } catch (e: any) {
    errorMsg.value = `导入失败: ${e.message || e}`
    console.error('Import error:', e)
  } finally {
    importing.value = false
  }
}

/** 确认规划：写入设置，关闭弹窗 */
function confirmPlan() {
  settingsStore.updateSettings({
    dailyNewCards: recommendedDaily.value,
    cardsPerGroup: recommendedDaily.value,
  })
  showPlanner.value = false
}

// ===== 右键菜单 / 长按 =====
function onFolderContextMenu(node: TreeNode, event: { x: number; y: number }) {
  if (node.isDirectory) {
    const childCount = collectNoteIds(node).length
    contextMenuRef.value?.open(event, [
      {
        label: `删除文件夹（${childCount} 篇笔记）`,
        icon: '🗑',
        danger: true,
        action: () => confirmDelete(node),
      },
    ])
  } else if (node.note) {
    contextMenuRef.value?.open(event, [
      {
        label: '删除笔记',
        icon: '🗑',
        danger: true,
        action: () => confirmDeleteFile(node),
      },
    ])
  }
}

/** 删除文件夹及其下所有笔记 */
async function confirmDelete(node: TreeNode) {
  const ids = collectNoteIds(node)
  if (ids.length === 0) return

  const confirmed = window.confirm(
    `确认删除文件夹 "${node.name}"？\n\n将同时删除其中的 ${ids.length} 篇笔记，此操作不可撤销。`
  )
  if (!confirmed) return

  await doDelete(ids)
}

/** 删除单篇笔记 */
async function confirmDeleteFile(node: TreeNode) {
  const id = node.note?.id
  if (!id) return

  const confirmed = window.confirm(
    `确认删除笔记 "${node.name}"？\n\n此操作不可撤销。`
  )
  if (!confirmed) return

  await doDelete([id])
}

async function doDelete(ids: string[]) {
  try {
    await removeNotes(ids)
    await reloadNotes()
  } catch (e: any) {
    errorMsg.value = `删除失败: ${e.message || e}`
  }
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.notes-view {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

// ===== 头部 =====
.notes-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: @space-lg @space-lg @space-md;
  flex-shrink: 0;

  h2 {
    font-size: @font-size-xl;
    font-weight: 700;
  }
}

.notes-header-right {
  display: flex;
  align-items: center;
  gap: @space-sm;
}

.notes-count {
  font-size: @font-size-sm;
  color: @color-text-muted;
}

.btn-import {
  padding: @space-xs @space-md;
  background: @color-accent;
  color: @color-bg-card;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 500;
  transition: background @transition-fast;

  &:hover:not(:disabled) {
    background: @color-accent-hover;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

// ===== 错误 / 状态 =====
.import-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0 @space-lg;
  padding: @space-sm @space-md;
  background: rgba(225, 112, 85, 0.15);
  border: 1px solid @color-danger;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  color: @color-danger;
}

.btn-dismiss {
  color: @color-danger;
  font-size: 14px;
  padding: 2px 6px;
}

.import-status {
  display: flex;
  align-items: center;
  gap: @space-sm;
  padding: @space-md @space-lg;
  color: @color-text-secondary;
  font-size: @font-size-sm;

  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid @color-border;
    border-top-color: @color-accent;
    border-radius: 50%;
    animation: spin 0.6s linear infinite;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

// ===== 搜索框 =====
.notes-search {
  display: flex;
  align-items: center;
  margin: 0 @space-lg @space-sm;
  padding: @space-xs @space-md;
  background: @color-surface;
  border: 1px solid transparent;
  border-radius: @radius-sm;
  transition: border-color @transition-fast;
  flex-shrink: 0;

  &:focus-within {
    border-color: @color-accent;
    background: @color-bg-card;
  }
}

.search-icon {
  color: @color-text-muted;
  flex-shrink: 0;
  margin-right: @space-sm;
}

.search-input {
  flex: 1;
  background: none;
  border: none;
  outline: none;
  color: @color-text-primary;
  font-size: @font-size-sm;
  font-family: inherit;

  &::placeholder {
    color: @color-text-muted;
  }
}

.search-clear {
  display: flex;
  align-items: center;
  color: @color-text-muted;
  padding: 2px;
  border-radius: @radius-full;
  flex-shrink: 0;

  &:hover {
    color: @color-text-primary;
    background: rgba(58, 53, 47, 0.06);
  }
}

.search-hint {
  font-size: @font-size-xs;
  color: @color-text-muted;
  padding: 0 @space-lg @space-sm;
  flex-shrink: 0;
}

// ===== 搜索结果列表 =====
.search-results {
  flex: 1;
  overflow-y: auto;
  padding: 0 @space-lg;
  -webkit-overflow-scrolling: touch;
}

.search-result-item {
  display: block;
  padding: @space-md;
  margin-bottom: @space-xs;
  background: @color-bg-card;
  border: 1px solid @color-border;
  border-radius: @radius-sm;
  text-decoration: none;
  transition: all @transition-fast;

  &:hover {
    border-color: @color-accent;
    box-shadow: @shadow-card;
  }
}

.result-header {
  display: flex;
  align-items: center;
  gap: @space-xs;
  margin-bottom: @space-xs;
}

.result-icon {
  color: @color-text-muted;
  flex-shrink: 0;
}

.result-name {
  font-size: @font-size-sm;
  font-weight: 600;
  color: @color-text-primary;
  flex-shrink: 0;
}

.result-path {
  font-size: 11px;
  color: @color-text-muted;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}

.result-snippet {
  font-size: @font-size-xs;
  color: @color-text-secondary;
  line-height: 1.6;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.search-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: @color-text-muted;
  font-size: @font-size-sm;
}

// ===== 空状态 =====
.notes-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  color: @color-text-muted;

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

  .empty-debug {
    margin-top: @space-lg;
    font-size: @font-size-xs;
    color: @color-text-muted;
  }
}

// ===== 文件树容器 =====
.notes-tree-wrapper {
  flex: 1;
  overflow-y: auto;
  padding: 0 @space-xs @space-md;
  -webkit-overflow-scrolling: touch;
}

// ===== 学习规划器弹窗 =====
.planner-overlay {
  position: absolute;
  inset: 0;
  background: rgba(247, 245, 240, 0.85);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  animation: plannerFadeIn 0.3s ease;
}

@keyframes plannerFadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

.planner-card {
  width: 320px;
  background: #FEFDFC;
  border: 1px solid @color-border;
  border-radius: @radius-md;
  box-shadow: 0 12px 48px rgba(58, 53, 47, 0.1);
  padding: @space-xl @space-lg;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;

  .planner-icon {
    font-size: 36px;
    margin-bottom: @space-sm;
  }

  h3 {
    font-size: @font-size-lg;
    color: @color-text-primary;
    margin-bottom: @space-xs;
  }

  .planner-subtitle {
    font-size: @font-size-sm;
    color: @color-text-secondary;

    strong {
      color: @color-text-primary;
      font-size: 18px;
      font-weight: 700;
    }
  }
}

.planner-divider {
  width: 40px;
  height: 1px;
  background: @color-border-hover;
  margin: @space-lg 0;
}

.plan-form {
  width: 100%;
  text-align: left;
  margin-bottom: @space-md;

  label {
    display: block;
    font-size: @font-size-xs;
    color: @color-text-muted;
    margin-bottom: @space-sm;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .input-row {
    display: flex;
    align-items: center;
    gap: 0;
    background: @color-bg;
    border: 1px solid @color-border;
    border-radius: @radius-sm;
    overflow: hidden;
  }

  .btn-stepper {
    width: 40px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    color: @color-text-secondary;
    background: transparent;
    transition: background @transition-fast;

    &:hover {
      background: @color-surface;
    }

    &:active {
      background: @color-border;
    }
  }

  .days-input {
    flex: 1;
    height: 44px;
    font-size: 22px;
    color: @color-text-primary;
    font-weight: 700;
    text-align: center;
    background: transparent;
    border: none;
    border-left: 1px solid @color-border;
    border-right: 1px solid @color-border;
    outline: none;
    font-family: 'Inter', sans-serif;

    // 隐藏数字输入框的 spinner
    &::-webkit-inner-spin-button,
    &::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    -moz-appearance: textfield;
  }

  .days-unit {
    padding: 0 @space-md;
    color: @color-text-muted;
    font-size: @font-size-sm;
    flex-shrink: 0;
  }
}

.plan-result {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: @space-md 0 @space-xl;

  .result-label {
    font-size: @font-size-sm;
    color: @color-text-secondary;
  }

  .result-value {
    font-size: 28px;
    color: @color-accent;
    font-weight: 700;
    font-family: 'Inter', sans-serif;

    small {
      font-size: @font-size-xs;
      font-weight: 400;
      color: @color-text-muted;
    }
  }
}

.btn-confirm {
  width: 100%;
  padding: 12px;
  background: @color-text-primary;
  color: #FEFDFC;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 500;
  letter-spacing: 0.08em;
  transition: transform @transition-fast;

  &:active {
    transform: scale(0.97);
  }
}

.btn-skip {
  margin-top: @space-sm;
  font-size: @font-size-xs;
  color: @color-text-muted;
  padding: @space-sm;
  transition: color @transition-fast;

  &:hover {
    color: @color-text-secondary;
  }
}
</style>
