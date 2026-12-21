---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 点表头选中列，显示列宽拖拽按钮

表格-点表头选中列，显示列宽拖拽按钮

```tsx
import React, { useState, useEffect } from 'react'
import { Tag, TextArea } from '@tinper/m'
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
    horizontalAlign: 'center',
    enableSorting: true,
    size: getWidthByPercent(0.25),
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    enableSorting: true,
    flexGrow: true
  },
]

export default () => {
  const [columnSizes, setColumnSizes] = useState()
  useEffect(() => {
    const localSizes = localStorage.getItem('myTableSizes')
    if (localSizes) setColumnSizes(JSON.parse(localSizes))
  }, [])
  return (
    <>
      <h3>点表头选中列，显示列宽拖拽按钮</h3>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS}
          columnSizes={columnSizes}
          onColumnSizesChange={columnSizes => {
            setColumnSizes(columnSizes)
            localStorage.setItem('myTableSizes', JSON.stringify(columnSizes))
          }}
          data={makeOrderData([7])}
        />
      </div>
      <h3>列宽信息</h3>
      <span>可用列宽调整回调配合本地缓存记录列宽</span>
      <TextArea rows={7} value={JSON.stringify(columnSizes, null, 2)} />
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

