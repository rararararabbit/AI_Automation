---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 冻结列

表格-冻结列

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
    header: '序号',
    key: 'order',
    horizontalAlign: 'center',
    cell: info => info.row.index + 1,
    compact: false,
    size: getWidthByPercent(0.15),
    fixed: 'left'
  },
  {
    header: '订单编号',
    key: 'orderId',
    enableSorting: true,
    onSortingChange: (sortingState) => console.log('sortingState', sortingState),
    size: getWidthByPercent(0.25),
    fixed: 'left'
  },
  {
    header: '供应商',
    key: 'providerName',
    size: getWidthByPercent(0.22),
    enableSorting: true,
  },
  {
    header: '交易类型',
    key: 'transactionType',
    cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    compact: false,
    horizontalAlign: 'center',
    enableSorting: true,
    size: getWidthByPercent(0.25),
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    enableSorting: true,
    flexGrow: true,
  },
]

export default () => {
  return (
    <>
      <h3>冻结列</h3>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS}
          data={makeOrderData()}
          verticalSplitline
          spacedRowColor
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

