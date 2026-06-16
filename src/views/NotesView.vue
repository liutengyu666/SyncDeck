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
        <span class="search-icon">🔍</span>
        <input
          v-model="searchQuery"
          type="text"
          class="search-input"
          placeholder="搜索笔记文件名..."
        />
        <button
          v-if="searchQuery"
          class="search-clear"
          @click="searchQuery = ''"
        >
          ✕
        </button>
      </div>

      <!-- 搜索结果提示 -->
      <div v-if="searchQuery && filteredNotes.length !== notes.length" class="search-hint">
        找到 {{ filteredNotes.length }} / {{ notes.length }} 篇匹配笔记
      </div>

      <!-- 文件树 -->
      <div class="notes-tree-wrapper">
        <FileTree
          :notes="filteredNotes"
          :active-id="activeId"
          @select="activeId = $event"
          @contextmenu="onFolderContextMenu"
        />
      </div>
    </template>

    <!-- 右键/长按菜单 -->
    <ContextMenu ref="contextMenuRef" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { loadAllNotes, removeNotes } from '@/services/storage'
import { importFolder } from '@/services/local-fs'
import FileTree from '@/components/notes/FileTree.vue'
import ContextMenu from '@/components/notes/ContextMenu.vue'
import { collectNoteIds } from '@/utils/tree'
import type { NoteSource } from '@/types'
import type { TreeNode } from '@/utils/tree'

const notes = ref<NoteSource[]>([])
const importing = ref(false)
const activeId = ref<string>()
const errorMsg = ref('')
const debugInfo = ref('')
const searchQuery = ref('')
const contextMenuRef = ref<InstanceType<typeof ContextMenu>>()

/** 实时过滤：文件名或路径匹配关键词 */
const filteredNotes = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return notes.value
  return notes.value.filter(
    (n) =>
      n.fileName.toLowerCase().includes(q) ||
      n.path.toLowerCase().includes(q)
  )
})

onMounted(async () => {
  await reloadNotes()
})

async function reloadNotes() {
  try {
    const loaded = await loadAllNotes()
    notes.value = loaded
    debugInfo.value =
      loaded.length > 0 ? '' : `已加载 0 条笔记 (${new Date().toLocaleTimeString()})`
  } catch (e: any) {
    errorMsg.value = `加载失败: ${e.message || e}`
  }
}

async function handleImport() {
  importing.value = true
  errorMsg.value = ''
  debugInfo.value = ''
  try {
    const imported = await importFolder()
    if (imported.length > 0) {
      notes.value = imported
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
  margin: 0 @space-md @space-sm;
  padding: @space-xs @space-sm;
  background: @color-surface;
  border: 1px solid transparent;
  border-radius: @radius-sm;
  transition: border-color @transition-fast;
  flex-shrink: 0;

  &:focus-within {
    border-color: @color-accent;
  }
}

.search-icon {
  font-size: 14px;
  flex-shrink: 0;
  margin-right: @space-xs;
  opacity: 0.6;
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
  font-size: 12px;
  color: @color-text-muted;
  padding: 2px 6px;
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
  padding: 0 @space-md @space-xs;
  flex-shrink: 0;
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
</style>
