/**
 * slang_lookup 工具。
 *
 * 词库全量有几百条，塞进系统提示会浪费每一步的 token，
 * 所以完整词库放在这个工具后面：系统提示只给高频词，剩下的按需查。
 */

import { lookup, scan, shape } from './dictionary.mjs'

const MAX_LIMIT = 24
const MIN_LIMIT = 1

export function makeLookupTool({ dictionary, defaultLimit = 8 }) {
  const stats = dictionary.stats()

  return {
    name: 'slang_lookup',
    description:
      '查中文网络用语：字母缩写、谐音与方言、梗与吐槽、职场黑话、游戏与二次元用语。'
      + '返回释义、用法、例句、容易误解的地方。'
      + '有固定下半句的梗会返回 answer——他说上半句时你该接的那句。',

    parameters: {
      type: 'object',
      properties: {
        term: {
          type: 'string',
          description: '要查的词。也可以是一整句话，这时配合 mode="scan" 从里面扫出认识的词。',
        },
        mode: {
          type: 'string',
          enum: ['term', 'scan'],
          description: 'term 查单个词（默认）；scan 在一段话里找出词库认识的词。',
        },
        limit: {
          type: 'integer',
          description: '最多返回几条，' + MIN_LIMIT + '–' + MAX_LIMIT + '，默认 ' + defaultLimit + '。',
        },
      },
      required: ['term'],
      additionalProperties: false,
    },

    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },

    execute: async (args) => {
      const input = args && typeof args === 'object' ? args : {}
      const term = typeof input.term === 'string' ? input.term : ''
      if (!term.trim()) throw new Error('term 不能为空：给一个词，或者一句包含网络用语的话。')

      const rawLimit = Number(input.limit)
      const limit = Number.isFinite(rawLimit)
        ? Math.max(MIN_LIMIT, Math.min(MAX_LIMIT, Math.floor(rawLimit)))
        : defaultLimit

      const mode = input.mode === 'scan' ? 'scan' : 'term'

      if (mode === 'scan') {
        const hits = scan(dictionary, term, limit)
        const hints = hits.length
          ? []
          : ['这段里没有词库收录的词。按语气判断它在表达什么，不要因为查不到就停下来追问。']
        return {
          query: term,
          mode,
          matches: hits.map(shape),
          hints,
          library: stats.total,
        }
      }

      const result = lookup(dictionary, term, limit)

      // 顺序有讲究：精确命中 → 原文里真出现过的词（scan）→ 靠字面猜的近似词（lookup.related）。
      // 整句扔进 term 模式时，scan 才是真正有用的那一步；related 只是兜底。
      const matches = []
      for (const entry of result.exact) matches.push(entry)
      for (const entry of scan(dictionary, term, limit)) {
        if (!matches.includes(entry)) matches.push(entry)
      }
      for (const entry of result.related) {
        if (!matches.includes(entry)) matches.push(entry)
      }

      return {
        query: result.query,
        mode,
        matches: matches.slice(0, Math.max(limit, 6)).map(shape),
        hints: result.hints,
        library: result.total,
      }
    },
  }
}
