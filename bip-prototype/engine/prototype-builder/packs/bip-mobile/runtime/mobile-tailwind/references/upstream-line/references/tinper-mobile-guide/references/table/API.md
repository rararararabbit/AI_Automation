---
tags:
  - TinperMPro
  - table组件
---
## API

### Table

| 属性                   | 说明                                                                                                                                               | 类型                                                                                                 | 默认值               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------- |
| **基础配置**     |                                                                                                                                                    |                                                                                                      |                      |
| columns                | 表格列的配置描述，具体项见Column表格                                                                                                               | `Array<Column>`                                                                                    | `[]`               |
| data                   | 数据源，其中的数据将会被渲染成表格的行                                                                                                             | `Array<{[key: string]: any}>`                                                                      | `[]`               |
| **数据加载配置** |                                                                                                                                                    |                                                                                                      |                      |
| paginationMode         | 分页模式( 无限滚动 / 分页器 )                                                                                                                     | `'infiniteScroll'\| 'pagination'`                                                                   | `'infiniteScroll'` |
| infiniteScrollOptions  | 无限滚动配置                                                                                                                                       | `{loadMore: () => Promise, hasMore: boolean}` 参考 [无限滚动](/basic-components/infinite-scroll#api) | --                   |
| paginationOptions      | 分页器配置(pageIndex从1开始)                                                                                                                       | `{ pageSize: number, pageIndex: number, pageCount: number }`                                       | --                   |
| onPaginationChange     | 分页信息变化回调                                                                                                                                   | `(pageOptions) => void`                                                                            | --                   |
| showEmpty              | 无数据时显示空白占位图                                                                                                                             | `boolean`                                                                                          | `true`             |
| **表头相关配置** |                                                                                                                                                    |                                                                                                      |                      |
| headerSticky           | 滚动时表头吸顶                                                                                                                                     | `boolean`                                                                                          | `false`            |
| headerStickyContainer  | 表头吸顶容器(css选择器, 例如:`'.container' \| '#container'`)                                                                                      | `string`                                                                                           | --                   |
| headerHeight           | 表头行高度                                                                                                                                         | `number`                                                                                           | --                   |
| headerStyle            | 表头样式                                                                                                                                           | `React.CSSProperties`                                                                              | --                   |
| **树形表配置**   |                                                                                                                                                    |                                                                                                      |                      |
| expandable             | 树形表配置(`expanded` 指定初始展开状态 / `expandedIcon` 自定义展开收起按钮 )                                                                   | `{ expended: expandedOption, expandIcon: ({isExpanded, canExpanded}) => React.ReactNode }`         | `--`               |
| expandedOption         | 树形表展开配置(`true` 全部展开 / `number` 展开指定层级 / `{path: true}`展开指定路径, 例如展开第一行第一个子节点，则传入 `{ '1.1': true }`) | `boolean \| number \| {[key: string]: boolean}`                                                      | `--`               |
| **列宽相关配置** |                                                                                                                                                    |                                                                                                      |                      |
| columnSizes            | 列宽信息                                                                                                                                           | `{ columnId: string : columnSize: number }`                                                        | `--`               |
| onColumnSizesChange    | 列宽变化回调                                                                                                                                       | `(columnSizes) => {}`                                                                              | `--`               |
| **其他配置**     |                                                                                                                                                    |                                                                                                      |                      |
| showRowNum             | 显示序号列                                                                                                                                         | `boolean \| { key: string, base: number, header: ReactNode }`                                       | `false`            |
| showScrollBar          | 显示滚动条                                                                                                                                         | `boolean`                                                                                          | `false`            |
| showSum                | 显示小记合计                                                                                                                                       | `boolean \| {showTotal: boolean, showSubTotal: boolean}`                                            | `false`            |
| showRowCount           | 显示当前行数轻提示                                                                                                                                 | `boolean ｜ ({currentRow, totalRow, isScrolling }) => React.ReactNode`                             | `false`            |
| showTableOption        | 显示表格列配置按钮                                                                                                                                 | `boolean`                                                                                          | `false`            |
| footerCounts           | 将表体中的底部行吸底显示(行数)                                                                                                                     | `number`                                                                                           | --                   |
| grouping               | 数据分组(按照列数据分组，按照传入的先后顺序分组)                                                                                                   | `Array<String>`                                                                                    | `--`               |
| manualPagination       | 使用服务端分页                                                                                                                                     | `boolean`                                                                                          | `false`            |
| manualSorting          | 使用服务端排序(开启排序的列只显示排序按钮, 不做前端排序)                                                                                           | `boolean`                                                                                          | `false`            |
| cellSelectionMode      | 单元格选中模式(选中单元/ 选中行/ 选中列 / 选中行列)                                                                                                | `'cell' \| 'row' \| 'column' \| 'all'`                                                                | `'cell'`           |
| gestureZoom            | 开启手势缩放                                                                                                                                       | `boolean`                                                                                          | `false`            |
| bordered               | 表格外边框                                                                                                                                         | `boolean`                                                                                          | `false`            |
| verticalSplitline      | 表格垂直分割线                                                                                                                                     | `boolean`                                                                                          | `true`             |
| spacedRowColor         | 表格隔行换色                                                                                                                                       | `boolean`                                                                                          | `true`             |
| rowHeight              | 行高                                                                                                                                               | `number`                                                                                           | --                   |
| tableHeight            | 表格高度, 传 `auto` 时占满外层容器                                                                                                              | `'auto'\|number`                                                                                    | --                   |
| style                  | 自定义样式                                                                                                                                         | `React.CSSProperties`                                                                              | -                    |
| bodyStyle              | 表体样式                                                                                                                                           | `React.CSSProperties`                                                                              | -                    |
| className              | 样式类名                                                                                                                                           | `string`                                                                                           | -                    |
| fieldid                | dom标识                                                                                                                                            | `string`                                                                                           | -                    |
| clsPrefix              | class前缀                                                                                                                                          | `string`                                                                                           | `'mui'`            |

### Column

| 属性                  | 说明                           | 类型                                    | 默认值       |
| --------------------- | ------------------------------ | --------------------------------------- | ------------ |
| key                   | 列标记                         | `String`                              | --           |
| accessorKey           | 数据下标, 不传取key            | `String`                              | --           |
| size                  | 列宽度                         | `Number`                              | --           |
| header                | 自定义表头单元格               | `React.ReactNode`                     | --           |
| cell                  | 自定义表体单元格               | `React.ReactNode`                     | --           |
| onCell                | 单元格渲染时调用函数           | `(cellValue, rowIndex) => CellOption` | --           |
| fixed                 | 冻结列                         | `'left' \| 'right' \| false`            | `false`    |
| enableSorting         | 启用排序                       | `boolean`                             | `false`    |
| onSortingChange       | 排序状态变化回调               | `(sortingState) => void`              | --           |
| sortingFn             | 自定义前端排序函数             | `(rowA, rowB) => -1 \| 0 \| 1 `         | --           |
| sortDescFirst         | 默认降序                       | `boolean`                             | --           |
| showExpandIcon        | 在本列显示展开收起按钮(树形表) | `boolean`                             | `false`    |
| visible               | 列显示                         | `boolean`                             | `true`     |
| enableDrag            | 启用拖动调整列宽               | `boolean`                             | `true`     |
| subTotalRender        | 本列小记栏渲染                 | `({sum, values}) => React.Node`       | --           |
| totalRender           | 本列合计栏渲染                 | `() => React.Node`                    | --           |
| flexGrow              | 列挤占(列宽挤占剩余空间)       | `boolean`                             | `false`    |
| textDisplayMode       | 文字展示方式                   | `'wrap'\| 'ellipsis'\| 'scale'`         | `'wrap'`   |
| horizontalAlign       | 单元格水平对齐                 | `'left' \| 'center' \| 'right'`         | `'left'`   |
| headerHorizontalAlign | 单独设置表头水平对齐方式       | `'left' \| 'center' \| 'right'`         | `'left'`   |
| verticalAlign         | 单元格垂直对齐                 | `'top' \| 'center' \| 'bottom'`         | `'center'` |
| headerVerticalAlign   | 单独设置表头垂直对齐方式       | `'top' \| 'center' \| 'bottom'`         | `'center'` |

### CellOption

| 属性    | 说明     | 类型   | 默认值 |
| ------- | -------- | ------ | ------ |
| colSpan | 合并列数 | Number | --     |
| rowSpan | 合并行数 | Number | --     |

## CSS 变量

### 网格分割线样式

| 属性                         | 说明             | 默认值                     | 全局变量                                   |
| ---------------------------- | ---------------- | -------------------------- | ------------------------------------------ |
| **水平分割线**         |                  |                            |                                            |
| --border-bottom-width        | 线宽             | `0.02rem`                | --                                         |
| --border-bottom-style        | 样式             | `solid`                  | --                                         |
| --border-bottom-color        | 颜色             | `#E5E5E5`                | `--ynfm-color-border-bottom-row-table`   |
| --border-bottom              | 水平分割线总样式 | `0.02rem solid #E5E5E5`  | --                                         |
| **垂直分割线**         |                  |                            |                                            |
| --border-right-width         | 线宽             | `0.02rem`                | --                                         |
| --border-right-style         | 样式             | `solid`                  | --                                         |
| --border-right-color         | 颜色             | `#E5E5E5`                | `--ynfm-color-border-right-column-table` |
| --border-right               | 垂直分割线总样式 | `0.02rem solid #E5E5E5`  | --                                         |
| **表头分割线**         |                  |                            |                                            |
| --border-header-top-width    | 线宽             | `0`                      | --                                         |
| --border-header-top-style    | 样式             | `solid`                  | --                                         |
| --border-header-top-color    | 颜色             | `transparent`            | --                                         |
| --border-header-top          | 表头分割线总样式 | `0 solid transparent`    | --                                         |
| **表体分割线**         |                  |                            |                                            |
| --border-body-top-width      | 线宽             | `0`                      | --                                         |
| --border-body-top-style      | 样式             | `solid`                  | --                                         |
| --border-body-top-color      | 颜色             | `transparent`            | --                                         |
| --border-body-top            | 表体分割线总样式 | `0 solid transparent`    | --                                         |
| **表格外边框**         |                  |                            |                                            |
| --border-out-line-width      | 线宽             | `0.02rem`                | --                                         |
| --border-out-line-style      | 样式             | `solid`                  | --                                         |
| --border-out-line-color      | 颜色             | `#E5E5E5`                | `--ynfm-color-border-outline-table`      |
| --table-out-line             | 外边框总样式     | `0.02rem solid #E5E5E5`  | --                                         |
| **选中单元格边框样式** |                  |                            |                                            |
| --border-selected-width      | 线宽             | `0.02rem`                | --                                         |
| --border-selected-style      | 样式             | `solid`                  | --                                         |
| --border-selected-color      | 颜色             | `#007AFF`                | --                                         |
| --border-selected            | 选中边框         | `0.02rem solid #007AFF;` | --                                         |

### 文字样式

| 属性                         | 说明             | 默认值      | 全局变量                                    |
| ---------------------------- | ---------------- | ----------- | ------------------------------------------- |
| **表头文字**           |                  |             |                                             |
| --header-font-family         | 字体             | --          | --                                          |
| --header-font-style          | 斜体样式         | --          | --                                          |
| --header-text-decoration     | 装饰线样式       | --          | --                                          |
| --header-font-weight         | 字重             | `500`     | `--ynfm-font-weight-header-table`         |
| --header-font-size           | 字号             | `0.26rem` | --                                          |
| --header-text-color          | 颜色             | `#171717` | `--ynfm-color-text-header-table`          |
| --header-font-selected-color | 表头选中文字颜色 | `#FFFFFF` | `--ynfm-color-text-header-table-selected` |
| **表体文字**           |                  |             |                                             |
| --body-font-family           | 字体             | --          | --                                          |
| --body-font-style            | 斜体样式         | --          | --                                          |
| --body-text-decoration       | 装饰线样式       | --          | --                                          |
| --body-font-weight           | 字重             | `400`     | --                                          |
| --body-font-size             | 字号             | `0.24rem` | --                                          |
| --body-text-color            | 颜色             | `#404040` | `--ynfm-color-text-cell-table`            |
| **分页器文字**         |                  |             |                                             |
| --pagination-text-color      | 分页器文字颜色   | `#404040` | `--ynfm-color-text-pagination-table`      |
| **小计合计文字**       |                  |             |                                             |
| --subtotal-text-color        | 小计文字颜色     | `#171717` | `--ynfm-color-text-subtotal-table`        |
| --subtotal-font-weight       | 小计文字字重     | `500`     | `--ynfm-font-weight-subtotal-table`       |
| --subtotal-font-size         | 小计文字大小     | `0.26rem` | `--ynfm-font-size-subtotal-table`         |
| --total-text-color           | 合计文字颜色     | `#171717` | `--ynfm-color-text-total-table`           |
| --total-font-weight          | 合计文字字重     | `500`     | `--ynfm-font-weight-total-table`          |
| --total-font-size            | 合计文字大小     | `0.26rem` | `--ynfm-font-size-total-table`            |

### 颜色样式

| 属性                               | 说明                   | 默认值      | 全局变量                                  |
| ---------------------------------- | ---------------------- | ----------- | ----------------------------------------- |
| **表头背景色**               |                        |             |                                           |
| --header-bg-color                  | 表头背景色             | `#F1F5F9` | `--ynfm-color-bg-header-table`          |
| --header-selected-bg-color         | 表头选中背景色         | `#006FE6` | `--ynfm-color-bg-header-table-selected` |
| **表体背景色**               |                        |             |                                           |
| --cell-bg-color                    | 单元格背景色           | `#FFFFFF` | `--ynfm-color-bg-cell-table`            |
| --cell-selected-bg-color           | 选中单元格背景色       | `#006FE6` | `--ynfm-color-bg-header-table-selected` |
| --row-selected-bg-color            | 选中行背景色           | `#006FE6` | `--ynfm-color-bg-row-table-selected`    |
| --col-selected-bg-color            | 选中列背景色           | `#006FE6` | `--ynfm-color-bg-column-table-selected` |
| --row-col-selected-bg-color        | 选中行列背景色         | `#006FE6` | --                                        |
| **行背景色**                 |                        |             |                                           |
| --row-odd-bg-color                 | 奇数行背景色           | `#FFFFFF` | `--ynfm-color-bg-odd-row-table`         |
| --row-even-bg-color                | 偶数行背景色           | `#FAFAFA` | `--ynfm-color-bg-even-row-table`        |
| --row-selected-bg-color            | 选中行背景色           | `#006FE6` | `--ynfm-color-bg-row-table-selected`    |
| **按钮颜色**                 |                        |             |                                           |
| --sort-icon-color                  | 排序按钮颜色           |             | `--`                                    |
| --sort-icon-selected-color         | 选中列排序按钮颜色     |             | `--`                                    |
| --sort-icon-actived-color          | 排序按钮激活颜色       |             | `--`                                    |
| --sort-icon-actived-selected-color | 选中列排序按钮激活颜色 |             | `--`                                    |

### 小计合计样式

| 属性                        | 说明       | 默认值  | 全局变量                           |
| --------------------------- | ---------- | ------- | ---------------------------------- |
| **行小计**            |            |         |                                    |
| --row-sub-bg-color          | 背景色     | #FFF7EB | --                                 |
| --row-sub-text-color        | 文字颜色   | #171717 | --                                 |
| --row-sub-font-size         | 文字大小   | 0.26rem | --                                 |
| --row-sub-font-weight       | 文字字重   | 500     | --                                 |
| --row-sub-font-family       | 文字字体   | --      | --                                 |
| --row-sub-font-style        | 斜体样式   | --      | --                                 |
| --row-sub-text-decoration   | 装饰线样式 | --      | --                                 |
| **行合计**            |            |         |                                    |
| --row-total-bg-color        | 背景色     | #FFF0DB | --                                 |
| --row-total-text-color      | 文字颜色   | #171717 | --                                 |
| --row-total-font-size       | 文字大小   | 0.26rem | --                                 |
| --row-total-font-weight     | 文字字重   | 500     | --                                 |
| --row-total-font-family     | 文字字体   | --      | --                                 |
| --row-total-font-style      | 斜体样式   | --      | --                                 |
| --row-total-text-decoration | 装饰线样式 | --      | --                                 |
| **列小计**            |            |         |                                    |
| --col-sub-bg-color          | 背景色     | #FFF7EB | --                                 |
| --col-sub-text-color        | 文字颜色   | #171717 | --                                 |
| --col-sub-font-size         | 文字大小   | 0.26rem | --                                 |
| --col-sub-font-weight       | 文字字重   | 500     | --                                 |
| --col-sub-font-family       | 文字字体   | --      | --                                 |
| --col-sub-font-style        | 斜体样式   | --      | --                                 |
| --col-sub-text-decoration   | 装饰线样式 | --      | --                                 |
| **列合计**            |            |         |                                    |
| --col-total-bg-color        | 背景色     | #FFF0DB | --                                 |
| --col-total-text-color      | 文字颜色   | #171717 | --                                 |
| --col-total-font-size       | 文字大小   | 0.26rem | --                                 |
| --col-total-font-weight     | 文字字重   | 500     | --                                 |
| --col-total-font-size       | 文字字体   | --      | --                                 |
| --col-total-font-style      | 斜体样式   | --      | --                                 |
| --col-total-text-decoration | 装饰线样式 | --      | --                                 |
| **页合计**            |            |         |                                    |
| --subtotal-bg-color         | 背景色     | #FFF7EB | --ynfm-color-bg-subtotal-row-table |
| --subtotal-text-color       | 文字颜色   | #171717 | --ynfm-color-text-subtotal-table   |
| --subtotal-font-size        | 文字大小   | 0.26rem | --ynfm-font-size-subtotal-table    |
| --subtotal-font-weight      | 文字字重   | 500     | --ynfm-font-weight-subtotal-table  |
| --subtotal-font-family      | 文字字体   | --      | --                                 |
| --subtotal-font-style       | 斜体样式   | --      | --                                 |
| --subtotal-text-decoration  | 装饰线样式 | --      | --                                 |
| **累计**              |            |         |                                    |
| --total-bg-color            | 背景色     | #FFF0DB | --ynfm-color-bg-total-row-table    |
| --total-text-color          | 文字颜色   | #171717 | --ynfm-color-text-total-table      |
| --total-font-size           | 文字大小   | 0.26rem | --ynfm-font-size-total-table       |
| --total-font-weight         | 文字字重   | 500     | --ynfm-font-weight-total-table     |
| --total-font-family         | 文字字体   | --      | --                                 |
| --total-font-style          | 斜体样式   | --      | --                                 |
| --total-text-decoration     | 装饰线样式 | --      | --                                 |

### 滚动条样式

| 属性                | 说明           | 默认值  | 全局变量 |
| ------------------- | -------------- | ------- | -------- |
| --scroll-bar-height | 水平滚动条高度 | `5px` | --       |
| --scroll-bar-width  | 垂直滚动条宽度 | `5px` | --       |

### 空状态样式

| 属性               | 说明           | 默认值      | 全局变量 |
| ------------------ | -------------- | ----------- | -------- |
| --empty-image-size | 空状态图片尺寸 | `1.3rem`  | --       |
| --empty-font-size  | 空状态文字大小 | `0.24rem` | --       |

### 分页器样式

| 属性                         | 说明             | 默认值  | 全局变量                               |
| ---------------------------- | ---------------- | ------- | -------------------------------------- |
| --pagination-font-size       | 分页器字号       | 0.22rem | --                                     |
| --pagination-font-weight     | 分页器字重       | 400     | --                                     |
| --pagination-font-color      | 分页器文字颜色   | #404040 | `--ynfm-color-text-pagination-table` |
| --pagination-icon-color      | 分页器图标颜色   | #171717 | --                                     |
| --pagination-icon-background | 分页器图标背景色 | #F6F6F6 | --                                     |

## fieldid说明

| 场景              | 生成规则                                                 |
| ----------------- | -------------------------------------------------------- |
| 根结点(table容器) | `fieldid + '_table_container'`                         |
| 表格              | `fieldid + '_table'`                                   |
| 表头              | `fieldid + '_table_header'`                            |
| 表头单元格        | `fieldid + '_table_header'+ column.key`                |
| 表体              | `fieldid + '_table_body'`                              |
| 表体行            | `fieldid + '_table_row'`                               |
| 表体单元格        | `fieldid + '_table_body_cell' + rowIndex + column.key` |
