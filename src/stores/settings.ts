import { defineStore } from 'pinia'
import { ref, watch, toRaw } from 'vue'
import type { UserSettings, GitRepoConfig } from '@/types'

const STORAGE_KEY = 'syncedeck-settings'

const DEFAULTS: UserSettings = {
  noteSource: 'local',
  localNotePath: '',
  pullOnStartup: false,
  githubToken: '',
  repos: [],
  aiApiKey: '',
  aiBaseUrl: 'https://api.deepseek.com',
  aiModel: 'deepseek-chat',
  dailyNewCards: 20,
  cardsPerGroup: 10,
  targetDate: undefined,
  lastImportedPath: '',
}

/** 防御性加载：逐字段校验，防止损坏数据导致运行时 crash */
function loadSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULTS, repos: [] }
    const parsed = JSON.parse(raw)
    return {
      noteSource: parsed.noteSource === 'github' ? 'github' : 'local',
      localNotePath: typeof parsed.localNotePath === 'string' ? parsed.localNotePath : '',
      pullOnStartup: !!parsed.pullOnStartup,
      githubToken: typeof parsed.githubToken === 'string' ? parsed.githubToken : '',
      repos: Array.isArray(parsed.repos) ? parsed.repos : [],
      aiApiKey: typeof parsed.aiApiKey === 'string' ? parsed.aiApiKey : '',
      aiBaseUrl: typeof parsed.aiBaseUrl === 'string' ? parsed.aiBaseUrl : DEFAULTS.aiBaseUrl,
      aiModel: typeof parsed.aiModel === 'string' ? parsed.aiModel : DEFAULTS.aiModel,
      dailyNewCards: typeof parsed.dailyNewCards === 'number' ? parsed.dailyNewCards : DEFAULTS.dailyNewCards,
      cardsPerGroup: typeof parsed.cardsPerGroup === 'number' ? parsed.cardsPerGroup : DEFAULTS.cardsPerGroup,
      targetDate: parsed.targetDate || undefined,
      lastImportedPath: typeof parsed.lastImportedPath === 'string' ? parsed.lastImportedPath : '',
    }
  } catch {
    return { ...DEFAULTS, repos: [] }
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<UserSettings>(loadSettings())

  // 持久化：加 try-catch 防止任何序列化异常污染 localStorage
  watch(
    settings,
    (val) => {
      try {
        const raw = toRaw(val)
        const json = JSON.stringify(raw)
        localStorage.setItem(STORAGE_KEY, json)
      } catch (e) {
        console.error('[SyncDeck] 保存设置失败，已跳过本次写入', e)
      }
    },
    { deep: true }
  )

  function updateSettings(patch: Partial<UserSettings>) {
    settings.value = { ...settings.value, ...patch }
  }

  function addRepo(repo: GitRepoConfig) {
    settings.value.repos.push(repo)
  }

  function removeRepo(url: string) {
    settings.value.repos = settings.value.repos.filter((r) => r.url !== url)
  }

  // 判断是否已完成基本配置
  const isConfigured = () => {
    return settings.value.githubToken.length > 0 || settings.value.aiApiKey.length > 0
  }

  return {
    settings,
    updateSettings,
    addRepo,
    removeRepo,
    isConfigured,
  }
})
