---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 合并单元格

合并单元格

```tsx
import React, { useState, useReducer } from 'react'
import { Tag } from '@tinper/m'
import { Table } from 'TneTinperMProForDev'
import { makeOrderData } from './mockData'

export function getWidthByPercent (percent) {
  const totalWidth = document.documentElement.clientWidth;
  return totalWidth * percent
}
export const COLUMNS = [
  {
    header: '供应商',
    key: 'providerGroup',
    columns: [
      {
        header: '名称',
        key: 'providerNameGroup',
        cell: (info) => <span style={{transform: 'translateZ(0)' }} >{info.getValue()}</span>,
        compact: false,
        enableSorting: true,
        size: getWidthByPercent(0.35),
      },
      {
        header: '编号',
        key: 'orderId',
        textDisplayMode: 'ellipsis',
        enableSorting: true,
        size: getWidthByPercent(0.2),
      },
    ]
  },
  {
    header: '交易单',
    key: 'transactionGroup',
    columns: [
      {
        header: '类型',
        key: 'transactionType',
        horizontalAlign: 'center',
        cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
        compact: false,
        aggregationFn: () => '',
        enableSorting: true,
        size: getWidthByPercent(0.25),
      },
      {
        header: '金额',
        key: 'price',
        horizontalAlign: 'right',
        subTotalRender: ({ sum }) => sum,
        totalRender: () => '--',
        textDisplayMode: 'scale',
        enableSorting: true,
        aggregationFn: (key, rows) => {
          return rows.map(row => Number(row.getValue(key))).reduce((a, b) => (a + b))
        },
        size: getWidthByPercent(0.15),
      },
    ]
  },
]

export default () => {
  return (
    <>
      <h3>合并单元格</h3>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS}
          data={makeOrderData([15])}
          grouping={['providerNameGroup']}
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

