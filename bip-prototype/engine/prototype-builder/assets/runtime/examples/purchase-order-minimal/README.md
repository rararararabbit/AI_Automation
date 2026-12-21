# examples/purchase-order-minimal

> 端到端示例：采购订单场景。从 PRD → `resolve-requirement-doc` → `pre-build-checklist` → `build.mjs` → `verify.sh`。
> 这是把 `supplier-lifecycle-minimal` 的链路横向复用到**第二个 PRD** 的验证。

## 前置

- Node ≥ 18
- Skill 已安装在 `<skill-root>`

## 一键跑

```bash
bash examples/purchase-order-minimal/run.sh
```

## 4 步链路（run.sh 已串联）

1. **解析 PRD**（input-default 模式）
   ```bash
   node <skill-root>/packs/bip-web/runtime/bip-tailwind/scripts/resolve-requirement-doc.mjs \
     --workspace <skill-root>/assets/runtime/examples/purchase-order-minimal
   ```

2. **pre-build-checklist**
   ```bash
   node <skill-root>/packs/bip-web/runtime/bip-tailwind/scripts/pre-build-checklist.mjs \
     --skill-root <skill-root>/packs/bip-web/runtime \
     --out <输出目录> \
     --name purchase-order-mini \
     --template WorkbenchPreviewFrame,StandardListTinperTemplate,DetailPageTinperTemplate,DetailPageTinperTemplateEdit
   ```

3. **build**
   ```bash
   node <skill-root>/packs/bip-web/runtime/bip-tailwind/scripts/build.mjs \
     --theme red \
     --name purchase-order-mini \
     --template WorkbenchPreviewFrame,StandardListTinperTemplate,DetailPageTinperTemplate,DetailPageTinperTemplateEdit \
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
├── WorkbenchPreviewFrame.html
├── StandardListTinperTemplate.html
├── DetailPageTinperTemplate.html
├── DetailPageTinperTemplateEdit.html
├── catalog.html
└── assets/{css, js, img}/
```

“左表右详情”由工作台中已生成的列表页与详情页组合呈现；`PurchaseOrderLeftListDetailDryRun` 是历史占位名称，不是当前可独立构建的正式模板。

双击 `index.html` 即可离线打开，无需 Node / npm / 网络。
