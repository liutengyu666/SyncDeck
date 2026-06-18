import { open } from '@tauri-apps/plugin-dialog'
import { readDir, readTextFile } from '@tauri-apps/plugin-fs'
import { parseBatch } from './markdown'
import { saveNotes } from './storage'
import type { NoteSource } from '@/types'

/** 统一路径分隔符为 /，兼容 Windows */
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/')
}

/**
 * 打开系统文件夹选择对话框，返回路径或 null
 */
export async function selectFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: '选择笔记文件夹',
  })
  return selected ? normalizePath(selected as string) : null
}

/**
 * 递归扫描文件夹下所有 .md 文件
 */
export async function scanMarkdownFiles(
  dirPath: string
): Promise<{ path: string; content: string }[]> {
  const results: { path: string; content: string }[] = []

  async function walk(currentPath: string) {
    const entries = await readDir(currentPath)
    for (const entry of entries) {
      const fullPath = normalizePath(`${currentPath}/${entry.name}`)
      if (entry.isDirectory && !entry.name.startsWith('.')) {
        await walk(fullPath)
      } else if (entry.isFile && entry.name.endsWith('.md')) {
        try {
          const content = await readTextFile(fullPath)
          // 转为相对路径：文件夹名 + 内部路径，如 Notes/CS/TCP.md
          const dirBase = dirPath.replace(/\/$/, '')
          const folderName = dirBase.split('/').pop() || 'notes'
          const innerPath = fullPath.replace(dirBase + '/', '')
          const relativePath = folderName + '/' + innerPath
          results.push({ path: relativePath, content })
        } catch {
          console.warn(`Failed to read: ${fullPath}`)
        }
      }
    }
  }

  await walk(dirPath)
  return results
}

/**
 * 一键导入：选文件夹 → 扫描 .md → 解析 → 持久化
 * 返回解析后的笔记列表
 */
export async function importFolder(): Promise<NoteSource[]> {
  const dirPath = await selectFolder()
  if (!dirPath) return []

  const files = await scanMarkdownFiles(dirPath)
  if (files.length === 0) return []

  const notes = parseBatch(files.map((f) => ({ ...f, repoName: 'local' })))
  await saveNotes(notes)

  // 同步更新 lastImportedPath，防止启动导入用旧路径覆盖
  const { useSettingsStore } = await import('@/stores/settings')
  useSettingsStore().updateSettings({ lastImportedPath: dirPath })

  return notes
}

/**
 * 从指定路径直接导入 Markdown 文件（无需用户交互，供启动时自动导入使用）
 * 返回解析后的笔记列表
 */
export async function importFolderFromPath(dirPath: string): Promise<NoteSource[]> {
  const normalizedPath = normalizePath(dirPath)
  const files = await scanMarkdownFiles(normalizedPath)
  if (files.length === 0) return []

  const notes = parseBatch(files.map((f) => ({ ...f, repoName: 'local' })))
  await saveNotes(notes)
  return notes
}
