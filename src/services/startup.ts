import { useSettingsStore } from '@/stores/settings'
import { importFolderFromPath } from './local-fs'
import { loadAllNotes, clearCardsAndReviews } from './storage'
import { cloneRepo } from './git'

/**
 * 应用启动时自动导入笔记（根据用户设置）
 *
 * - 本地模式：如果配置了 localNotePath 且路径发生变化或缓存为空，则扫描并导入
 * - GitHub 模式：如果启用了 pullOnStartup，检查是否需要拉取（当前为占位实现）
 *
 * 导入过程异步执行，不阻塞 UI；错误静默处理，只输出控制台日志。
 */
export async function runStartupImport(): Promise<void> {
  const settingsStore = useSettingsStore()

  try {
    if (settingsStore.settings.noteSource === 'local') {
      await importFromLocal(settingsStore)
    } else if (settingsStore.settings.noteSource === 'github') {
      await importFromGithub(settingsStore)
    }
  } catch (e) {
    console.warn('[SyncDeck] 启动导入失败，已跳过', e)
  }
}

async function importFromLocal(
  settingsStore: ReturnType<typeof useSettingsStore>
): Promise<void> {
  const { localNotePath, lastImportedPath } = settingsStore.settings

  if (!localNotePath) {
    console.log('[SyncDeck] 未配置本地笔记路径，跳过启动导入')
    return
  }

  // 路径未变且已有缓存笔记 → 跳过导入
  if (lastImportedPath === localNotePath) {
    const existingNotes = await loadAllNotes()
    if (existingNotes.length > 0) {
      console.log('[SyncDeck] 笔记路径未变化且缓存存在，跳过启动导入')
      return
    }
    console.log('[SyncDeck] 笔记路径未变化但缓存为空，重新导入')
  }

  // 路径发生变化 → 清除旧卡片 + 重新导入
  if (lastImportedPath !== localNotePath) {
    console.log(
      `[SyncDeck] 笔记路径变化: "${lastImportedPath}" → "${localNotePath}"，清除旧卡片并重新导入`
    )
    await clearCardsAndReviews()
  }

  try {
    const notes = await importFolderFromPath(localNotePath)
    // 记录导入结果（即使 0 篇也更新路径，避免每次启动都尝试扫描不存在的文件夹）
    settingsStore.updateSettings({ lastImportedPath: localNotePath })
    console.log(`[SyncDeck] 启动导入完成: ${notes.length} 篇笔记`)
  } catch (e) {
    console.warn(`[SyncDeck] 启动导入失败 (${localNotePath}):`, e)
    // 仍然更新 lastImportedPath，防止每次启动都重试一个已知有问题的路径
    settingsStore.updateSettings({ lastImportedPath: localNotePath })
  }
}

async function importFromGithub(
  settingsStore: ReturnType<typeof useSettingsStore>
): Promise<void> {
  const { pullOnStartup, githubToken, repos } = settingsStore.settings

  if (!pullOnStartup) {
    console.log('[SyncDeck] pullOnStartup 未启用，跳过 GitHub 启动拉取')
    return
  }

  if (!githubToken) {
    console.log('[SyncDeck] 未配置 GitHub Token，跳过启动拉取')
    return
  }

  if (repos.length === 0) {
    console.log('[SyncDeck] 未配置远程仓库，跳过启动拉取')
    return
  }

  // 检查缓存是否已存在
  const existingNotes = await loadAllNotes()
  if (existingNotes.length > 0) {
    console.log(`[SyncDeck] 已有 ${existingNotes.length} 篇笔记缓存，跳过启动拉取。可手动拉取更新。`)
    return
  }

  // 逐个仓库拉取
  let totalNotes = 0
  for (const repo of repos) {
    try {
      const notes = await cloneRepo({
        url: repo.url,
        token: githubToken,
        branch: repo.branch || 'main',
        notePath: repo.notePath || '',
      })
      totalNotes += notes.length
      console.log(`[SyncDeck] GitHub 拉取完成: ${repo.url} → ${notes.length} 篇笔记`)
    } catch (e) {
      console.warn(`[SyncDeck] GitHub 拉取失败 (${repo.url}):`, e)
    }
  }

  if (totalNotes > 0) {
    settingsStore.updateSettings({ lastImportedPath: `github:${repos.map(r => r.url).join(',')}` })
  }
  console.log(`[SyncDeck] GitHub 启动拉取总计: ${totalNotes} 篇笔记`)
}

/**
 * 手动触发 GitHub 仓库同步（从设置页调用）
 */
export async function manualGithubSync(): Promise<{ total: number; errors: string[] }> {
  const settingsStore = useSettingsStore()
  const { githubToken, repos } = settingsStore.settings

  if (!githubToken) {
    return { total: 0, errors: ['未配置 GitHub Token'] }
  }

  if (repos.length === 0) {
    return { total: 0, errors: ['未配置远程仓库'] }
  }

  let total = 0
  const errors: string[] = []

  for (const repo of repos) {
    try {
      const notes = await cloneRepo({
        url: repo.url,
        token: githubToken,
        branch: repo.branch || 'main',
        notePath: repo.notePath || '',
      })
      total += notes.length
    } catch (e: any) {
      errors.push(`${repo.url}: ${e.message || e}`)
    }
  }

  return { total, errors }
}
