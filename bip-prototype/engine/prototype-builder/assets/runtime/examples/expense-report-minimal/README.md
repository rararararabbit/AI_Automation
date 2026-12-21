# examples/expense-report-minimal

> 端到端示例：费用报销场景。从 PRD → `resolve-requirement-doc` → `pre-build-checklist` → `build.mjs` → `verify.sh`。
> 这是把 `supplier-lifecycle-minimal` 的链路横向复用到**第三个 PRD** 的验证。

## 前置

- Node ≥ 18
- Skill 已安装在 `<skill-root>`

## 一键跑

```bash
bash examples/expense-report-minimal/run.sh
```

## 4 步链路（run.sh 已串联）

1. **解析 PRD**（input-default 模式）
   ```bash
   node <skill-root>/packs/bip-web/runtime/bip-tailwind/scripts/resolve-requirement-doc.mjs \
     --workspace <skill-root>/assets/runtime/examples/expense-report-minimal
   ```

2. **pre-build-checklist**
   ```bash
   node <skill-root>/packs/bip-web/runtime/bip-tailwind/scripts/pre-build-checklist.mjs \
     --skill-root <skill-root>/packs/bip-web/runtime \
     --out <输出目录> \
     --name expense-report-mini \
     --template DocumentPreviewFrame,StandardListTinperTemplate,DetailPageTinperTemplate,DetailPageTinperTemplateEdit,DetailPageFlowTinperTemplate
   ```

3. **build**
   ```bash
   node <skill-root>/packs/bip-web/runtime/bip-tailwind/scripts/build.mjs \
     --theme blue \
     --name expense-report-mini \
     --template DocumentPreviewFrame,StandardListTinperTemplate,DetailPageTinperTemplate,DetailPageTinperTemplateEdit,DetailPageFlowTinperTemplate \
     --out <输出目录>
   ```

4. **verify**
   ```bash
   bash <skill-root>/assets/runtime/verify.sh <输出目录>
   ```

## 预期产物

```
<输出目录>/
├── index.html
├── DocumentPreviewFrame.html
├── StandardListTinperTemplate.html
├── DetailPageTinperTemplate.html
├── DetailPageTinperTemplateEdit.html
├── DetailPageFlowTinperTemplate.html
├── catalog.html
└── assets/{css, js, img}/
```

双击 `index.html` 即可离线打开，无需 Node / npm / 网络。
