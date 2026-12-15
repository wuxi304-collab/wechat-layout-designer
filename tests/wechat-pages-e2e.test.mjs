import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

test("built Pages application: rich source import, final preview and clipboard export", { timeout: 120000 }, async () => {
  const root = path.resolve("dist-pages");
  const output = path.resolve("test-artifacts/wechat-pages");
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ssw-pages-chrome-"));
  const chromeBin = process.env.CHROME_BIN || ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => fs.existsSync(p));
  assert.ok(chromeBin, "Chrome is required");
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".json": "application/json" };
  const server = http.createServer((req, res) => {
    try {
      const requested = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const filename = path.resolve(root, "." + (requested === "/" ? "/index.html" : requested));
      if (!filename.startsWith(root + path.sep) || !fs.statSync(filename).isFile()) throw Error("not found");
      res.setHeader("Content-Type", types[path.extname(filename)] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      fs.createReadStream(filename).pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  let chrome, socket, chromeLog = "";
  const checks = [];
  const assertCheck = (name, value) => {
    checks.push({ name, passed: Boolean(value) });
    assert.ok(value, name);
  };
  const until = async (predicate, label, ms = 12000) => {
    const start = Date.now();
    let lastError;
    while (Date.now() - start < ms) {
      try { const result = await predicate(); if (result) return result; }
      catch (error) { lastError = error; }
      await sleep(150);
    }
    throw new Error("Timed out: " + label + (lastError ? " (" + lastError.message + ")" : ""));
  };
  try {
    assert.ok(fs.existsSync(path.join(root, "index.html")));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    chrome = spawn(chromeBin, ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
    chrome.stderr.on("data", chunk => { chromeLog = (chromeLog + chunk).slice(-30000); });
    const debugPort = await until(() => {
      const file = path.join(profile, "DevToolsActivePort");
      return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n")[0] : false;
    }, "Chrome debugging port");
    const target = await until(async () => {
      const tabs = await (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).json();
      return tabs.find(t => t.type === "page" && t.webSocketDebuggerUrl);
    }, "Chrome page target");
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, "open");
    let seq = 0;
    const pending = new Map();
    socket.addEventListener("message", event => {
      const msg = JSON.parse(event.data);
      if (!msg.id || !pending.has(msg.id)) return;
      const { resolve, reject, timer } = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    });
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 15000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const click = async selector => {
      await until(() => evaluate("Boolean(document.querySelector(" + JSON.stringify(selector) + "))"), selector);
      return evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
    };
    const screenshot = async filename => {
      const shot = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, filename), Buffer.from(shot.data, "base64"));
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    await cdp("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    await cdp("Page.navigate", { url: origin + "/" });
    await until(() => evaluate("Boolean(document.querySelector('.editorial-primary') || document.querySelector('.left-input-primary'))"), "built application loaded");
    await cdp("Page.bringToFront");
    const url = "https://m.mysteel.com/news/123";
    const title = "当所有钢厂都开始做316L，下一个过剩的会是谁？";
    const paragraphs = ["预计2026年中国316系不锈钢产量达到140.7万吨，同比增加16万吨，增幅12.9%。", "2026年预计产量", "140.7万吨", "同比增长", "12.9%", "数据来源：Mysteel；2025年产量根据公布增量倒算。", "乍一看，这是一个令人振奋的数字。", "一、需求驱动还是利润驱动？", "行业仍需观察。"];
    const html = "<h1>" + title + "</h1><p>主编：钢铁私塾 唐淼</p><p>" + paragraphs[0] + ' <a href="' + url + '">m.mysteel.com</a> +1</p><p>seaisi.org</p><p>+2</p>' + paragraphs.slice(1).map(p=>"<p>"+p+"</p>").join("");
    const plain = [title, "主编：钢铁私塾 唐淼", paragraphs[0]+" m.mysteel.com +1", "seaisi.org", "+2", ...paragraphs.slice(1)].join("\n\n");
    await evaluate("(document.querySelector('.editorial-primary') || document.querySelector('.left-input-primary')).click()");
    await until(() => evaluate("document.querySelector('.source-overlay')?.hidden === false"), "source editor open");
    await evaluate("(() => {const e=document.querySelector('textarea[aria-label=\"Markdown 原稿\"]');e.focus();e.select();const data=new DataTransfer();data.setData('text/html',"+JSON.stringify(html)+");data.setData('text/plain',"+JSON.stringify(plain)+");e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));})()");
    await until(() => evaluate("document.querySelector('textarea[aria-label=\"Markdown 原稿\"]').value.includes("+JSON.stringify(url)+")"), "manual rich paste keeps link");
    assertCheck("manual rich paste retains the actual URL without bold", true);
    await evaluate("navigator.clipboard.write([new ClipboardItem({'text/html':new Blob(["+JSON.stringify(html)+"],{type:'text/html'}),'text/plain':new Blob(["+JSON.stringify(plain)+"],{type:'text/plain'})})])");
    await click(".paste-action");
    await until(() => evaluate("document.querySelector('.source-overlay')?.hidden === true"), "one-click clipboard import");
    assertCheck("one-click rich import retains URL", await evaluate("document.querySelector('textarea[aria-label=\"Markdown 原稿\"]').value.includes("+JSON.stringify(url)+")"));
    await click(".mobile-dock button:last-child");
    await until(() => evaluate("Boolean(document.querySelector('.wechat-html-launch') && !document.querySelector('.wechat-html-launch').disabled)"), "delivery page enabled");
    assertCheck("actual build revision is shown", await evaluate("Boolean(document.querySelector('[data-build-version]')?.textContent.includes(document.querySelector('meta[name=\"ssw-build\"]').content.slice(0,7)))"));
    await screenshot("01-delivery-page.png");
    await click(".wechat-html-launch");
    await until(() => evaluate("Boolean(document.querySelector('iframe[title=\"交付正文预览\"]')?.srcdoc)"), "final preview generated");
    const exported = await evaluate("document.querySelector('iframe[title=\"交付正文预览\"]').srcdoc");
    fs.writeFileSync(path.join(output, "actual-app-export.html"), exported);
    const inspection = await evaluate("(() => {const doc=new DOMParser().parseFromString("+JSON.stringify(exported)+",'text/html');const refs=doc.querySelector('[aria-label=\"参考资料\"]');const links=Array.from(refs?.querySelectorAll('a[href]')||[]).map(a=>a.getAttribute('href'));const referenceText=refs?.textContent||'';refs?.remove();return {links,referenceText,body:doc.body.textContent,metric:Array.from(doc.querySelectorAll('p')).some(p=>p.textContent.trim()==='140.7万吨'&&p.style.fontSize==='28px')};})()");
    assertCheck("body does not contain scattered source labels", !/m\.mysteel\.com|seaisi\.org/.test(inspection.body));
    assertCheck("exact source URL moved into bibliography", inspection.links.includes(url));
    assertCheck("domain without URL retained, not invented", inspection.referenceText.includes("seaisi.org（原文链接待核）"));
    assertCheck("source captions and article prose preserved", inspection.body.includes(paragraphs[5]) && inspection.body.includes(paragraphs[6]) && inspection.body.includes(paragraphs[8]));
    assertCheck("source counters not leaked", !/\+1|\+2/.test(inspection.body + inspection.referenceText));
    assertCheck("metric styling preserved", inspection.metric);
    await screenshot("02-actual-app-preview.png");
    await click(".wechat-html-primary");
    await until(() => evaluate("document.querySelector('.wechat-html-feedback')?.textContent.includes('已写入')"), "actual app clipboard copy");
    const copied = await evaluate("(async()=>{const items=await navigator.clipboard.read();const item=items.find(i=>i.types.includes('text/html'));return item?{html:await (await item.getType('text/html')).text(),plain:item.types.includes('text/plain')?await (await item.getType('text/plain')).text():''}:null;})()");
    assertCheck("browser clipboard has both HTML and plain text", copied?.html && copied?.plain);
    fs.writeFileSync(path.join(output, "clipboard.html"), copied.html);
    fs.writeFileSync(path.join(output, "clipboard.txt"), copied.plain);
    const referenceOffset = copied.plain.indexOf("参考资料");
    assertCheck("clipboard reference appears only at article end", referenceOffset >= 0 && copied.plain.indexOf(url) > referenceOffset && !copied.plain.slice(0, referenceOffset).includes("m.mysteel.com"));
    assertCheck("HTML clipboard preserves source and metric", copied.html.includes(url) && copied.html.includes("140.7万吨"));
    await screenshot("03-clipboard-confirmed.png");
  } finally {
    fs.writeFileSync(path.join(output, "checks.json"), JSON.stringify(checks, null, 2));
    fs.writeFileSync(path.join(output, "chrome.log"), chromeLog);
    socket?.close();
    if (chrome) { chrome.kill("SIGTERM"); await Promise.race([once(chrome, "exit").catch(()=>{}), sleep(2000)]); }
    await new Promise(resolve => server.close(resolve));
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
});
