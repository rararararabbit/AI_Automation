# Starter 模板

Starter 提供正式 BIP 项目起步时最常见的三类页面：

- `StandardListPage.tsx`: 标准列表页，包含 SearchForm、DataTable、工具栏、行操作。
- `FormBrowsePage.tsx`: 表单浏览态，包含 DataForm `formMode="browse"` 和明细表展示。
- `FormEditPage.tsx`: 表单编辑态，包含 DataForm 校验、保存操作和可编辑明细。

模板中的组件导入遵循 TinperNext 参考：

```tsx
import { Button, Space } from "@tinper/next-ui";
import { SearchForm, DataTable, DataForm, EditTable } from "tne-tinpernextpro-fe";
```

实际项目中按工程脚手架调整路由、请求层和权限层即可。
