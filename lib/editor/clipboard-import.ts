import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

function createConverter() {
  const turndown = new TurndownService({
    headingStyle: "atx",
    bulletListMarker: "-",
    strongDelimiter: "**",
    emDelimiter: "*",
  });
  turndown.use(gfm);
  turndown.addRule("removeClipboardChrome", {
    filter: (node) => ["script", "style", "button", "nav", "iframe", "noscript", "svg"].includes(node.nodeName.toLowerCase()),
    replacement: () => "",
  });
  turndown.addRule("styledBold", {
    filter: (node) => node.nodeName === "SPAN" && /font-weight\s*:\s*(?:bold|[6-9]00)\b/i.test((node as HTMLElement).getAttribute("style") ?? ""),
    replacement: (content) => `**${content}**`,
  });
  // Preserve only URLs that the article renderer can safely represent.
  turndown.addRule("safeClipboardLink", {
    filter: "a",
    replacement: (content, node) => {
      const href = (node as HTMLElement).getAttribute("href")?.trim() ?? "";
      try {
        const url = new URL(href);
        if (!["https:", "http:"].includes(url.protocol) || !content.trim()) return content;
        return `[${content}](${url.href.replace(/\(/g, "%28").replace(/\)/g, "%29")})`;
      } catch { return content; }
    },
  });
  return turndown;
}

function readableText(markdown: string) {
  return markdown
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/(^|\n)\s*(?:#{1,6}\s+|>\s*|[-+*]\s+|\d+[.)]\s+)/g, "$1")
    .replace(/\\([\\`*_[\]{}()#+\-.!>])/g, "$1")
    .replace(/[*_~`\s]/g, "")
    .normalize("NFC");
}

/** Prefer richer clipboard data only when visible content matches. Source links
 * are useful even when an article has no bold or other emphasis. */
export function markdownFromRichClipboard(html: string, plainText: string) {
  if (!html || html.length > 2_000_000 || /\*\*[^*\n]+\*\*/.test(plainText)) return null;
  if (!/<(?:strong|b|a)\b|font-weight\s*:\s*(?:bold|[6-9]00)\b/i.test(html)) return null;
  const markdown = createConverter().turndown(html).trim();
  if (!/\*\*[^*\n]+\*\*/.test(markdown) && !/\[[^\]\n]+\]\(https?:\/\/[^)]+\)/i.test(markdown)) return null;
  if (readableText(markdown) !== readableText(plainText)) return null;
  return markdown;
}
