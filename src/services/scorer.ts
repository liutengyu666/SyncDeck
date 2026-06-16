import type { ReviewRating, AIJudgeResult } from '@/types'

/**
 * 本地关键词匹配评分器
 *
 * 不依赖 AI API，纯前端算法：
 * 1. 将用户答案和关键词分词
 * 2. 计算命中率
 * 3. 按命中率映射到 1-5 评分
 * 4. 返回评分 + 命中/遗漏关键词
 */

/** 中文/英文分词 */
export function tokenize(text: string): string[] {
  // 去掉标点，按空格和常见分隔符拆分
  const cleaned = text
    .toLowerCase()
    .replace(/[，,、。．.！!？?：:；;（）()【】\[\]""''「」『』\s]+/g, ' ')
    .trim()

  if (!cleaned) return []

  // 英文按空格分词，中文按字符 bigram 分（简单的 N-gram 切词）
  const tokens: string[] = []
  const words = cleaned.split(/\s+/)

  for (const word of words) {
    // 纯英文单词直接保留
    if (/^[a-z0-9]+$/.test(word)) {
      tokens.push(word)
    } else {
      // 混合或纯中文：按 bigram 切
      const chars = word.split('')
      for (let i = 0; i < chars.length; i++) {
        if (i < chars.length - 1) {
          tokens.push(chars[i] + chars[i + 1])
        }
        tokens.push(chars[i]) // 单字也保留
      }
    }
  }

  return [...new Set(tokens)] // 去重
}

/** 检查用户答案是否命中单个关键词 */
function matchKeyword(keyword: string, userTokens: Set<string>, userText: string): boolean {
  const kw = keyword.toLowerCase().trim()
  // 1. 精确 token 匹配
  if (userTokens.has(kw)) return true
  // 2. 包含匹配（关键词出现在用户文本中）
  if (userText.includes(kw)) return true
  // 3. 分词后的子串匹配
  const kwTokens = tokenize(kw)
  return kwTokens.some((t) => userTokens.has(t) && t.length >= 2) // 至少 2 字符才有意义
}

export interface ScoreResult {
  rating: ReviewRating
  feedback: string
  matchedPoints: string[]
  missedPoints: string[]
  hitRate: number
}

/**
 * 对用户答案进行关键词匹配评分
 */
export function scoreAnswer(
  userAnswer: string,
  keywords: string[]
): ScoreResult {
  if (!userAnswer.trim()) {
    return {
      rating: 1,
      feedback: '请先输入你的答案再提交。',
      matchedPoints: [],
      missedPoints: keywords,
      hitRate: 0,
    }
  }

  if (keywords.length === 0) {
    // 无关键词时基于答案长度做粗略判断
    const len = userAnswer.trim().length
    const rating = len > 50 ? 4 : len > 20 ? 3 : 2
    return {
      rating: rating as ReviewRating,
      feedback: len > 50 ? '答案较详细。' : '答案可以再详细一些。',
      matchedPoints: [],
      missedPoints: [],
      hitRate: 0.5,
    }
  }

  const userText = userAnswer.toLowerCase()
  const userTokens = new Set(tokenize(userAnswer))

  const matched: string[] = []
  const missed: string[] = []

  for (const kw of keywords) {
    if (matchKeyword(kw, userTokens, userText)) {
      matched.push(kw)
    } else {
      missed.push(kw)
    }
  }

  const hitRate = matched.length / keywords.length

  // 命中率 → 评分 1-5
  let rating: ReviewRating
  if (hitRate >= 0.9) rating = 5
  else if (hitRate >= 0.7) rating = 4
  else if (hitRate >= 0.4) rating = 3
  else if (hitRate >= 0.15) rating = 2
  else rating = 1

  // 生成反馈
  let feedback: string
  if (rating === 5) feedback = `完美！${keywords.length} 个关键点全部命中。`
  else if (rating === 4) feedback = `很好！命中了 ${matched.length}/${keywords.length} 个关键点。`
  else if (rating === 3) feedback = `基本正确，命中了 ${matched.length}/${keywords.length} 个关键点。遗漏了一些要点。`
  else if (rating === 2) feedback = `只命中了少数关键点（${matched.length}/${keywords.length}），建议复习相关笔记。`
  else feedback = `几乎没有命中关键点（${matched.length}/${keywords.length}），需要重新学习。`

  return {
    rating,
    feedback,
    matchedPoints: matched,
    missedPoints: missed,
    hitRate,
  }
}

/** 导出为兼容 AIJudgeResult 格式（便于 ReviewResult 存储） */
export function toJudgeResult(result: ScoreResult): AIJudgeResult {
  return {
    score: result.rating,
    feedback: result.feedback,
    matchedPoints: result.matchedPoints,
  }
}
