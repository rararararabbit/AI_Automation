# 歧义消解问法

模式识别有歧义时，用这些问题向用户确认，**不要自行猜测**。

| 候选冲突 | 确认问法 |
|---|---|
| tree-list vs records | 「左侧是分类层级还是业务单据？」分类层级→tree-list，业务单据→records |
| detail vs edit | 「页面是可读展示还是可录入提交？」只读→detail，可录入→edit |
| detail vs flow | 「需要锚点长浏览还是分组短浏览？」长浏览→flow，分组→detail |
| list vs tree-list | 「左侧是否有独立的分类树？」有→tree-list，无→list |
| workbench vs frame | 「需要内容数据还是只要容器骨架？」只要骨架→frame |

## 歧义处理原则

- 歧义必须**显式提出**，不能默认选一个
- 每个歧义配一个**二选一问法**，不要开放式提问
- 用户不回应时，选**保守项**（结构更简单的那个）
