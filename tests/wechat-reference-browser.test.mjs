import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import ts from "typescript";

test("real Chromium: WeChat export relocates source badges and retains content", () => {
  const modules = {};
  for (const [name, file] of Object.entries({
    "editorial-delivery-policy": "lib/editor/editorial-delivery-policy.ts",
    "wechat-flow-policy": "lib/editor/wechat-flow-policy.js",
    "wechat-adapter": "lib/editor/wechat-adapter.ts",
    "wechat-export": "lib/editor/wechat-export.ts",
  })) {
    modules[name] = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, allowJs: true },
    }).outputText;
  }
  const script = function (modules) {
    const cache = {};
    function load(id) {
      const name = id.split("/").at(-1);
      if (cache[name]) return cache[name].exports;
      const mod = { exports: {} };
      cache[name] = mod;
      new Function("module", "exports", "require", modules[name])(mod, mod.exports, load);
      return mod.exports;
    }
    const { prepareWechatDelivery } = load("wechat-export");
    const source = document.getElementById("source");
    const original = source.innerHTML;
    try {
      const result = prepareWechatDelivery(source, {
        title: "316L测试稿", author: "钢铁私塾 唐淼", ink: "#193B58", accent: "#AD3636",
        bodyFont: "sans-serif", uiFont: "sans-serif", fontSize: 16, lineHeight: 1.8, warnings: [],
      });
      const preview = document.getElementById("preview");
      preview.innerHTML = result.html;
      const refs = preview.querySelector('[aria-label="参考资料"]');
      const text = preview.textContent;
      const main = preview.cloneNode(true);
      main.querySelector('[aria-label="参考资料"]')?.remove();
      const checks = [
        ["reference section exists", !!refs],
        ["body source badges gone", !/m\.mysteel\.com|seaisi\.org|example\.net/.test(main.textContent)],
        ["known URLs retained individually", ["https://m.mysteel.com/news/123","https://m.mysteel.com/news/456"].every(url => Array.from(refs?.querySelectorAll("a") ?? []).some(a => a.href === url))],
        ["known URLs retained in plain text", result.plainText.includes("https://m.mysteel.com/news/123")],
        ["bare domain retained at end", refs?.textContent.includes("seaisi.org") && refs?.textContent.includes("example.net")],
        ["duplicate URL removed", Array.from(refs?.querySelectorAll("a") ?? []).filter(a => a.href === "https://m.mysteel.com/news/123").length === 1],
        ["body text preserved", main.textContent.includes("增幅12.9%。") && main.textContent.includes("后续仍需观察。")],
        ["source caption preserved", main.textContent.includes("数据来源：Mysteel")],
        ["ordinary domain prose preserved", main.textContent.includes("请访问 example.com")],
        ["arithmetic preserved", main.textContent.includes("增长 +1 吨")],
        ["source original unchanged", source.innerHTML === original],
        ["reference before brand footer", text.indexOf("参考资料") < text.indexOf("我们不贩卖焦虑")],
        ["counter not leaked", !/\+2|＋3/.test(text)],
        ["metric emphasis preserved", Array.from(preview.querySelectorAll("p")).some(p => p.textContent === "140.7万吨" && p.style.fontSize === "28px")],
      ];
      document.body.dataset.result = checks.every(c => c[1]) ? "PASS" : "FAIL";
      document.getElementById("status").textContent = checks.map(c => (c[1] ? "PASS " : "FAIL ") + c[0]).join("\n");
    } catch (error) {
      document.body.dataset.result = "FAIL";
      document.getElementById("status").textContent = String(error?.stack || error);
    }
  };
  const dir = path.resolve("test-artifacts/wechat-reference");
  fs.mkdirSync(dir, { recursive: true });
  const fixture = '<article id="source"><div data-copy-body><div class="selectable-block"><p>增幅12.9%。 <a href="https://m.mysteel.com/news/123">m.mysteel.com</a><span> +2</span> 后续仍需观察。</p></div><div class="selectable-block"><p><a href="https://m.mysteel.com/news/456">m.mysteel.com</a> ＋3</p></div><div class="selectable-block"><p><a href="https://m.mysteel.com/news/123">m.mysteel.com</a> +2</p></div><div class="selectable-block"><p>seaisi.org</p></div><div class="selectable-block"><p>+2</p></div><div class="selectable-block"><blockquote><p>产业观察。 example.net +2</p></blockquote></div><div class="selectable-block"><p>请访问 example.com</p></div><div class="selectable-block"><p>增长 +1 吨</p></div><div class="selectable-block"><p>2026年预计产量</p></div><div class="selectable-block"><p>140.7万吨</p></div><div class="selectable-block"><p>数据来源：Mysteel</p></div></div><footer data-copy-footer><p>我们不贩卖焦虑</p></footer></article>';
  const body = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{font:16px/1.8 sans-serif;padding:20px;max-width:420px;margin:auto;color:#193b58}#source{position:absolute;left:-10000px;width:375px}pre{font:11px/1.4 monospace;white-space:pre-wrap;border-top:1px solid #ccc;padding-top:10px}</style><body>'+fixture+'<h1>微信正文导出实测</h1><div id="preview"></div><pre id="status"></pre><script>(' + script.toString() + ')(' + JSON.stringify(modules).replace(/<\/script/gi,"<\\/script") + ')</script></body></html>';
  const file = path.join(dir, "browser-test.html");
  fs.writeFileSync(file, body);
  const chrome = process.env.CHROME_BIN || ["/usr/bin/google-chrome","/usr/bin/google-chrome-stable","/usr/bin/chromium"].find(p=>fs.existsSync(p));
  assert.ok(chrome,"Chromium or Chrome required");
  const args = ["--headless","--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-first-run","--window-size=480,1500"];
  const url = pathToFileURL(file).href;
  const out = spawnSync(chrome,[...args,"--dump-dom",url],{encoding:"utf8",timeout:45000,maxBuffer:4_000_000});
  fs.writeFileSync(path.join(dir,"result.html"),out.stdout || "");
  const shot = spawnSync(chrome,[...args,"--screenshot="+path.join(dir,"actual-export.png"),url],{encoding:"utf8",timeout:45000});
  assert.equal(shot.status,0,shot.stderr);
  assert.equal(out.status,0,out.stderr);
  assert.match(out.stdout,/data-result="PASS"/,out.stdout.match(/<pre id="status">[\s\S]*?<\/pre>/)?.[0] || out.stderr);
});
