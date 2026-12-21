# ai-automation 不可变规划快照

类型：source

{ "version": 1, "name": "ai-automation", "terminal": "pc", "title": "AI 自动化", "requirement": "requirements.md", "frame": "workbench", "theme": "red", "entry": "AutomationHome", "semanticReview": { "status": "complete", "method": "agent", "reviewer": "agent:kimi-code", "findings": [], "rules": [], "unresolved": [] }, "businessFlowDiagram": { "choice": "skip", "sourceQuote": "本次不生成业务流程图" }, "shellScope": { "sourceQuote": "本次保留 BIP 工作台外壳，使用工作台外壳交付。" }, "requirementCoverage": { "unimplemented": [], "approximated": [] }, "requirementAttestation": { "delivered": "FULL", "reason": "六个页面、两条流程主线、首页指标与入口、明细页签与演示数据均按需求原文逐句登记并出包；语义与页面效果仍需人工与浏览器验收。" }, "usageIntent": { "status": "resolved", "scenario": "customer-demo", "frame": "workbench", "deliveryFormat": "single-html", "sourceQuotes": [ "用于客户演示", "本次保留 BIP 工作台外壳，使用工作台外壳交付" ], "assessment": { "purpose": { "value": "customer-demo", "sourceQuotes": [ "用于客户演示" ] }, "frame": { "value": "workbench", "sourceQuotes": [ "本次保留 BIP 工作台外壳，使用工作台外壳交付" ] }, "deliveryFormat": { "value": null, "sourceQuotes": [] } } }, "entities": { "automationHome": { "identity": "id", "fields": [], "records": [] }, "automationFlow": { "identity": "flowCode", "fields": [ { "key": "flowCode", "label": "流程编号", "type": "text", "display": "link", "linkTarget": { "entity": "automationFlow", "page": "AutomationFlowDetail", "relation": "same-record", "sourceQuote": "流程编号" }, "sourceQuote": "流程编号" }, { "key": "flowName", "label": "流程名称", "type": "text", "sourceQuote": "流程名称" }, { "key": "businessDomain", "label": "业务域", "type": "select", "options": [ "采购管理", "人力资源", "库存管理"

```json
{
  "node": {
    "id": "source:source-3c67dc5a29efee92",
    "title": "ai-automation 不可变规划快照",
    "kind": "plan-snapshot",
    "tags": [],
    "note": "",
    "summary": "{ \"version\": 1, \"name\": \"ai-automation\", \"terminal\": \"pc\", \"title\": \"AI 自动化\", \"requirement\": \"requirements.md\", \"frame\": \"workbench\", \"theme\": \"red\", \"entry\": \"AutomationHome\", \"semanticReview\": { \"status\": \"complete\", \"method\": \"agent\", \"reviewer\": \"agent:kimi-code\", \"findings\": [], \"rules\": [], \"unresolved\": [] }, \"businessFlowDiagram\": { \"choice\": \"skip\", \"sourceQuote\": \"本次不生成业务流程图\" }, \"shellScope\": { \"sourceQuote\": \"本次保留 BIP 工作台外壳，使用工作台外壳交付。\" }, \"requirementCoverage\": { \"unimplemented\": [], \"approximated\": [] }, \"requirementAttestation\": { \"delivered\": \"FULL\", \"reason\": \"六个页面、两条流程主线、首页指标与入口、明细页签与演示数据均按需求原文逐句登记并出包；语义与页面效果仍需人工与浏览器验收。\" }, \"usageIntent\": { \"status\": \"resolved\", \"scenario\": \"customer-demo\", \"frame\": \"workbench\", \"deliveryFormat\": \"single-html\", \"sourceQuotes\": [ \"用于客户演示\", \"本次保留 BIP 工作台外壳，使用工作台外壳交付\" ], \"assessment\": { \"purpose\": { \"value\": \"customer-demo\", \"sourceQuotes\": [ \"用于客户演示\" ] }, \"frame\": { \"value\": \"workbench\", \"sourceQuotes\": [ \"本次保留 BIP 工作台外壳，使用工作台外壳交付\" ] }, \"deliveryFormat\": { \"value\": null, \"sourceQuotes\": [] } } }, \"entities\": { \"automationHome\": { \"identity\": \"id\", \"fields\": [], \"records\": [] }, \"automationFlow\": { \"identity\": \"flowCode\", \"fields\": [ { \"key\": \"flowCode\", \"label\": \"流程编号\", \"type\": \"text\", \"display\": \"link\", \"linkTarget\": { \"entity\": \"automationFlow\", \"page\": \"AutomationFlowDetail\", \"relation\": \"same-record\", \"sourceQuote\": \"流程编号\" }, \"sourceQuote\": \"流程编号\" }, { \"key\": \"flowName\", \"label\": \"流程名称\", \"type\": \"text\", \"sourceQuote\": \"流程名称\" }, { \"key\": \"businessDomain\", \"label\": \"业务域\", \"type\": \"select\", \"options\": [ \"采购管理\", \"人力资源\", \"库存管理\"",
    "locator": ".prototype-builder/run-2026-12-17T02-53-46-909Z-acd8c0/plan.json",
    "checksum": "39aea55f85667346d92eccee0f90e64f977b803ccabee2301fe21a37d3b62135",
    "checksumKind": "file-content",
    "bytes": 77162,
    "type": "source"
  },
  "relations": [
    {
      "from": "workflow_run:run-2026-12-17T02-53-46-909Z-acd8c0",
      "to": "source:source-3c67dc5a29efee92",
      "type": "derived_from"
    }
  ]
}
```
