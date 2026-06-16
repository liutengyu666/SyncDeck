<template>
  <div class="note-detail">
    <!-- 顶部栏：面包屑导航 -->
    <header class="detail-header">
      <router-link to="/notes" class="btn-back" title="返回">
        ‹
      </router-link>

      <div class="breadcrumbs" v-if="pathSegments.length">
        <template v-for="(segment, index) in pathSegments" :key="index">
          <ChevronRight v-if="index > 0" :size="14" class="separator-icon" />

          <div v-if="index < pathSegments.length - 1" class="breadcrumb-item">
            <Folder :size="14" :stroke-width="1.5" class="item-icon" />
            <span class="item-text">{{ segment }}</span>
          </div>

          <div v-else class="breadcrumb-item current">
            <FileText :size="14" :stroke-width="1.5" class="item-icon" />
            <span class="item-text">{{ segment.replace('.md', '') }}</span>
          </div>
        </template>
      </div>
      <div v-else class="breadcrumbs">
        <span class="detail-name">{{ note?.fileName || '加载中...' }}</span>
      </div>
    </header>

    <!-- 内容区 -->
    <main v-if="note" class="detail-content">
      <!-- frontmatter 标签 -->
      <div v-if="hasFrontmatter" class="detail-meta">
        <span v-for="(val, key) in note.frontmatter" :key="key" class="meta-tag">
          {{ key }}: {{ val }}
        </span>
      </div>

      <!-- AI 摘要 -->
      <div v-if="note.aiSummary" class="ai-summary-box">
        <div class="ai-summary-header">
          <Sparkles :size="14" :stroke-width="1.5" />
          <span>AI 摘要</span>
        </div>
        <p class="ai-summary-text">{{ note.aiSummary }}</p>
      </div>
      <div v-else-if="summarizing" class="ai-summary-box ai-summary-loading">
        <div class="spinner-sm" />
        <span>AI 正在生成摘要...</span>
      </div>
      <button
        v-else-if="aiConfigured"
        class="btn-summarize"
        @click="triggerSummary"
        :disabled="summarizing"
      >
        <Sparkles :size="14" :stroke-width="1.5" />
        <span>AI 生成摘要</span>
      </button>

      <!-- Markdown 渲染正文 -->
      <article class="markdown-body" v-html="renderedHtml" @click="onWikilinkClick" />
    </main>

    <!-- 未找到 -->
    <div v-else class="detail-empty">
      <p>笔记不存在</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { loadAllNotes, loadNote as loadNoteById } from '@/services/storage'
import { renderMarkdown } from '@/services/markdown'
import { generateSummary } from '@/services/ai'
import { useSettingsStore } from '@/stores/settings'
import { findCommonDirPrefix, parentDir } from '@/utils/tree'
import { ChevronRight, Folder, FileText, Sparkles } from 'lucide-vue-next'
import type { NoteSource } from '@/types'

const route = useRoute()
const router = useRouter()
const note = ref<NoteSource | null>(null)
const allNotes = ref<NoteSource[]>([])
const settingsStore = useSettingsStore()
const summarizing = ref(false)

const aiConfigured = computed(() => !!settingsStore.settings.aiApiKey)

async function loadNote() {
  const id = decodeURIComponent(route.params.id as string)
  // 优化：按 ID 精确加载单篇笔记，避免将全部笔记读入内存
  const single = await loadNoteById(id)
  if (single) {
    note.value = single
  } else {
    // fallback: 兼容旧卡片 ID 格式
    allNotes.value = await loadAllNotes()
    note.value = allNotes.value.find((n) => n.id === id) || null
  }
}

onMounted(loadNote)
watch(() => route.params.id, loadNote)

async function triggerSummary() {
  if (!note.value || summarizing.value) return
  summarizing.value = true
  try {
    const result = await generateSummary(
      {
        apiKey: settingsStore.settings.aiApiKey,
        baseUrl: settingsStore.settings.aiBaseUrl,
        model: settingsStore.settings.aiModel,
      },
      note.value.content
    )
    if (result && note.value) {
      note.value.aiSummary = result
      // 持久化到 IndexedDB
      const { saveNotes } = await import('@/services/storage')
      await saveNotes([note.value])
    }
  } catch (e) {
    console.warn('[NoteDetail] AI 摘要生成失败', e)
  } finally {
    summarizing.value = false
  }
}

const hasFrontmatter = computed(() => {
  return note.value && Object.keys(note.value.frontmatter).length > 0
})

const renderedHtml = computed(() => {
  if (!note.value) return ''
  const source = note.value.rawBody || note.value.content
  return renderMarkdown(source)
})

/** 所有笔记的公共目录前缀（vault root） */
const vaultRootPrefix = computed(() => {
  if (allNotes.value.length === 0) return ''
  const paths = allNotes.value.map((n) => {
    const m = n.path.match(/^[a-zA-Z][a-zA-Z0-9_-]+:(.+)$/)
    return m ? m[1] : n.path
  })
  const full = findCommonDirPrefix(paths)
  return full ? parentDir(full) : ''
})

/** 面包屑路径段：相对 vault root */
const pathSegments = computed(() => {
  if (!note.value) return []
  let p = note.value.path.replace(/^[a-zA-Z][a-zA-Z0-9_-]+:(.+)$/, '$1')
  if (vaultRootPrefix.value && p.startsWith(vaultRootPrefix.value)) {
    p = p.slice(vaultRootPrefix.value.length)
  }
  return p.split('/').filter(Boolean)
})

// ===== Wikilink 点击跳转 =====
function onWikilinkClick(e: MouseEvent) {
  const target = e.target as HTMLElement
  if (!target.classList.contains('wikilink')) return

  const linkTarget = target.getAttribute('data-target')
  if (!linkTarget) return

  // 匹配逻辑：按文件名（无扩展名）或 frontmatter title 查找
  const match = allNotes.value.find((n) => {
    const nameNoExt = n.fileName.replace(/\.md$/i, '')
    return (
      nameNoExt === linkTarget ||
      nameNoExt.toLowerCase() === linkTarget.toLowerCase() ||
      n.frontmatter?.title === linkTarget
    )
  })

  if (match) {
    router.push(`/notes/${encodeURIComponent(match.id)}`)
  }
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.note-detail {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

// ===== 顶部面包屑导航 =====
.detail-header {
  display: flex;
  align-items: center;
  gap: @space-md;
  padding: @space-md @space-lg;
  border-bottom: 1px solid @color-border;
  flex-shrink: 0;
  background: @color-bg;
}

.btn-back {
  display: flex;
  align-items: center;
  justify-content: center;
  color: @color-text-muted;
  text-decoration: none;
  flex-shrink: 0;
  font-size: 20px;
  font-weight: 300;
  padding: 8px 12px;
  margin-left: -8px;
  margin-right: 4px;
  border-radius: @radius-sm;
  transition: all @transition-fast;

  &:hover {
    color: @color-text-primary;
    background: @color-surface;
  }
}

.breadcrumbs {
  flex: 1;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  overflow: hidden;
}

.separator-icon {
  color: @color-border-hover;
  margin: 0 4px;
  flex-shrink: 0;
}

.breadcrumb-item {
  display: flex;
  align-items: center;
  gap: 4px;
  color: @color-text-muted;
  font-size: 13px;
  white-space: nowrap;
  flex-shrink: 0;

  .item-icon {
    color: @color-text-muted;
    opacity: 0.7;
  }

  &.current {
    color: @color-text-primary;
    font-weight: 500;
    flex-shrink: 1;
    overflow: hidden;

    .item-icon {
      color: @color-text-primary;
      opacity: 1;
    }

    .item-text {
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }
}

.detail-name {
  font-size: 13px;
  font-weight: 500;
  color: @color-text-primary;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

// ===== Content area =====
.detail-content {
  flex: 1;
  overflow-y: auto;
  padding: @space-lg;
  -webkit-overflow-scrolling: touch;
}

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: @space-xs;
  margin-bottom: @space-lg;
  padding-bottom: @space-md;
  border-bottom: 1px solid @color-border;
}

.meta-tag {
  font-size: @font-size-xs;
  padding: 2px 8px;
  background: @color-surface;
  border-radius: @radius-full;
  color: @color-text-secondary;
}

// ===== AI 摘要 =====
.ai-summary-box {
  margin-bottom: @space-lg;
  padding: @space-md @space-lg;
  background: linear-gradient(135deg, rgba(138, 131, 119, 0.04), rgba(168, 92, 80, 0.03));
  border: 1px solid @color-border;
  border-radius: @radius-md;
  border-left: 3px solid @color-accent;
}

.ai-summary-header {
  display: flex;
  align-items: center;
  gap: @space-xs;
  margin-bottom: @space-sm;
  font-size: @font-size-xs;
  font-weight: 600;
  color: @color-text-secondary;
  text-transform: uppercase;
  letter-spacing: 0.5px;

  svg {
    color: @color-warning;
  }
}

.ai-summary-text {
  font-size: @font-size-sm;
  color: @color-text-primary;
  line-height: 1.8;
  margin: 0;
}

.ai-summary-loading {
  display: flex;
  align-items: center;
  gap: @space-sm;
  color: @color-text-muted;
  font-size: @font-size-sm;
}

.spinner-sm {
  width: 14px;
  height: 14px;
  border: 2px solid @color-border;
  border-top-color: @color-accent;
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
}

.btn-summarize {
  display: inline-flex;
  align-items: center;
  gap: @space-xs;
  margin-bottom: @space-lg;
  padding: @space-sm @space-md;
  background: transparent;
  border: 1px dashed @color-border-hover;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  color: @color-text-muted;
  transition: all @transition-fast;

  &:hover:not(:disabled) {
    border-color: @color-warning;
    color: darken(@color-warning, 10%);
    background: rgba(181, 154, 90, 0.06);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

// ===== Markdown Typography =====
.markdown-body {
  font-size: @font-size-base;
  line-height: 1.8;
  color: @color-text-primary;
  word-break: break-word;

  // ---- Headings ----
  :deep(h1), :deep(h2), :deep(h3), :deep(h4), :deep(h5), :deep(h6) {
    margin: 1.2em 0 0.5em;
    font-weight: 700;
    line-height: 1.3;
    color: @color-text-primary;
  }
  :deep(h1) {
    font-size: 32px;
    border-bottom: 1px solid @color-border;
    padding-bottom: 6px;
    margin-top: 0;
  }
  :deep(h2) { font-size: 26px; }
  :deep(h3) { font-size: 21px; }
  :deep(h4) { font-size: 18px; color: @color-text-primary; }
  :deep(h5) { font-size: 15px; color: @color-text-primary; font-weight: 600; }
  :deep(h6) { font-size: 13px; color: @color-text-secondary; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }

  :deep(p) { margin: @space-sm 0; }

  :deep(code) {
    padding: 2px 6px;
    background: @color-surface;
    border-radius: 4px;
    font-size: 0.9em;
    font-family: 'Cascadia Code', 'Fira Code', 'JetBrains Mono', Consolas, monospace;
  }

  :deep(pre) {
    padding: @space-md;
    background: @color-surface;
    border-radius: @radius-sm;
    overflow-x: auto;
    margin: @space-md 0;

    code { padding: 0; background: none; font-size: 0.88em; }
  }

  :deep(blockquote) {
    margin: @space-md 0;
    padding: 10px 16px;
    border-left: 4px solid @color-border-hover;
    background: rgba(58, 53, 47, 0.02);
    border-radius: 0 @radius-sm @radius-sm 0;
    color: @color-text-secondary;
    font-style: italic;

    > p { margin: 0; }
  }

  :deep(ul), :deep(ol) {
    padding-left: @space-xl;
    margin: @space-sm 0;
  }
  :deep(li) { margin: 2px 0; }
  :deep(li > ul), :deep(li > ol) { margin: 0; }

  :deep(.task-list-item) {
    list-style: none;
    margin-left: -@space-xl;

    input[type='checkbox'] {
      margin-right: @space-xs;
      accent-color: @color-accent;
    }
  }

  :deep(table) {
    width: 100%;
    border-collapse: collapse;
    margin: @space-md 0;
    font-size: @font-size-sm;
  }
  :deep(th) {
    background: @color-surface;
    padding: @space-xs @space-sm;
    text-align: left;
    font-weight: 600;
    border: 1px solid @color-border;
  }
  :deep(td) {
    padding: @space-xs @space-sm;
    border: 1px solid @color-border;
  }
  :deep(tr:nth-child(even)) td { background: rgba(58, 53, 47, 0.03); }

  :deep(a) {
    color: @color-accent;
    text-decoration: none;
    border-bottom: 1px solid transparent;
    transition: border-color @transition-fast;

    &:hover { border-bottom-color: @color-accent; }
  }

  :deep(hr) {
    border: none;
    border-top: 1px solid @color-border;
    margin: @space-lg 0;
  }

  :deep(img) {
    max-width: 100%;
    border-radius: @radius-sm;
  }

  :deep(mark) {
    background: rgba(253, 203, 110, 0.25);
    color: @color-warning;
    padding: 1px 4px;
    border-radius: 3px;
  }

  :deep(.katex) { font-size: 1.05em; }
  :deep(.katex-display) {
    margin: @space-md 0;
    overflow-x: auto;
    overflow-y: hidden;
  }

  // ===== Wikilinks =====
  :deep(.wikilink) {
    color: @color-accent;
    background: rgba(138, 131, 119, 0.12);
    padding: 1px 4px;
    border-radius: 3px;
    cursor: pointer;
    transition: all @transition-fast;

    &:hover {
      background: rgba(138, 131, 119, 0.22);
      text-decoration: underline;
    }
  }

  // ===== Obsidian Callouts =====
  :deep(.callout) {
    margin: @space-md 0;
    border-radius: @radius-sm;
    background: rgba(58, 53, 47, 0.02);
    border: 1px solid @color-border;
    border-left: 4px solid @color-accent;
    overflow: hidden;

    .callout-title {
      padding: 10px 14px;
      font-weight: 600;
      font-size: @font-size-sm;
      background: rgba(58, 53, 47, 0.04);
      display: flex;
      align-items: center;
      gap: 8px;

      &::before {
        content: '\01F4CC';
        font-size: 16px;
      }
    }

    .callout-content {
      padding: 12px 14px;
      font-size: @font-size-sm;
      color: @color-text-primary;

      > *:first-child { margin-top: 0; }
      > *:last-child  { margin-bottom: 0; }
    }

    &.callout-note {
      border-left-color: @color-accent;
      background: rgba(108, 92, 231, 0.1);
      .callout-title { color: @color-accent; &::before { content: '\00270F'; } }
    }
    &.callout-info {
      border-left-color: #3498db;
      background: rgba(52, 152, 219, 0.1);
      .callout-title { color: #3498db; &::before { content: '\02139'; } }
    }
    &.callout-warning {
      border-left-color: #f39c12;
      background: rgba(243, 156, 18, 0.1);
      .callout-title { color: #f39c12; &::before { content: '\026A0'; } }
    }
    &.callout-danger {
      border-left-color: #e74c3c;
      background: rgba(231, 76, 60, 0.1);
      .callout-title { color: #e74c3c; &::before { content: '\01F6A8'; } }
    }
    &.callout-success {
      border-left-color: #2ecc71;
      background: rgba(46, 204, 113, 0.1);
      .callout-title { color: #2ecc71; &::before { content: '\02705'; } }
    }
    &.callout-tip {
      border-left-color: #6c5ce7;
      background: rgba(108, 92, 231, 0.1);
      .callout-title { color: #6c5ce7; &::before { content: '\01F4A1'; } }
    }
    &.callout-question {
      border-left-color: #64ffda;
      background: rgba(100, 255, 218, 0.08);
      .callout-title { color: #64ffda; &::before { content: '\02753'; } }
    }
    &.callout-abstract {
      border-left-color: #40c4ff;
      background: rgba(64, 196, 255, 0.1);
      .callout-title { color: #40c4ff; &::before { content: '\01F4CB'; } }
    }
    &.callout-todo {
      border-left-color: #448aff;
      background: rgba(68, 138, 255, 0.1);
      .callout-title { color: #448aff; &::before { content: '\02611'; } }
    }
    &.callout-example {
      border-left-color: #7c4dff;
      background: rgba(124, 77, 255, 0.1);
      .callout-title { color: #7c4dff; &::before { content: '\01F4CE'; } }
    }
    &.callout-failure {
      border-left-color: #e74c3c;
      background: rgba(231, 76, 60, 0.1);
      .callout-title { color: #e74c3c; &::before { content: '\0274C'; } }
    }
    &.callout-bug {
      border-left-color: #e74c3c;
      background: rgba(231, 76, 60, 0.1);
      .callout-title { color: #e74c3c; &::before { content: '\01F41B'; } }
    }
    &.callout-quote {
      border-left-color: #9e9e9e;
      background: rgba(158, 158, 158, 0.1);
      .callout-title { color: #9e9e9e; &::before { content: '\01F4AC'; } }
    }
    &.callout-summary, &.callout-tldr {
      border-left-color: #00b0ff;
      background: rgba(0, 176, 255, 0.1);
      .callout-title { color: #00b0ff; &::before { content: '\01F4DD'; } }
    }
    &.callout-check, &.callout-done {
      border-left-color: #2ecc71;
      background: rgba(46, 204, 113, 0.1);
      .callout-title { color: #2ecc71; &::before { content: '\02714'; } }
    }
    &.callout-important {
      border-left-color: #e74c3c;
      background: rgba(231, 76, 60, 0.1);
      .callout-title { color: #e74c3c; &::before { content: '\02B50'; } }
    }
    &.callout-caution {
      border-left-color: #f39c12;
      background: rgba(243, 156, 18, 0.1);
      .callout-title { color: #f39c12; &::before { content: '\026A0'; } }
    }
    &.callout-cite {
      border-left-color: #9e9e9e;
      background: rgba(158, 158, 158, 0.1);
      .callout-title { color: #9e9e9e; &::before { content: '\01F4D6'; } }
    }
    &.callout-faq {
      border-left-color: #64ffda;
      background: rgba(100, 255, 218, 0.08);
      .callout-title { color: #64ffda; &::before { content: '\02753'; } }
    }
    &.callout-hint {
      border-left-color: #6c5ce7;
      background: rgba(108, 92, 231, 0.1);
      .callout-title { color: #6c5ce7; &::before { content: '\01F4A1'; } }
    }
  }
}

.detail-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: @color-text-muted;
}
</style>

<style>
@import 'katex/dist/katex.min.css';
</style>
