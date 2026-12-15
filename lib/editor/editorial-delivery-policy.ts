/** Narrow, reversible display normalization for copied editorial prose. Raw drafts remain unchanged. */
const copiedDomainCounter = /(^|[\s\u3000])((?:[a-z0-9-]+\.)+(?:com|cn|org|net|edu|gov|io)(?:\.[a-z]{2})?)[ \u00a0]+\+[ \u00a0]*\d{1,3}(?=$|[\s。；，、！？])/gi;

export function hasCopiedCitationCounter(text: string): boolean {
  return new RegExp(copiedDomainCounter.source, copiedDomainCounter.flags).test(text);
}

export function normalizeCopiedCitationCounter(text: string): string {
  return text.replace(copiedDomainCounter, (_match, prefix: string, domain: string) =>
    prefix + "（来源域名：" + domain + "，原文链接待核）");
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
