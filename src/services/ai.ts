import type { AIJudgeResult, AIGenerateResult } from '@/types'

interface AIConfig {
  apiKey: string
  baseUrl: string
  model: string
}

/**
 * AI 服务 —— 纯前端直调大模型 API
 *
 * Phase 3 实现，Phase 1/2 使用占位实现和硬编码数据。
 */

// ===== 通用 API 调用 =====

async function callAI(
  config: AIConfig,
  systemPrompt: string,
  userPrompt: string,
  retries = 2
): Promise<string> {
  let lastError: Error | null = null

  for (let i = 0; i <= retries; i++) {
    try {
      const response = await fetch(`${config.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 2000,
        }),
      })

      if (!response.ok) {
        throw new Error(`AI API Error: ${response.status} ${response.statusText}`)
      }

      const data = await response.json()
      return data.choices?.[0]?.message?.content || ''
    } catch (e) {
      lastError = e as Error
      if (i < retries) {
        // 指数退避
        await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, i)))
      }
    }
  }

  throw lastError || new Error('AI API call failed after retries')
}

// ===== JSON 正则兜底 =====

function extractJSON(text: string): any {
  // 尝试直接解析
  try {
    return JSON.parse(text)
  } catch {
    // fallthrough
  }

  // 尝试从 markdown 代码块中提取
  const codeBlock = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/)
  if (codeBlock) {
    try {
      return JSON.parse(codeBlock[1].trim())
    } catch {
      // fallthrough
    }
  }

  // 尝试找到第一个 { 和最后一个 }
  const braces = text.match(/\{[\s\S]*\}/)
  if (braces) {
    try {
      return JSON.parse(braces[0])
    } catch {
      // fallthrough
    }
  }

  throw new Error('Failed to extract JSON from AI response')
}

// ===== 判分 =====

const JUDGE_SYSTEM_PROMPT = `你是一个严格的复习评分助手。根据用户的答案与标准答案的匹配程度，给出 1-5 分的评分。

评分标准：
- 1 分：完全错误或未作答
- 2 分：只有少部分相关
- 3 分：基本正确但遗漏关键点
- 4 分：大部分正确
- 5 分：完全正确，覆盖所有关键点

你必须只返回 JSON，格式如下：
{"score": 3, "feedback": "答案抓住了核心概念但遗漏了 XX 细节", "matchedPoints": ["关键点1"]}`

export async function judgeAnswer(
  config: AIConfig,
  question: string,
  userAnswer: string,
  referenceAnswer: string
): Promise<AIJudgeResult> {
  const userPrompt = `问题：${question}\n\n参考答案：${referenceAnswer}\n\n用户答案：${userAnswer}`

  const raw = await callAI(config, JUDGE_SYSTEM_PROMPT, userPrompt)
  const parsed = extractJSON(raw)

  return {
    score: Math.max(1, Math.min(5, Math.round(parsed.score || 3))) as 1 | 2 | 3 | 4 | 5,
    feedback: parsed.feedback || '评分完成',
    matchedPoints: Array.isArray(parsed.matchedPoints) ? parsed.matchedPoints : [],
  }
}

// ===== 出题 =====

const GENERATE_SYSTEM_PROMPT = `你是一个闪卡出题专家。我将给你一段从笔记中截取的片段（可能是一个子章节或段落）。
请根据这段文本，生成【1道】最能考察这段核心内容的简答题。

核心规则：
1. 题目和答案必须完全来源于给定文本，严禁编造、推测或引入外部信息
2. 答案必须能在原文中找到依据，控制在 150 字以内
3. 如果这段文本全是目录、引用、废话、或没有明确的知识点，请将 question 返回为 null
4. 题目考察对概念的理解，而非死记硬背

只返回 JSON：
- 有考点时：{"q": "问题", "a": "答案"}
- 无考点时：{"q": null, "a": ""}`

export async function generateQuestion(
  config: AIConfig,
  noteContent: string
): Promise<AIGenerateResult> {
  const raw = await callAI(config, GENERATE_SYSTEM_PROMPT, noteContent)
  const parsed = extractJSON(raw)

  // question 为 null 表示 AI 判定此 chunk 无考点，调用方应静默丢弃
  if (parsed.q === null || parsed.q === undefined) {
    return {
      question: null as any,
      answer: '',
      keySentences: [],
      keywords: [],
    }
  }

  // 本地提取关键词，不再消耗 AI Token
  const rawAnswer = parsed.a || noteContent.slice(0, 200)
  const { tokenize } = await import('./scorer')
  const keywords = tokenize(rawAnswer)
    .filter((k: string) => k.length >= 2)
    .slice(0, 5)

  return {
    question: parsed.q || '请概括这段内容',
    answer: rawAnswer,
    keySentences: [],
    keywords,
  }
}

// ===== AI 笔记摘要 =====

const SUMMARY_SYSTEM_PROMPT = `你是一个阅读助手。请用 2-4 个要点总结以下笔记的核心内容（总计 100-200 字）。

规则：
1. 只提取笔记中的核心观点，不添加笔记中没有的信息
2. 语言简洁，不要客套话
3. 以 bullet list 格式输出`

/**
 * 生成笔记的 AI 摘要
 *
 * 失败时返回 null，调用方自行降级处理。
 */
export async function generateSummary(
  config: AIConfig,
  noteContent: string
): Promise<string | null> {
  try {
    const raw = await callAI(config, SUMMARY_SYSTEM_PROMPT, noteContent)
    // 清理可能的多余空白和换行
    const cleaned = raw.trim().replace(/\n{3,}/g, '\n\n')
    return cleaned || null
  } catch (e) {
    console.warn('[AI] 生成摘要失败', e)
    return null
  }
}
