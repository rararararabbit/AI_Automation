import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const source = fs.readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");

test("mounts only the runtime selected by the current hash", () => {
  assert.match(source, /const runtimeMounts/);
  assert.match(source, /function mountCurrentRuntime/);
  assert.match(source, /addEventListener\("hashchange", mountCurrentRuntime\)/);
  assert.doesNotMatch(source, /if \(componentBoardNode\) \{/);
});

test("registers the bundled Chinese locale before any runtime is mounted", () => {
  assert.match(source, /ConfigProvider\.registerLang\("zh_CN", zhCNRuntimeLocale\)/);
  assert.match(source, /form: formLocale\["zh-cn"\]/);
  assert.match(source, /colorpicker: colorPickerLocale\["zh-cn"\]/);
  assert.ok(
    source.indexOf('ConfigProvider.registerLang("zh_CN", zhCNRuntimeLocale)') < source.indexOf("mountCurrentRuntime();")
  );
});

test("loads template previews and business examples on demand", () => {
  assert.match(source, /React\.lazy\(\(\) =>\s*import\("\.\/ListTemplatePages"\)/);
  assert.match(source, /React\.lazy\(\(\) =>\s*import\("\.\/DetailTemplatePages"\)/);
  assert.match(source, /<React\.Suspense fallback=/);
  assert.doesNotMatch(source, /\} from "\.\/ListTemplatePages"/);
});
