# 原实验室目录与生产文件

| 身份 | 原版 | 当前文件 |
|---|---|---|
| 唯一BIP移动核心模板 | TinpermStandardListCard / bip.mobile.list-card.v1 | templates/mobile-list-card/index.html |
| 流式布局详情-浏览态 | StandardDetailFlowBrowse / bip.mobile.detail-flow-browse.v1 | templates/mobile-detail-flow-browse/index.html |
| 标准移动单据详情浏览态 | StandardDetailBrowse / bip.mobile.detail-browse.v1 | templates/mobile-detail-browse/index.html |
| 列表必需支撑运行页 | StandardDetailEdit | templates/mobile-detail-edit/index.html及字段partial |

工作台StandardWorkbench只在原移动runtime路由中存在，不是BIP移动实验室独立核心模板；已外置validation-lab/mobile/standard-workbench。其他业务实例也外置，不混入当前主包。

以references/template-catalog.json的真实来源映射为准，不按mode数量或路由数量统计模板。
