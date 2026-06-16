import type { NoteSource } from '@/types'

export interface TreeNode {
  name: string
  path: string
  isDirectory: boolean
  children: TreeNode[]
  note?: NoteSource
}

/**
 * 将扁平笔记列表转为嵌套树结构
 * 自动检测公共根目录，以导入的文件夹作为树根
 */
export function buildFileTree(notes: NoteSource[]): TreeNode[] {
  // 1. 去除虚拟前缀（如 "local:"），保留真实文件路径
  const cleaned = notes.map((n) => ({
    note: n,
    cleanPath: stripKnownPrefix(n.path),
  }))

  // 2. 找到所有笔记路径的公共目录前缀，再往上一层作为剥离基准
  //    这样导入的文件夹本身会作为一棵根节点出现，不会散落成裸文件
  const fullPrefix = findCommonDirPrefix(cleaned.map((c) => c.cleanPath))
  const prefix = fullPrefix ? parentDir(fullPrefix) : ''

  // 3. 去掉公共前缀，构建相对路径
  const pathMap = new Map<string, TreeNode>()

  for (const { note, cleanPath } of cleaned) {
    const relativePath = prefix ? cleanPath.slice(prefix.length) : cleanPath
    const parts = relativePath.split('/').filter(Boolean)
    if (parts.length === 0) continue

    let parentPath = ''

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const nodePath = parentPath ? `${parentPath}/${part}` : part
      const isLast = i === parts.length - 1

      if (!pathMap.has(nodePath)) {
        pathMap.set(nodePath, {
          name: part,
          path: nodePath,
          isDirectory: !isLast,
          children: [],
          note: isLast ? note : undefined,
        })
      }

      const node = pathMap.get(nodePath)!

      // 之前是文件，现在发现它是目录？升级
      if (!node.isDirectory && !isLast) {
        node.isDirectory = true
        node.note = undefined
      }

      if (isLast) {
        node.note = note
      }

      // 将当前节点加入父节点的 children
      if (parentPath) {
        const parent = pathMap.get(parentPath)
        if (parent && !parent.children.some((c) => c.path === nodePath)) {
          parent.children.push(node)
        }
      }

      parentPath = nodePath
    }
  }

  // 收集根节点
  return sortTree(
    [...pathMap.values()].filter((node) => {
      const parentPath = node.path.split('/').slice(0, -1).join('/')
      return !parentPath || !pathMap.has(parentPath)
    })
  )
}

/**
 * 找到所有路径共享的目录前缀
 * 例如 ["C:/vault/a.md", "C:/vault/sub/b.md"] → "C:/vault/"
 */
export function findCommonDirPrefix(paths: string[]): string {
  if (paths.length === 0) return ''
  if (paths.length === 1) {
    const lastSlash = paths[0].lastIndexOf('/')
    return lastSlash > 0 ? paths[0].slice(0, lastSlash + 1) : ''
  }

  const segments = paths.map((p) => p.split('/'))
  const minLen = Math.min(...segments.map((s) => s.length))

  let matchLen = 0
  for (let i = 0; i < minLen; i++) {
    const seg = segments[0][i]
    if (segments.every((s) => s[i] === seg)) {
      matchLen++
    } else {
      break
    }
  }

  if (matchLen === 0) return ''
  const common = segments[0].slice(0, matchLen).join('/')
  if (matchLen === segments[0].length) {
    // 所有路径完全相同（单文件），返回其目录
    const lastSlash = common.lastIndexOf('/')
    return lastSlash > 0 ? common.slice(0, lastSlash + 1) : ''
  }
  return common + '/'
}

/** 获取目录的父目录路径 */
export function parentDir(dirPath: string): string {
  const withoutTrailing = dirPath.replace(/\/+$/, '')
  const lastSlash = withoutTrailing.lastIndexOf('/')
  return lastSlash > 0 ? withoutTrailing.slice(0, lastSlash + 1) : ''
}

/** 去掉虚拟仓库前缀（如 "local:"），保留真实文件路径 */
function stripKnownPrefix(filePath: string): string {
  // 至少 2 字符的前缀名才不会误杀 Windows 盘符 C: D: 等
  const match = filePath.match(/^[a-zA-Z][a-zA-Z0-9_-]+:(.+)$/)
  return match ? match[1] : filePath
}

/**
 * 递归收集节点下所有笔记 ID（用于批量删除等场景）
 */
export function collectNoteIds(node: TreeNode): string[] {
  const ids: string[] = []
  if (node.note) {
    ids.push(node.note.id)
  }
  for (const child of node.children) {
    ids.push(...collectNoteIds(child))
  }
  return ids
}

function sortTree(nodes: TreeNode[]): TreeNode[] {
  return nodes
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1
      }
      return a.name.localeCompare(b.name, 'zh-CN')
    })
    .map((node) => {
      if (node.children.length > 0) {
        node.children = sortTree(node.children)
      }
      return node
    })
}
