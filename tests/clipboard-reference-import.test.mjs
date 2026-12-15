import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const mod = { exports: {} };
const file = new URL("../lib/editor/clipboard-import.ts", import.meta.url);
const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
}).outputText;
new Function("module","exports","require",js)(mod,mod.exports,require);
const convert = mod.exports.markdownFromRichClipboard;
test("link-only rich clipboard keeps exact visible article content and URL", () => {
  const html = '<p>增幅12.9%。 <a href="https://m.mysteel.com/news/123">m.mysteel.com</a> +1</p>';
  const markdown = convert(html,"增幅12.9%。 m.mysteel.com +1");
  assert.match(markdown,/\[m\.mysteel\.com\]\(https:\/\/m\.mysteel\.com\/news\/123\)/);
  assert.equal(convert(html,"不同的正文"),null);
  assert.equal(convert('<p><a href="javascript:alert(1)">example.com</a></p>',"example.com"),null);
  assert.equal(convert("<p>纯文本</p>","纯文本"),null);
});
