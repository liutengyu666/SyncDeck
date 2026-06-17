<template>
  <div class="settings-view">
    <header class="settings-page-header">
      <h2>设置</h2>
    </header>

    <div class="settings-body">
      <!-- ===== 菜单列表 ===== -->
      <div class="menu-list">
        <!-- 笔记来源 -->
        <button class="menu-item" @click="openModal('notesource')">
          <div class="menu-icon menu-icon--source">
            <FolderOpen :size="20" :stroke-width="1.5" />
          </div>
          <div class="menu-text">
            <span class="menu-title">笔记来源</span>
            <span class="menu-desc">
              {{ settingsStore.settings.noteSource === 'local' ? '本地文件夹' : 'GitHub 仓库' }}
              <template v-if="settingsStore.settings.noteSource === 'local' && settingsStore.settings.localNotePath">
                · {{ pathBasename(settingsStore.settings.localNotePath) }}
              </template>
            </span>
          </div>
          <ChevronRight :size="16" :stroke-width="1.5" class="menu-chevron" />
        </button>

        <!-- AI 配置 -->
        <button class="menu-item" @click="openModal('ai')">
          <div class="menu-icon menu-icon--ai">
            <Brain :size="20" :stroke-width="1.5" />
          </div>
          <div class="menu-text">
            <span class="menu-title">AI 出题</span>
            <span class="menu-desc">
              {{ settingsStore.settings.aiApiKey ? `${settingsStore.settings.aiModel} · 已配置` : '未配置' }}
            </span>
          </div>
          <ChevronRight :size="16" :stroke-width="1.5" class="menu-chevron" />
        </button>

        <!-- 远程仓库 -->
        <button class="menu-item" @click="openModal('repo')">
          <div class="menu-icon menu-icon--repo">
            <GitBranch :size="20" :stroke-width="1.5" />
          </div>
          <div class="menu-text">
            <span class="menu-title">远程仓库</span>
            <span class="menu-desc">
              {{ settingsStore.settings.repos.length > 0
                ? `${settingsStore.settings.repos.length} 个仓库已绑定`
                : settingsStore.settings.githubToken ? 'Token 已配置' : '未配置' }}
            </span>
          </div>
          <ChevronRight :size="16" :stroke-width="1.5" class="menu-chevron" />
        </button>

        <!-- 复习设置 -->
        <button class="menu-item" @click="openModal('review')">
          <div class="menu-icon menu-icon--review">
            <CalendarClock :size="20" :stroke-width="1.5" />
          </div>
          <div class="menu-text">
            <span class="menu-title">复习节奏</span>
            <span class="menu-desc">每日 {{ settingsStore.settings.dailyNewCards }} 张 · 每组 {{ settingsStore.settings.cardsPerGroup }} 张</span>
          </div>
          <ChevronRight :size="16" :stroke-width="1.5" class="menu-chevron" />
        </button>
      </div>

      <!-- 快捷键 -->
      <button class="menu-item" @click="openModal('shortcuts')">
        <div class="menu-icon menu-icon--shortcuts">
          <Keyboard :size="20" :stroke-width="1.5" />
        </div>
        <div class="menu-text">
          <span class="menu-title">快捷键</span>
          <span class="menu-desc">键盘操作指南</span>
        </div>
        <ChevronRight :size="16" :stroke-width="1.5" class="menu-chevron" />
      </button>

      <!-- 关于 -->
      <section class="about-section">
        <div class="menu-icon menu-icon--about">
          <Info :size="20" :stroke-width="1.5" />
        </div>
        <p class="about-title">SyncDeck</p>
        <p class="about-version">v0.1.0 · 本地优先 AI 抽认卡</p>
        <p class="about-desc">原木纸质风 · FSRS 间隔重复 · AI 按需出题</p>
      </section>
    </div>

    <!-- ========================== -->
    <!-- ===== 笔记来源 Modal ===== -->
    <!-- ========================== -->
    <ConfigModal
      :visible="activeModal === 'notesource'"
      title="笔记来源"
      @close="closeModal"
      @save="saveNoteSource"
    >
      <div class="form-group">
        <label>来源类型</label>
        <div class="source-toggle">
          <button
            class="toggle-btn"
            :class="{ active: local.noteSource === 'local' }"
            @click="local.noteSource = 'local'"
          >
            <FolderOpen :size="16" :stroke-width="1.5" />
            <span>本地文件夹</span>
          </button>
          <button
            class="toggle-btn"
            :class="{ active: local.noteSource === 'github' }"
            @click="local.noteSource = 'github'"
          >
            <GitBranch :size="16" :stroke-width="1.5" />
            <span>GitHub 仓库</span>
          </button>
        </div>
      </div>

      <div v-if="local.noteSource === 'local'" class="form-group">
        <label>笔记文件夹路径</label>
        <div class="input-row">
          <input
            v-model="local.localNotePath"
            type="text"
            placeholder="C:/Users/me/MyVault"
          />
          <button class="btn-browse" @click="browseFolder">浏览</button>
        </div>
      </div>

      <div v-if="local.noteSource === 'github'" class="form-group">
        <label class="checkbox-label">
          <input v-model="local.pullOnStartup" type="checkbox" />
          <span>启动时自动拉取最新笔记</span>
        </label>
      </div>
    </ConfigModal>

    <!-- ========================== -->
    <!-- ===== AI 配置 Modal ===== -->
    <!-- ========================== -->
    <ConfigModal
      :visible="activeModal === 'ai'"
      title="AI 出题配置"
      @close="closeModal"
      @save="saveAI"
    >
      <div class="form-group">
        <label>API Base URL</label>
        <input
          v-model="local.aiBaseUrl"
          type="text"
          placeholder="https://api.deepseek.com"
        />
      </div>
      <div class="form-group">
        <label>API Key</label>
        <input
          v-model="local.aiApiKey"
          type="password"
          placeholder="sk-xxxxxxxxxxxxxxxxxxxx"
        />
      </div>
      <div class="form-group">
        <label>模型</label>
        <input
          v-model="local.aiModel"
          type="text"
          placeholder="deepseek-chat"
        />
      </div>
      <p class="form-hint">
        支持所有 OpenAI 兼容 API（DeepSeek、OpenAI、Ollama 等）。
        AI 仅用于生成题面和关键词，不会将笔记上传到第三方服务器。
      </p>
    </ConfigModal>

    <!-- ========================== -->
    <!-- ===== 远程仓库 Modal ===== -->
    <!-- ========================== -->
    <ConfigModal
      :visible="activeModal === 'repo'"
      title="远程仓库配置"
      @close="closeModal"
      @save="saveRepo"
    >
      <div class="form-group">
        <label>GitHub Personal Access Token</label>
        <input
          v-model="local.githubToken"
          type="password"
          placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
        />
        <span class="form-hint">需要 repo 权限以拉取私有仓库</span>
      </div>

      <!-- 已绑定仓库列表 -->
      <div class="form-group">
        <label>已绑定仓库</label>
        <div v-if="local.repos.length === 0" class="empty-hint">暂无绑定仓库</div>
        <div v-for="(repo, idx) in local.repos" :key="idx" class="repo-card">
          <div class="repo-card__info">
            <span class="repo-card__url">{{ repo.url }}</span>
            <span class="repo-card__meta">{{ repo.branch }} · {{ repo.notePath || '/' }}</span>
          </div>
          <button class="btn-remove-sm" @click="removeRepo(repo.url)">
            <X :size="14" :stroke-width="1.5" />
          </button>
        </div>
      </div>

      <!-- 添加仓库 -->
      <div class="form-group">
        <label>添加仓库</label>
        <div class="repo-add">
          <input v-model="newRepo.url" placeholder="仓库 URL (https://github.com/user/repo)" />
          <div class="repo-add-row">
            <input v-model="newRepo.branch" placeholder="分支 (main)" />
            <input v-model="newRepo.notePath" placeholder="笔记路径 (docs/)" />
          </div>
          <input v-model="newRepo.tagFilter" placeholder="标签过滤 (可选)" />
          <button class="btn-add-sm" @click="addRepo">
            <Plus :size="14" :stroke-width="1.5" />
            <span>绑定</span>
          </button>
        </div>
      </div>

      <!-- 手动同步 -->
      <div class="form-group">
        <button
          class="btn-sync"
          :disabled="syncing || !local.githubToken || local.repos.length === 0"
          @click="triggerSync"
        >
          <RefreshCw :size="14" :stroke-width="1.5" :class="{ 'spin': syncing }" />
          <span>{{ syncing ? '同步中...' : '立即同步笔记' }}</span>
        </button>
        <p v-if="syncResult" class="sync-result" :class="{ 'sync-error': syncError }">
          {{ syncResult }}
        </p>
      </div>
    </ConfigModal>

    <!-- ========================== -->
    <!-- ===== 复习设置 Modal ===== -->
    <!-- ========================== -->
    <ConfigModal
      :visible="activeModal === 'review'"
      title="复习节奏"
      @close="closeModal"
      @save="saveReview"
    >
      <div class="form-group">
        <label>每日新卡片数</label>
        <p class="form-hint form-hint--block">
          控制每天最多引入多少张未复习过的新卡片，避免积压。
        </p>
        <div class="number-input-lg">
          <button class="num-btn" @click="local.dailyNewCards = Math.max(5, local.dailyNewCards - 5)">−</button>
          <span class="num-value">{{ local.dailyNewCards }}</span>
          <button class="num-btn" @click="local.dailyNewCards = Math.min(200, local.dailyNewCards + 5)">+</button>
        </div>
        <input
          v-model.number="local.dailyNewCards"
          type="range"
          min="5"
          max="200"
          step="5"
          class="range-slider"
        />
        <div class="range-labels">
          <span>5</span>
          <span>200</span>
        </div>
      </div>

      <div class="form-group">
        <label>每组卡片数（存档点）</label>
        <p class="form-hint form-hint--block">
          每复习完一组后弹出休息提示，像游戏关卡一样切割复习任务。
        </p>
        <div class="number-input-lg">
          <button class="num-btn" @click="local.cardsPerGroup = Math.max(5, local.cardsPerGroup - 5)">−</button>
          <span class="num-value">{{ local.cardsPerGroup }}</span>
          <button class="num-btn" @click="local.cardsPerGroup = Math.min(50, local.cardsPerGroup + 5)">+</button>
        </div>
        <input
          v-model.number="local.cardsPerGroup"
          type="range"
          min="5"
          max="50"
          step="5"
          class="range-slider"
        />
        <div class="range-labels">
          <span>5</span>
          <span>50</span>
        </div>
      </div>
    </ConfigModal>

    <!-- ========================== -->
    <!-- ===== 快捷键 Modal ===== -->
    <!-- ========================== -->
    <ConfigModal
      :visible="activeModal === 'shortcuts'"
      title="键盘快捷键"
      @close="closeModal"
      @save="closeModal"
    >
      <div class="shortcuts-list">
        <div class="shortcut-row">
          <kbd>Space</kbd><kbd>Enter</kbd><span>翻转卡片</span>
        </div>
        <div class="shortcut-row">
          <kbd>1</kbd><span>遗忘</span>
        </div>
        <div class="shortcut-row">
          <kbd>2</kbd><span>模糊</span>
        </div>
        <div class="shortcut-row">
          <kbd>←</kbd><kbd>→</kbd><span>滑动切卡</span>
        </div>
        <div class="shortcut-row">
          <span class="shortcut-desc">单击卡片正面翻转 · 滑动切卡</span>
        </div>
      </div>
    </ConfigModal>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, toRaw } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { selectFolder } from '@/services/local-fs'
import {
  FolderOpen,
  Brain,
  GitBranch,
  CalendarClock,
  Info,
  Keyboard,
  ChevronRight,
  Plus,
  X,
  RefreshCw,
} from 'lucide-vue-next'
import ConfigModal from '@/components/settings/ConfigModal.vue'
import { manualGithubSync } from '@/services/startup'
import type { GitRepoConfig } from '@/types'

const settingsStore = useSettingsStore()

// ===== 本地编辑副本 =====
const local = reactive(
  JSON.parse(JSON.stringify(toRaw(settingsStore.settings)))
)

// ===== 弹窗状态 =====
const activeModal = ref<string | null>(null)

// ===== GitHub 同步状态 =====
const syncing = ref(false)
const syncResult = ref('')
const syncError = ref(false)

async function triggerSync() {
  syncing.value = true
  syncResult.value = ''
  syncError.value = false
  try {
    const result = await manualGithubSync()
    if (result.errors.length > 0) {
      syncError.value = true
      syncResult.value = `部分失败: ${result.errors.join('; ')}`
    } else if (result.total > 0) {
      syncResult.value = `同步完成: ${result.total} 篇笔记`
    } else {
      syncResult.value = '仓库中未找到 .md 文件'
    }
  } catch (e: any) {
    syncError.value = true
    syncResult.value = `同步失败: ${e.message || e}`
  } finally {
    syncing.value = false
  }
}

function openModal(name: string) {
  // 每次打开弹窗时重新从 store 同步最新值
  Object.assign(local, JSON.parse(JSON.stringify(toRaw(settingsStore.settings))))
  activeModal.value = name
}

function closeModal() {
  activeModal.value = null
}

// ===== 各弹窗的保存逻辑 =====

function persist() {
  settingsStore.updateSettings({ ...local })
}

function saveNoteSource() {
  persist()
  closeModal()
}

function saveAI() {
  persist()
  closeModal()
}

function saveRepo() {
  persist()
  closeModal()
}

function saveReview() {
  persist()
  closeModal()
}

// ===== 文件夹浏览 =====
async function browseFolder() {
  const path = await selectFolder()
  if (path) {
    local.localNotePath = path
  }
}

// ===== 仓库管理 =====
const newRepo = ref<Partial<GitRepoConfig>>({
  branch: 'main',
  notePath: '/',
  tagFilter: '',
})

function addRepo() {
  if (!newRepo.value.url) return
  settingsStore.addRepo({
    url: newRepo.value.url,
    branch: newRepo.value.branch || 'main',
    notePath: newRepo.value.notePath || '/',
    tagFilter: newRepo.value.tagFilter || '',
  })
  // 同步 local.repos
  local.repos = settingsStore.settings.repos.map((r) => ({ ...r }))
  newRepo.value = { branch: 'main', notePath: '/', tagFilter: '' }
}

function removeRepo(url: string) {
  settingsStore.removeRepo(url)
  local.repos = settingsStore.settings.repos.map((r) => ({ ...r }))
}

// ===== 工具函数 =====
function pathBasename(p: string): string {
  if (!p) return ''
  const normalized = p.replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  return parts[parts.length - 1] || normalized
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.settings-view {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.settings-page-header {
  padding: @space-lg @space-lg @space-md;
  flex-shrink: 0;
  h2 {
    font-size: @font-size-xl;
    font-weight: 700;
    color: @color-text-primary;
  }
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: 0 @space-lg @space-xl;
  -webkit-overflow-scrolling: touch;
}

// ===== 菜单列表 =====
.menu-list {
  display: flex;
  flex-direction: column;
  gap: @space-sm;
}

.menu-item {
  display: flex;
  align-items: center;
  gap: @space-md;
  width: 100%;
  padding: @space-md @space-lg;
  background: @color-bg-card;
  border: 1px solid @color-border;
  border-radius: @radius-md;
  text-align: left;
  transition: all @transition-fast;

  &:hover {
    border-color: @color-border-hover;
    box-shadow: @shadow-card;
  }

  &:active {
    transform: scale(0.985);
  }
}

.menu-icon {
  width: 40px;
  height: 40px;
  border-radius: @radius-md;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.menu-icon--source {
  background: rgba(138, 131, 119, 0.1);
  color: @color-accent;
}

.menu-icon--ai {
  background: rgba(168, 92, 80, 0.1);
  color: @color-danger;
}

.menu-icon--repo {
  background: rgba(107, 122, 101, 0.1);
  color: @color-success;
}

.menu-icon--review {
  background: rgba(181, 154, 90, 0.1);
  color: @color-warning;
}

.menu-icon--about {
  background: rgba(138, 131, 119, 0.06);
  color: @color-text-muted;
}

.menu-icon--shortcuts {
  background: rgba(107, 122, 101, 0.1);
  color: @color-success;
}

.menu-text {
  flex: 1;
  min-width: 0;
}

.menu-title {
  display: block;
  font-size: @font-size-base;
  font-weight: 600;
  color: @color-text-primary;
  margin-bottom: 2px;
}

.menu-desc {
  display: block;
  font-size: @font-size-xs;
  color: @color-text-muted;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-chevron {
  color: @color-text-muted;
  flex-shrink: 0;
}

// ===== 关于 =====
.about-section {
  margin-top: @space-xl;
  padding: @space-xl;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: @space-xs;

  .menu-icon {
    width: 48px;
    height: 48px;
    border-radius: @radius-lg;
    margin-bottom: @space-sm;
  }
}

.about-title {
  font-size: @font-size-base;
  font-weight: 600;
  color: @color-text-primary;
}

.about-version {
  font-size: @font-size-xs;
  color: @color-text-muted;
}

.about-desc {
  font-size: @font-size-xs;
  color: @color-text-muted;
  margin-top: 2px;
}

// ===== 弹窗内表单（scoped 内可穿透到 slot 内容） =====
// 使用 :deep() 让样式作用于 ConfigModal 的 slot 内容
</style>

<style lang="less">
@import '@/styles/variables.less';

// ===== 弹窗中的表单样式（全局样式，因为 slot 内容不在 scoped 范围内） =====
// 使用 .settings-view 作为命名空间避免污染

.form-group {
  margin-bottom: @space-lg;

  label {
    display: block;
    font-size: @font-size-xs;
    font-weight: 600;
    color: @color-text-secondary;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: @space-sm;
  }

  input[type='text'],
  input[type='password'],
  input[type='number'] {
    width: 100%;
    padding: @space-sm @space-md;
    background: @color-bg;
    border: 1px solid @color-border;
    border-radius: @radius-sm;
    font-size: @font-size-sm;
    color: @color-text-primary;
    transition: border-color @transition-fast;

    &:focus {
      border-color: @color-accent;
      outline: none;
    }

    &::placeholder {
      color: @color-text-muted;
    }
  }
}

// 来源切换
.source-toggle {
  display: flex;
  gap: @space-sm;
}

.toggle-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: @space-xs;
  padding: @space-sm;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 500;
  background: @color-bg;
  color: @color-text-muted;
  border: 1px solid @color-border;
  transition: all @transition-fast;

  &.active {
    background: @color-bg-card;
    border-color: @color-accent;
    color: @color-text-primary;
    font-weight: 600;
    box-shadow: @shadow-card;
  }

  &:hover:not(.active) {
    border-color: @color-border-hover;
    color: @color-text-secondary;
  }
}

// 行内输入 + 按钮
.input-row {
  display: flex;
  gap: @space-sm;

  input {
    flex: 1;
  }
}

.btn-browse {
  padding: @space-sm @space-md;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  background: @color-bg;
  color: @color-text-secondary;
  border: 1px solid @color-border;
  white-space: nowrap;
  transition: all @transition-fast;

  &:hover {
    border-color: @color-border-hover;
    color: @color-text-primary;
  }
}

// Checkbox
.checkbox-label {
  display: flex !important;
  align-items: center;
  gap: @space-sm;
  cursor: pointer;
  font-size: @font-size-sm;
  color: @color-text-secondary;
  text-transform: none !important;
  font-weight: 400 !important;
  letter-spacing: normal !important;

  input[type='checkbox'] {
    width: 16px;
    height: 16px;
    accent-color: @color-accent;
  }
}

.form-hint {
  display: block;
  font-size: @font-size-xs;
  color: @color-text-muted;
  line-height: 1.5;
  margin-top: 4px;

  &--block {
    margin-bottom: @space-md;
  }
}

// ===== 数字输入（大号） =====
.number-input-lg {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: @space-lg;
  padding: @space-md 0;
}

.num-btn {
  width: 40px;
  height: 40px;
  border-radius: @radius-full;
  font-size: @font-size-xl;
  color: @color-text-secondary;
  background: @color-bg;
  border: 1px solid @color-border;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all @transition-fast;

  &:hover {
    border-color: @color-accent;
    color: @color-text-primary;
  }

  &:active {
    transform: scale(0.92);
  }
}

.num-value {
  font-size: 32px;
  font-weight: 700;
  color: @color-text-primary;
  min-width: 60px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.range-slider {
  width: 100%;
  margin-top: @space-sm;
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  background: @color-surface;
  border-radius: 2px;
  outline: none;

  &::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: @color-accent;
    border: 2px solid @color-bg-card;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
    cursor: pointer;
  }
}

.range-labels {
  display: flex;
  justify-content: space-between;
  font-size: @font-size-xs;
  color: @color-text-muted;
  margin-top: @space-xs;
}

// ===== 仓库列表 =====
.repo-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: @space-sm @space-md;
  margin-bottom: @space-xs;
  background: @color-bg;
  border: 1px solid @color-border;
  border-radius: @radius-sm;
}

.repo-card__info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: hidden;
  flex: 1;
}

.repo-card__url {
  font-size: @font-size-sm;
  font-weight: 500;
  color: @color-text-primary;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.repo-card__meta {
  font-size: @font-size-xs;
  color: @color-text-muted;
}

.btn-remove-sm {
  width: 28px;
  height: 28px;
  border-radius: @radius-full;
  display: flex;
  align-items: center;
  justify-content: center;
  color: @color-text-muted;
  flex-shrink: 0;
  transition: all @transition-fast;

  &:hover {
    background: rgba(168, 92, 80, 0.08);
    color: @color-danger;
  }
}

.repo-add {
  display: flex;
  flex-direction: column;
  gap: @space-sm;

  input {
    width: 100%;
    padding: @space-sm @space-md;
    background: @color-bg;
    border: 1px solid @color-border;
    border-radius: @radius-sm;
    font-size: @font-size-sm;
    color: @color-text-primary;
    transition: border-color @transition-fast;

    &:focus {
      border-color: @color-accent;
      outline: none;
    }

    &::placeholder {
      color: @color-text-muted;
    }
  }
}

.repo-add-row {
  display: flex;
  gap: @space-sm;

  input {
    flex: 1;
  }
}

.btn-add-sm {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: @space-xs;
  padding: @space-sm;
  background: @color-accent;
  color: @color-bg-card;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 600;
  transition: background @transition-fast;

  &:hover {
    background: @color-accent-hover;
  }
}

.empty-hint {
  font-size: @font-size-sm;
  color: @color-text-muted;
  padding: @space-sm 0;
}

// ===== 同步按钮 =====
.btn-sync {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: @space-sm;
  width: 100%;
  padding: @space-sm;
  background: @color-success;
  color: @color-bg-card;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 600;
  transition: all @transition-fast;

  &:hover:not(:disabled) {
    opacity: 0.9;
    transform: scale(1.01);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.spin {
  animation: sync-spin 1s linear infinite;
}

@keyframes sync-spin {
  to { transform: rotate(360deg); }
}

.sync-result {
  margin-top: @space-xs;
  font-size: @font-size-xs;
  color: @color-success;
  text-align: center;

  &.sync-error {
    color: @color-danger;
  }
}

// ===== 快捷键列表 =====
.shortcuts-list {
  display: flex;
  flex-direction: column;
  gap: @space-sm;
}

.shortcut-row {
  display: flex;
  align-items: center;
  gap: @space-sm;
  padding: @space-sm 0;
  font-size: @font-size-sm;
  color: @color-text-secondary;

  kbd {
    display: inline-block;
    padding: 2px 8px;
    font-size: 12px;
    font-family: @font-family;
    color: @color-text-primary;
    background: @color-surface;
    border: 1px solid @color-border;
    border-radius: 4px;
    min-width: 28px;
    text-align: center;
  }
}

.shortcut-desc {
  font-size: @font-size-xs;
  color: @color-text-muted;
  padding-top: @space-xs;
}
</style>
