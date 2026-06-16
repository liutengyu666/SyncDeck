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

const GENERATE_SYSTEM_PROMPT = `你是一个优秀的出题助手。阅读以下笔记内容，生成一道用于复习的简答题。

要求：
- 题目应该考察对核心概念的理解，而非死记硬背
- 答案应该简洁、包含关键信息
- 标注出原文中支撑答案的关键句子（用于后续高亮）
- 从答案中提取 3-5 个核心关键词（用于本地匹配评分，每个关键词 2-5 个字/词）

你必须只返回 JSON，格式如下：
{"question": "问题文本", "answer": "答案文本", "keySentences": ["原文中的关键句1"], "keywords": ["关键词1", "关键词2", "关键词3"]}`

export async function generateQuestion(
  config: AIConfig,
  noteContent: string
): Promise<AIGenerateResult> {
  const raw = await callAI(config, GENERATE_SYSTEM_PROMPT, noteContent)
  const parsed = extractJSON(raw)

  return {
    question: parsed.question || '请概括这段笔记的核心内容',
    answer: parsed.answer || noteContent.slice(0, 200),
    keySentences: Array.isArray(parsed.keySentences) ? parsed.keySentences : [],
    keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [],
  }
}

// ===== AI 笔记摘要 =====

const SUMMARY_SYSTEM_PROMPT = `你是一个善于提炼重点的阅读助手。阅读以下笔记内容，生成一段简短的摘要（100-200字）。

要求：
- 抓住最核心的 2-4 个要点
- 用简洁的中文表达
- 不需要问候语和客套话
- 直接返回摘要文本，不用 JSON 格式`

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
