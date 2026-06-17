/** 笔记源文件 */
export interface NoteSource {
  id: string
  path: string
  fileName: string
  /** 纯文本内容（卡片复习用，已去除 Markdown 语法） */
  content: string
  /** 原始 Markdown 正文（笔记详情渲染用，保留 Wikilinks/Callout 等语法） */
  rawBody?: string
  frontmatter: Record<string, any>
  /** 仓库名，用于区分不同 Git 仓库 */
  repoName?: string
  /** 文件最后修改时间 */
  lastModified?: number
  /** AI 生成的内容摘要（笔记详情页展示） */
  aiSummary?: string
}

/** 一张复习卡片 */
export interface Card {
  id: string
  /** 来源笔记 ID */
  noteId: string
  /** 卡片正面：问题 */
  question: string
  /** 卡片背面：答案提示 / 原文片段 */
  answer: string
  /** 原文在笔记中的高亮片段 */
  highlightSnippet?: string
  /** 答案关键词（本地匹配用） */
  keywords: string[]
  /** 来源笔记文件名（卡片上展示用，可点击跳转） */
  noteFileName?: string
  /** 来源笔记路径（面包屑展示用，如 "notes/chapter1/topic.md"） */
  notePath?: string
  /** 分块文本（传给 AI 出题的片段，而非整篇笔记） */
  chunk?: string
  /** 分块序号（0-based，同一笔记的第几块） */
  chunkIndex?: number
  /** 该笔记的总分块数 */
  totalChunks?: number
  /** 分块标题路径（如 "第一章 > 1.1 什么是 X"，卡片正面展示） */
  chunkHeading?: string
  /** 来源笔记的 AI 摘要（卡片背面展示，辅助理解上下文） */
  noteSummary?: string
  /** AI 生成的题目（可选，没有时 fallback 到手写字段） */
  aiGenerated?: boolean
  /** FSRS 状态 */
  fsrsState: FSRSState
  /** 用户第一次见到的时间 */
  createdAt: number
}

/** FSRS 卡片状态 */
export interface FSRSState {
  /** 稳定性 */
  stability: number
  /** 难度 */
  difficulty: number
  /** 下次复习时间戳 */
  due: number
  /** 已复习次数 */
  reps: number
  /** 状态：新卡片 / 学习中 / 已掌握 */
  state: 'new' | 'learning' | 'review' | 'relearning'
  /** 上次复习时间 */
  lastReview?: number
}

/** 复习评分 1-5 */
export type ReviewRating = 1 | 2 | 3 | 4 | 5

/** AI 判分返回 */
export interface AIJudgeResult {
  score: ReviewRating
  feedback: string
  /** 匹配到的关键点 */
  matchedPoints: string[]
}

/** AI 出题返回 */
export interface AIGenerateResult {
  question: string | null
  answer: string
  /** 原文中的关键句子（用于高亮） */
  keySentences: string[]
  /** 答案核心关键词（用于本地匹配评分） */
  keywords: string[]
}

/** 用户设置 */
export interface UserSettings {
  /** 笔记来源：本地文件夹 / GitHub 仓库 */
  noteSource: 'local' | 'github'
  /** 本地笔记文件夹路径 */
  localNotePath: string
  /** 启动时自动拉取 GitHub 仓库 */
  pullOnStartup: boolean
  /** GitHub Personal Access Token */
  githubToken: string
  /** 目标仓库列表 */
  repos: GitRepoConfig[]
  /** AI API Key */
  aiApiKey: string
  /** AI API Base URL */
  aiBaseUrl: string
  /** AI 模型名 */
  aiModel: string
  /** FSRS 每日目标新卡数 */
  dailyNewCards: number
  /** 每组复习卡片数（存档点机制，默认 10） */
  cardsPerGroup: number
  /** 目标掌握日期（考前冲刺模式，可选） */
  targetDate?: string
  /** 上次成功导入的本地路径（应用内部追踪，非用户可见） */
  lastImportedPath: string
}

/** Git 仓库配置 */
export interface GitRepoConfig {
  /** 仓库地址 */
  url: string
  /** 分支 */
  branch: string
  /** 笔记目录（仓库内路径） */
  notePath: string
  /** 过滤标签，如 #review */
  tagFilter: string
}

/** 滑动方向 */
export type SwipeDirection = 'left' | 'right'

/** 卡片复习结果 */
export interface ReviewResult {
  cardId: string
  rating: ReviewRating
  direction: SwipeDirection
  /** AI 评分的详细反馈 */
  judgeResult?: AIJudgeResult
  timestamp: number
}
