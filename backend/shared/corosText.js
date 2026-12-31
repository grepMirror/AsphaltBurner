/** COROS MCP sometimes double-encodes text content as a JSON string literal (`"line1\\nline2"`). */
export function unwrapMcpText(text) {
  const trimmed = text.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const inner = JSON.parse(trimmed)
      if (typeof inner === 'string') return inner
    } catch {
      /* keep raw text */
    }
  }
  return text
}

/** The FIT download addresses in the answer of `queryActivityFitFileDownloadUrls`. */
export function parseFitUrls(rawText) {
  const text = unwrapMcpText(rawText)
  const urls = new Set()
  for (const match of text.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    const url = match[0].replace(/[),.;]+$/, '')
    if (/coros\.com/i.test(url)) urls.add(url)
  }
  try {
    const jsonMatch = /\{[\s\S]*\}|\[[\s\S]*\]/.exec(text)
    if (jsonMatch) {
      const walk = (value) => {
        if (typeof value === 'string' && /^https:\/\//.test(value) && /coros\.com/i.test(value)) urls.add(value)
        else if (Array.isArray(value)) value.forEach(walk)
        else if (value && typeof value === 'object') Object.values(value).forEach(walk)
      }
      walk(JSON.parse(jsonMatch[0]))
    }
  } catch {
    /* ignore */
  }
  return [...urls]
}
