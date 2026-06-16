<template>
  <div class="settings-overlay" @click.self="$emit('close')">
    <div class="settings-panel">
      <div class="settings-header">
        <h2>设置</h2>
        <button class="btn-close" @click="$emit('close')">✕</button>
      </div>

      <div class="settings-body">
        <!-- GitHub -->
        <section class="settings-section">
          <h3>GitHub 仓库</h3>
          <div class="form-group">
            <label>Personal Access Token</label>
            <input
              v-model="localSettings.githubToken"
              type="password"
              placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
              @blur="save"
            />
          </div>
        </section>

        <!-- AI -->
        <section class="settings-section">
          <h3>AI 配置</h3>
          <div class="form-group">
            <label>API Base URL</label>
            <input
              v-model="localSettings.aiBaseUrl"
              type="text"
              placeholder="https://api.deepseek.com"
              @blur="save"
            />
          </div>
          <div class="form-group">
            <label>API Key</label>
            <input
              v-model="localSettings.aiApiKey"
              type="password"
              placeholder="sk-xxxxxxxxxxxxxxxxxxxx"
              @blur="save"
            />
          </div>
          <div class="form-group">
            <label>模型</label>
            <input
              v-model="localSettings.aiModel"
              type="text"
              placeholder="deepseek-chat"
              @blur="save"
            />
          </div>
        </section>

        <!-- 复习设置 -->
        <section class="settings-section">
          <h3>复习设置</h3>
          <div class="form-group">
            <label>每日新卡片数</label>
            <input
              v-model.number="localSettings.dailyNewCards"
              type="number"
              min="5"
              max="200"
              @blur="save"
            />
          </div>
        </section>

        <!-- 仓库管理 -->
        <section class="settings-section">
          <h3>笔记仓库</h3>
          <div v-if="localSettings.repos.length === 0" class="empty-hint">
            暂无仓库，请在下方添加
          </div>
          <div v-for="(repo, idx) in localSettings.repos" :key="idx" class="repo-item">
            <span class="repo-url">{{ repo.url }}</span>
            <button class="btn-remove" @click="removeRepo(repo.url)">移除</button>
          </div>
          <div class="repo-add">
            <input v-model="newRepo.url" placeholder="仓库 URL" />
            <input v-model="newRepo.branch" placeholder="分支 (main)" />
            <input v-model="newRepo.notePath" placeholder="笔记路径 (/)" />
            <input v-model="newRepo.tagFilter" placeholder="标签 (#review)" />
            <button class="btn-add" @click="addRepo">添加仓库</button>
          </div>
        </section>

        <!-- 关于 -->
        <section class="settings-section">
          <p class="version">SyncDeck v0.1.0 — 本地优先 AI 抽认卡</p>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, toRaw } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import type { GitRepoConfig } from '@/types'

defineEmits<{
  (e: 'close'): void
}>()

const settingsStore = useSettingsStore()
// 安全深克隆：先 toRaw 剥掉 Pinia 的 reactive Proxy，再用 JSON 做深拷贝
const localSettings = reactive(
  JSON.parse(JSON.stringify(toRaw(settingsStore.settings)))
)

const newRepo = ref<Partial<GitRepoConfig>>({
  branch: 'main',
  notePath: '/',
  tagFilter: '#review',
})

function save() {
  settingsStore.updateSettings({ ...localSettings })
}

function addRepo() {
  if (!newRepo.value.url) return
  settingsStore.addRepo({
    url: newRepo.value.url,
    branch: newRepo.value.branch || 'main',
    notePath: newRepo.value.notePath || '/',
    tagFilter: newRepo.value.tagFilter || '#review',
  })
  localSettings.repos = [...settingsStore.settings.repos]
  newRepo.value = { branch: 'main', notePath: '/', tagFilter: '#review' }
}

function removeRepo(url: string) {
  settingsStore.removeRepo(url)
  localSettings.repos = [...settingsStore.settings.repos]
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.settings-overlay {
  position: fixed;
  inset: 0;
  background: rgba(58, 53, 47, 0.35);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: @z-settings;
}

.settings-panel {
  width: 380px;
  max-width: calc(100% - @space-xl * 2);
  max-height: 80vh;
  background: @color-bg-card;
  border: 1px solid @color-border;
  border-radius: @radius-xl;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: @space-md @space-lg;
  border-bottom: 1px solid @color-border;

  h2 {
    font-size: @font-size-lg;
    font-weight: 600;
  }
}

.btn-close {
  width: 28px;
  height: 28px;
  border-radius: @radius-full;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  color: @color-text-muted;
  transition: all @transition-fast;

  &:hover {
    background: @color-surface;
    color: @color-text-primary;
  }
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: @space-md @space-lg @space-lg;
}

.settings-section {
  margin-bottom: @space-lg;

  h3 {
    font-size: @font-size-sm;
    font-weight: 600;
    color: @color-text-secondary;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: @space-md;
  }
}

.form-group {
  margin-bottom: @space-md;

  label {
    display: block;
    font-size: @font-size-xs;
    color: @color-text-muted;
    margin-bottom: @space-xs;
  }

  input {
    width: 100%;
    padding: @space-sm @space-md;
    background: @color-surface;
    border: 1px solid @color-border;
    border-radius: @radius-sm;
    font-size: @font-size-sm;
    color: @color-text-primary;
    transition: border-color @transition-fast;

    &:focus {
      border-color: @color-accent;
    }
  }
}

.empty-hint {
  font-size: @font-size-sm;
  color: @color-text-muted;
}

.repo-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: @space-sm 0;
  border-bottom: 1px solid @color-border;

  .repo-url {
    font-size: @font-size-sm;
    color: @color-text-secondary;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
  }

  .btn-remove {
    font-size: @font-size-xs;
    color: @color-danger;
    padding: @space-xs @space-sm;

    &:hover {
      text-decoration: underline;
    }
  }
}

.repo-add {
  margin-top: @space-md;
  display: flex;
  flex-direction: column;
  gap: @space-sm;

  input {
    width: 100%;
    padding: @space-sm @space-md;
    background: @color-surface;
    border: 1px solid @color-border;
    border-radius: @radius-sm;
    font-size: @font-size-sm;
    color: @color-text-primary;

    &:focus {
      border-color: @color-accent;
    }
  }

  .btn-add {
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
}

.version {
  font-size: @font-size-xs;
  color: @color-text-muted;
  text-align: center;
}
</style>
