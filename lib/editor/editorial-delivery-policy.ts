/** Narrow, reversible display normalization for copied editorial prose. Raw drafts remain unchanged. */
// Match only a domain followed by a copy-generated count, not ordinary +1 arithmetic.
const domain = String.raw`(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|org|net|edu|gov|io|info|biz|news|steel|site|online|tech|world|[a-z]{2})(?:\.[a-z]{2})?`;
const counter = String.raw`[ \t\u00a0\u202f\u3000\u200b]*(?:\\?[+＋])[ \t\u00a0\u202f\u3000\u200b]*\d{1,3}(?=$|[\s。；，、！？)\]）])`;
const visiblePattern = () => new RegExp("("+domain+")("+counter+")", "gi");
const markdownPattern = () => new RegExp("(\\["+domain+"\\]\\(https?:\\/\\/[^\\n)]+\\)|\\*\\*"+domain+"\\*\\*|"+domain+")("+counter+")", "gi");

export function hasCopiedCitationCounter(text: string): boolean {
  return markdownPattern().test(text) || visiblePattern().test(text);
}

export function normalizeCopiedCitationCounter(text: string): string {
  // Keep the source and its hyperlink, remove only the UI counter.
  return text.replace(markdownPattern(), (_match, source: string) => source);
}

export function copiedCitationCounterRanges(text: string): { start: number; end: number }[] {
  return Array.from(text.matchAll(visiblePattern()), (match) => ({
    start: (match.index ?? 0) + match[1].length,
    end: (match.index ?? 0) + match[0].length,
  }));
}

export function isMetricLabel(text: string): boolean {
  return text.length <= 32 && !/[。！？；：]$/.test(text) &&
    /(?:产量|产能|销量|需求量|库存|增幅|增速|增长|下降|同比|环比|价格|利润|占比|交付量|出口量|进口量|新增量|增加量|增长率|利用率|市场份额)$/.test(text.trim());
}

export function isRepeatedByline(line: string, author: string): boolean {
  const normalize = (value: string) => value.replace(/^(?:主编|作者)\s*[：:]\s*/, "").replace(/\s+/g, "");
  return Boolean(author.trim()) && normalize(line.trim()) === normalize(author.trim());
}

export function isEditorialHeading(line: string): boolean {
  return line.length <= 72 && /^[一二三四五六七八九十百]+[、．.]\s*\S/.test(line)
    && !/[。；]$/.test(line);
}

export function isStandaloneMetric(line: string): boolean {
  return /^(?:[+−-]?\d[\d,]*(?:\.\d+)?\s*(?:万?吨|万吨|亿吨|亿元|万元|元\/吨|%|％|倍|kg|mm|t))$/i.test(line.trim());
}

/** A copied source badge is not a bibliographic citation. Only recognize standalone
 * domains or trailing badges after a sentence, never ordinary domains in prose. */
export function findCopiedSourceSuffix(text: string): { start: number; end: number; domain: string; hasCounter: boolean } | null {
  const pattern = new RegExp("(^|[\\s。！？；])("+domain+")("+counter+")?[\\s\\u200b]*$", "i");
  const match = pattern.exec(text);
  if (!match) return null;
  const start = match.index + match[1].length;
  const before = text.slice(0, start).trim();
  if (!match[3] && before && !/[。！？；]$/.test(before)) return null;
  if (before && /https?:\/\/$/i.test(before)) return null;
  return { start, end: text.length, domain: match[2].toLowerCase(), hasCounter: Boolean(match[3]) };
}

export function isCopiedCounterOnly(text: string): boolean {
  return /^[\s\u200b]*\\?[+＋][\s\u200b]*\d{1,3}[\s\u200b]*$/.test(text);
}

/** Prefer explicit copy badges, even inside a paragraph. Otherwise use the
 * conservative standalone/trailing-domain heuristic. */
export function findCopiedSourceBadge(text: string): { start: number; end: number; domain: string; hasCounter: boolean } | null {
  const matches = Array.from(text.matchAll(new RegExp("(^|[\\s。！？；，、])("+domain+")("+counter+")", "gi")));
  const match = matches.at(-1);
  if (!match) return findCopiedSourceSuffix(text);
  return { start: (match.index ?? 0) + match[1].length, end: (match.index ?? 0) + match[0].length, domain: match[2].toLowerCase(), hasCounter: true };
}
