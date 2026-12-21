---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 单行省略、截断显示

表格-单行省略、截断显示

```tsx
import React, { useState, useReducer } from 'react'
import { Table } from 'TneTinperMProForDev'
import { makeOrderData } from './mockData'
export function getWidthByPercent (percent) {
  const totalWidth = document.documentElement.clientWidth;
  return totalWidth * percent
}
export const COLUMNS = [
  {
    header: '序号',
    key: 'order',
    horizontalAlign: 'center',
    cell: info => info.row.index + 1,
    compact: false,
    size: getWidthByPercent(0.15),
  },
  {
    header: '文字超出换行撑高',
    key: 'org1',
    accessorKey: 'org',
    size: getWidthByPercent(0.2),
  },
  {
    header: '文字超出省略',
    key: 'org2',
    accessorKey: 'org',
    horizontalAlign: 'center',
    textDisplayMode: 'ellipsis',
    flexGrow: true
  },
  {
    header: '文字超出缩小字号适应宽度',
    key: 'org3',
    accessorKey: 'org',
    textDisplayMode: 'scale',
    enableSorting: true,
    size: getWidthByPercent(0.2),
  },
  {
    header: '文字超出溢出截断',
    key: 'price',
    horizontalAlign: 'right',
    textDisplayMode: 'clip',
    size: getWidthByPercent(0.15),
  },
]

export const COLUMNS1 = [
  {
    header: '序号',
    key: 'order',
    horizontalAlign: 'center',
    cell: info => info.row.index + 1,
    compact: false,
    size: getWidthByPercent(0.15),
  },
  {
    header: '列宽根据文字内容自适应',
    key: 'org1',
    autoWidth: true,
    accessorKey: 'org',
    size: getWidthByPercent(0.2),
  },
  {
    header: '文字超出省略',
    key: 'org2',
    accessorKey: 'org',
    horizontalAlign: 'center',
    textDisplayMode: 'ellipsis',
    flexGrow: true
  },
  {
    header: '文字超出缩小字号适应宽度',
    key: 'org3',
    accessorKey: 'org',
    textDisplayMode: 'scale',
    enableSorting: true,
    size: getWidthByPercent(0.2),
  },
  {
    header: '文字超出溢出截断',
    key: 'price',
    horizontalAlign: 'right',
    textDisplayMode: 'clip',
    size: getWidthByPercent(0.15),
  },
]

export default () => {
  return (
    <>
      <h3>单行省略、截断显示</h3>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS}
          data={makeOrderData([6]).concat({org: '--', price: '999999999.00'})}
        />
      </div>
      <h3>限制自动换行时的最大行数</h3>
      <p>通过style传入--cell-line-clamp属性, 可以限制自动换行时的最大行数, 超出部分显示..., 选中时显示全部</p>
      <div className='table-demo-container' >
        <Table
          style={{
            '--cell-line-clamp': 2
          }}
          columns={COLUMNS}
          data={makeOrderData([6]).concat({org: '--', price: '999999999.00'})}
        />
      </div>
      <h3>列宽根据内容自适应</h3>
      <p>需要自适应的列, 在列定义中传入autoWidth: true, 初次渲染时会根据内容计算宽度</p>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS1}
          data={makeOrderData([8])}
        />
      </div>
    </>
  )
}
```

```less
.table-demo {
  &-container{
    margin: 0.16rem;
    background: var(--mui-color-background, white)
  }
  &-container-no-bottom{
    margin: 0.16rem;
    margin-bottom: 0;
    background: var(--mui-color-background, white)
  }
  &-control{
    display: flex;
    flex-direction: column;
    &>div{
      margin: 0.2rem;
      display: flex;
      align-items: center;
      gap: 0.2rem;
    }
  }
}

```

