import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const source = fs.readFileSync(new URL("../lib/editor/editorial-delivery-policy.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const policy = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
test("copied citations retain the real domain without pretending a verified URL", () => {
  const input = "增幅12.9%。 m.mysteel.com +1";
  assert.equal(policy.hasCopiedCitationCounter(input), true);
  assert.equal(policy.normalizeCopiedCitationCounter(input), "增幅12.9%。 （来源域名：m.mysteel.com，原文链接待核）");
  assert.equal(policy.normalizeCopiedCitationCounter("增长 +1 吨"), "增长 +1 吨");
});
test("only exact bylines match; prose is retained", () => {
  assert.equal(policy.isRepeatedByline("钢铁私塾 唐淼", "钢铁私塾 唐淼"), true);
  assert.equal(policy.isRepeatedByline("主编：钢铁私塾 唐淼", "钢铁私塾 唐淼"), true);
  assert.equal(policy.isRepeatedByline("钢铁私塾 唐淼认为", "钢铁私塾 唐淼"), false);
});
test("Chinese chapter and numeric labels are distinct", () => {
  assert.equal(policy.isEditorialHeading("一、316L增产，究竟是需求驱动，还是利润驱动？"), true);
  assert.equal(policy.isEditorialHeading("一、这是一段陈述。"), false);
  assert.equal(policy.isStandaloneMetric("140.7万吨"), true);
  assert.equal(policy.isStandaloneMetric("12.9%"), true);
  assert.equal(policy.isStandaloneMetric("预计增幅12.9%"), false);
});
