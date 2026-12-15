import { copiedCitationCounterRanges, isMetricLabel, isRepeatedByline, isStandaloneMetric } from "./editorial-delivery-policy";
import { applyWechatTimelineTextSafety, findWechatFlowLayoutRisks, findWechatTimelineTextRisks, inlineWechatSafeStyles } from "./wechat-adapter";

type DeliverySettings = {
  title: string;
  author: string;
  ink: string;
  accent: string;
  bodyFont: string;
  uiFont: string;
  fontSize: number;
  lineHeight: number;
  warnings: string[];
};

export type WechatDelivery = {
  title: string;
  html: string;
  plainText: string;
  document: string;
  warnings: string[];
};

const blockTags = new Set(["ARTICLE", "ASIDE", "BLOCKQUOTE", "DIV", "FIGCAPTION", "FIGURE", "FOOTER", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "OL", "P", "PRE", "SECTION", "TABLE", "UL"]);

export function readWechatPlainText(root: Node): string {
  const parts: string[] = [];
  let gap = 0;
  function append(text: string) {
    if (!text) return;
    if (parts.length && gap) parts.push("\n".repeat(gap));
    gap = 0;
    parts.push(text);
  }
  function visit(node: Node, marker = "") {
    if (node.nodeType === 3) { append(node.textContent ?? ""); return; }
    if (node.nodeType !== 1) return;
    const element = node as Element;
    const tag = element.tagName;
    if (tag === "BR") { gap++; return; }
    if (tag === "IMG") { append(element.getAttribute("alt") ?? ""); return; }
    const boundary = tag === "LI" || tag === "TR" ? 1 : blockTags.has(tag) ? 2 : 0;
    gap = Math.max(gap, boundary);
    if (marker) append(marker);
    if (tag === "PRE") append(element.textContent ?? "");
    else if (tag === "TR") Array.from(element.children).forEach((cell, index) => { if (index) append("\t"); visit(cell); });
    else if (tag === "OL" || tag === "UL") {
      const list = element as HTMLElement;
      const hasMarkers = list.style.listStyleType !== "none";
      let position = Number(list.getAttribute("start") ?? 1);
      list.childNodes.forEach((child) => {
        const isItem = child.nodeType === 1 && (child as Element).tagName === "LI";
        visit(child, hasMarkers && isItem ? tag === "OL" ? position + ". " : "• " : "");
        if (isItem) position++;
      });
    } else element.childNodes.forEach((child) => visit(child));
    gap = Math.max(gap, boundary);
  }
  visit(root);
  return parts.join("");
}

export function createWechatReviewDocument(title: string, fragment: string) {
  const safeTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${safeTitle}</title>
</head>
<body style="box-sizing:border-box;max-width:720px;margin:0 auto;padding:20px 16px;overflow-wrap:anywhere;background:#fff">
${fragment}
</body>
</html>`;
}

// Final DOM pass also covers split spans, rich hyperlinks and escaped Markdown.
function stripCopiedCitationCounters(root: HTMLElement): number {
  let removed = 0;
  root.querySelectorAll<HTMLElement>("p,li,figcaption,h2,h3").forEach((block) => {
    if (block.closest("pre,code") || block.querySelector("p,li,code")) return;
    const walker = block.ownerDocument.createTreeWalker(block, 4);
    const nodes: Text[] = [];
    let next: Node | null;
    while ((next = walker.nextNode())) nodes.push(next as Text);
    const text = nodes.map((node) => node.data).join("");
    for (const match of copiedCitationCounterRanges(text).reverse()) {
      let offset = 0;
      let start: { node: Text; offset: number } | undefined;
      let end: { node: Text; offset: number } | undefined;
      for (const node of nodes) {
        const limit = offset + node.data.length;
        if (!start && match.start >= offset && match.start <= limit) start = { node, offset: match.start - offset };
        if (!end && match.end >= offset && match.end <= limit) end = { node, offset: match.end - offset };
        offset = limit;
      }
      if (!start || !end) continue;
      const range = block.ownerDocument.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      range.deleteContents();
      removed++;
    }
  });
  return removed;
}

// Input is the article rendered from our Markdown AST, never arbitrary user HTML.
export function prepareWechatDelivery(source: HTMLElement, settings: DeliverySettings): WechatDelivery {
  const temporaryClasses = ["wechat-dark-preview", "focus-active"].filter((name) => source.classList.contains(name));
  const clone = source.cloneNode(true) as HTMLElement;
  try {
    source.classList.remove(...temporaryClasses);
    inlineWechatSafeStyles(source, clone);
  } finally {
    source.classList.add(...temporaryClasses);
  }

  const body = clone.querySelector<HTMLElement>("[data-copy-body]");
  const footer = clone.querySelector<HTMLElement>("[data-copy-footer]");
  if (!body) throw new Error("正文暂时无法导出，请重试");
  const exportRoot = source.ownerDocument.createElement("section");
  exportRoot.lang = "zh-CN";
  const flowStyles = `display:block;width:100%;max-width:100%;margin:0;padding:0;color:${settings.ink};background:#fff;box-sizing:border-box;font-family:${settings.bodyFont};font-size:${settings.fontSize}px;line-height:${settings.lineHeight};word-break:normal;overflow-wrap:anywhere;`;
  exportRoot.style.cssText = flowStyles;
  // 标题、作者由微信独立字段填写；正文不再自动追加同一署名。
  const firstBodyChild = body.firstElementChild;
  if (firstBodyChild?.tagName === "P" && isRepeatedByline(firstBodyChild.textContent ?? "", settings.author)) firstBodyChild.remove();
  body.style.cssText = flowStyles;
  exportRoot.append(body);
  // 核心语义在交付 HTML 内直接声明，不依赖预览容器、外部样式或主题选择壳。
  const removedCounters = stripCopiedCitationCounters(body);
  const children = Array.from(body.children);
  children.forEach((child, index) => {
    if (child.tagName !== "P") return;
    const p = child as HTMLElement;
    const content = p.textContent?.trim() ?? "";
    p.style.setProperty("margin", "0 0 12px");
    p.style.setProperty("line-height", String(settings.lineHeight));
    if (isStandaloneMetric(content)) {
      p.style.setProperty("font-size", "28px");
      p.style.setProperty("font-weight", "700");
      p.style.setProperty("color", settings.accent);
      p.style.setProperty("line-height", "1.25");
      p.style.setProperty("margin", "0 0 14px");
      const label = children[index - 1] as HTMLElement | undefined;
      if (label?.tagName === "P" && isMetricLabel(label.textContent?.trim() ?? "")) {
        label.style.setProperty("font-size", "13px");
        label.style.setProperty("font-weight", "500");
        label.style.setProperty("color", "#68737c");
        label.style.setProperty("line-height", "1.4");
        label.style.setProperty("margin", "10px 0 3px");
        p.style.setProperty("margin", "0 0 12px");
      }
    } else if (/^(?:数据来源|资料来源|图片来源|来源)\s*[：:]/.test(content)) {
      p.style.setProperty("font-size", "13px");
      p.style.setProperty("color", "#68737c");
    }
  });
  body.querySelectorAll<HTMLElement>("h2,h3").forEach((heading) => {
    heading.style.setProperty("font-size", heading.tagName === "H2" ? "20px" : "18px");
    heading.style.setProperty("font-weight", "700");
    heading.style.setProperty("color", settings.ink);
    heading.style.setProperty("line-height", "1.5");
    heading.style.setProperty("margin", "18px 0 10px");
  });
  if (footer) exportRoot.append(footer);
  exportRoot.querySelectorAll("[data-copy-exclude]").forEach((node) => node.remove());
  exportRoot.querySelectorAll("[data-copy-body],[data-copy-footer]").forEach((node) => {
    node.removeAttribute("data-copy-body");
    node.removeAttribute("data-copy-footer");
  });

  exportRoot.querySelectorAll<HTMLElement>("th,td,pre,pre code").forEach((node) => {
    node.style.setProperty("overflow-wrap", "anywhere");
    if (node.closest("pre")) node.style.setProperty("white-space", "pre-wrap");
  });
  applyWechatTimelineTextSafety(exportRoot);
  const flowRisks = findWechatFlowLayoutRisks(exportRoot);
  if (flowRisks.length) throw new Error(`发现 ${flowRisks.length} 处固定正文尺寸，可能造成文字重叠，已停止交付`);
  const timelineTextRisks = findWechatTimelineTextRisks(exportRoot);
  if (timelineTextRisks.length) throw new Error(`发现 ${timelineTextRisks.length} 处行内缩放风险，已停止交付`);

  const warnings = [...settings.warnings];
  if (removedCounters) warnings.push("已移除复制界面的引用计数；保留来源域名和现有链接，请核实原始报道。");
  const brokenImages = Array.from(source.querySelectorAll<HTMLImageElement>("[data-copy-body] img"))
    .filter((image) => image.complete && !image.naturalWidth).length;
  if (brokenImages) warnings.push(`${brokenImages} 张图片在当前预览中加载失败，请检查原图地址`);
  if (exportRoot.querySelector('a[href^="http:"] , a[href^="https:"]')) warnings.push("外部链接能否点击，以公众号草稿预览为准");
  const html = exportRoot.outerHTML;
  return { title: settings.title, html, plainText: readWechatPlainText(exportRoot), document: createWechatReviewDocument(settings.title, html), warnings: [...new Set(warnings)] };
}

export function downloadWechatDelivery(delivery: WechatDelivery, filename: string, host?: HTMLElement | null) {
  const url = URL.createObjectURL(new Blob([delivery.document], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  try { (host ?? document.body).append(link); link.click(); }
  finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
