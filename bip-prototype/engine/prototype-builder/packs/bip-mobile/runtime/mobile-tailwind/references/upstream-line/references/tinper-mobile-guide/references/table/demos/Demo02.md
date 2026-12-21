---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 小记合计

表格-小记合计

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
    subTotalRender: () => '小计',
    totalRender: () => '合计',
  },
  {
    header: '订单编号',
    key: 'orderId',
    textDisplayMode: 'scale',
    enableSorting: true,
    size: getWidthByPercent(0.25),
  },
  {
    header: '供应商',
    key: 'providerName',
    enableSorting: true,
    size: getWidthByPercent(0.22),
  },
  {
    header: '交易类型',
    key: 'transactionType',
    cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    compact: false,
    enableSorting: true,
    size: getWidthByPercent(0.25),
    horizontalAlign: 'center',
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    size: 78,
    subTotalRender: ({ sum }) => sum,
    totalRender: () => 4323232,
    enableSorting: true,
    flexGrow: true
  },
]

export default () => {
  const [pageIndex, setPageIndex] = useState(4)
  return (
    <>
      <h3>小记合计</h3>
      <div className='table-demo-container-no-bottom'>
        <Table
          columns={COLUMNS}
          data={makeOrderData()}
          paginationMode='pagination'
          manualPagination
          paginationOptions={{ pageIndex: pageIndex, pageCount: 4 }}
          onPaginationChange={({pageIndex}) => {console.log(pageIndex); setPageIndex(pageIndex)}}
          showRowCount
          showSum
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

