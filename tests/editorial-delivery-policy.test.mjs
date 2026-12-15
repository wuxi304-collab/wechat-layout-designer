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
  assert.equal(policy.normalizeCopiedCitationCounter(input), "增幅12.9%。 m.mysteel.com");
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

test("rich source links and escaped counters are preserved without UI noise", () => {
  const link = "[m.mysteel.com](https://m.mysteel.com/news/123)";
  for (const suffix of [" +1", " \\+1", "\u00a0＋1"]) {
    assert.equal(policy.hasCopiedCitationCounter(link + suffix), true);
    assert.equal(policy.normalizeCopiedCitationCounter(link + suffix), link);
  }
  assert.equal(policy.normalizeCopiedCitationCounter("**m.mysteel.com** +1"), "**m.mysteel.com**");
  assert.deepEqual(policy.copiedCitationCounterRanges("m.mysteel.com +1"), [{start:13,end:16}]);
  assert.equal(policy.isMetricLabel("2026年预计产量"), true);
  assert.equal(policy.isMetricLabel("同比增长"), true);
  assert.equal(policy.isMetricLabel("市场增长仍然面临挑战。"), false);
});

test("relocation recognizes badges, not ordinary domain prose", () => {
  const input = "增幅12.9%。 m.mysteel.com +1";
  const suffix = policy.findCopiedSourceSuffix(input);
  assert.equal(suffix.domain, "m.mysteel.com");
  assert.equal(input.slice(0, suffix.start).trim(), "增幅12.9%。");
  assert.equal(suffix.hasCounter, true);
  assert.equal(policy.findCopiedSourceSuffix("m.mysteel.com").domain, "m.mysteel.com");
  assert.equal(policy.findCopiedSourceSuffix("增幅12.9%。 m.mysteel.com").hasCounter, false);
  assert.equal(policy.findCopiedSourceSuffix("请访问 m.mysteel.com"), null);
  assert.equal(policy.findCopiedSourceSuffix("增长 +1 吨"), null);
  assert.equal(policy.isCopiedCounterOnly("＋1"), true);
  assert.equal(policy.isCopiedCounterOnly("+1 吨"), false);
});

test("international industrial sources and multiple explicit badges", () => {
  for (const domain of ["outokumpu.com", "nipponsteel.com", "jfe-steel.co.jp", "stahl.de", "eurofer.eu", "posco.co.kr", "acerinox.es"]) {
    const badge = policy.findCopiedSourceBadge("行业数据。 " + domain + " +1");
    assert.equal(badge.domain, domain);
  }
  const text = "前文。 example.net +1 stahl.de +2 后文。";
  const last = policy.findCopiedSourceBadge(text);
  assert.equal(last.domain, "stahl.de");
  assert.equal(policy.findCopiedSourceBadge(text.slice(0,last.start)+text.slice(last.end)).domain,"example.net");
  assert.equal(policy.findCopiedSourceBadge("增长 +1 吨"), null);
  assert.equal(policy.findCopiedSourceBadge("请访问 jfe-steel.co.jp"), null);
});
