/**
 * dsh-net-slang —— 让 agent 听懂中文网络用语。
 *
 * 两半：
 *   1. 系统提示里的一段约定（解读规则 + 高频词速查），对每个 agent 生效；
 *   2. 可选的 slang_lookup 工具，把完整词库放到按需查询后面。
 *
 * config 全部来自 cordis.patch.yml 的 config 行，缺省值在这里兜底，
 * 所以删掉 patch 里任意一个字段也不会让插件启动失败。
 */

import { buildDictionary, normalize, pickCallbacks, pickInline } from './lib/dictionary.mjs'
import { buildSectionText } from './lib/prompt.mjs'
import { makeLookupTool } from './lib/tools.mjs'

export const name = 'net-slang'
export const inject = ['systemPrompt']

const DEFAULT_INLINE = 60
const DEFAULT_CALLBACKS = 40
const DEFAULT_ORDER = 120
const TOOL_NAME = 'slang_lookup'

function pickBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function pickInteger(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.floor(number)))
}

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** 自定义词条：支持 "词=释义" 字符串，也支持完整对象。 */
function normalizeExtraTerms(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const item of raw) {
    if (typeof item === 'string') {
      const at = item.indexOf('=')
      if (at <= 0) continue
      const term = item.slice(0, at).trim()
      const meaning = item.slice(at + 1).trim()
      if (!term || !meaning) continue
      out.push({
        term,
        aliases: [],
        kind: 'extra',
        kindLabel: '自定义',
        meaning,
      })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const term = text(item.term)
    if (!term) continue
    out.push({
      term,
      aliases: Array.isArray(item.aliases) ? item.aliases.map(String).map((s) => s.trim()).filter(Boolean) : [],
      kind: 'extra',
      kindLabel: '自定义',
      meaning: text(item.meaning) ?? '（自定义词条，没有填释义；按用户平时的用法理解）',
      usage: text(item.usage),
      example: text(item.example),
      warn: text(item.warn),
    })
  }
  return out
}

function normalizeConfig(raw) {
  const config = raw && typeof raw === 'object' ? raw : {}
  return {
    enabled: pickBoolean(config.enabled, true),
    inlineTerms: pickInteger(config.inlineTerms, DEFAULT_INLINE, 0, 200),
    callbackTerms: pickInteger(config.callbackTerms, DEFAULT_CALLBACKS, 0, 200),
    lookupTool: pickBoolean(config.lookupTool, true),
    order: pickInteger(config.order, DEFAULT_ORDER, -1000, 100000),
    extraTerms: normalizeExtraTerms(config.extraTerms),
  }
}

/** 把自定义词条插到词典最前面：它们优先级最高，也一定进内联词表。 */
function withExtraTerms(dictionary, extraTerms) {
  for (let i = extraTerms.length - 1; i >= 0; i -= 1) {
    const entry = extraTerms[i]
    dictionary.entries.unshift(entry)
    for (const form of [entry.term, ...entry.aliases]) {
      const key = normalize(form)
      if (!key) continue
      const bucket = dictionary.byKey.get(key)
      if (bucket) {
        if (!bucket.includes(entry)) bucket.unshift(entry)
      } else {
        dictionary.byKey.set(key, [entry])
      }
    }
  }
  return dictionary
}

export async function apply(ctx, config = {}) {
  const settings = normalizeConfig(config)
  if (!settings.enabled) {
    ctx.logger?.info?.('[net-slang] 已禁用（config.enabled = false），不注入任何提示词。')
    return
  }

  const dictionary = withExtraTerms(buildDictionary(), settings.extraTerms)
  const stats = dictionary.stats()

  const extraInline = settings.extraTerms.slice(0, settings.inlineTerms)
  const remaining = Math.max(0, settings.inlineTerms - extraInline.length)
  const inline = [...extraInline, ...pickInline(dictionary, remaining)]
  const callbacks = pickCallbacks(dictionary, settings.callbackTerms)

  const sectionText = buildSectionText({
    inline,
    hasTool: settings.lookupTool,
    total: stats.total,
    extra: settings.extraTerms.length,
    callbacks,
  })

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'net-slang',
    order: settings.order,
    text: sectionText,
  }))

  if (!settings.lookupTool) return

  // await：让 apply 返回时工具已经在表里，安装结果和验证看到的是同一个状态。
  await ctx.inject(['tools'], (scope) => {
    if (typeof scope.tools?.register !== 'function') return
    if (typeof scope.tools.get === 'function' && scope.tools.get(TOOL_NAME)) {
      ctx.logger?.warn?.(`[net-slang] 已存在同名工具 ${TOOL_NAME}，跳过注册。`)
      return
    }
    scope.effect(() => scope.tools.register(makeLookupTool({ dictionary })))
  })
}
