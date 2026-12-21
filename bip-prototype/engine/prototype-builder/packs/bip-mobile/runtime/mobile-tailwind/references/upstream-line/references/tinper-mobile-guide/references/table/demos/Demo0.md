---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 基础用法

表格-基础用法

```tsx
import React, { useState, useRef, useEffect } from 'react'
import { Tag } from '@tinper/m'
import { Table } from 'TneTinperMProForDev'
import { mockRequest } from './mockData'
import './demo.less'

export function getWidthByPercent (percent) {
  const totalWidth = document.documentElement.clientWidth;
  return totalWidth * percent
}

export const COLUMNS = [
  {
    header: '序号',
    key: 'order',
    cell: info => info.row.index + 1,
    subTotalRender: () => '小计',
    totalRender: () => '合计',
    horizontalAlign: 'center',
    size: getWidthByPercent(0.15)
  },
  {
    header: '订单编号',
    key: 'orderId',
    enableSorting: true,
    size: getWidthByPercent(0.25)
  },
  {
    header: '供应商',
    key: 'providerName',
    enableSorting: true,
    size: getWidthByPercent(0.22)
  },
  {
    header: '交易类型',
    key: 'transactionType',
    cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    compact: false,
    enableSorting: true,
    horizontalAlign: 'center',
    size: getWidthByPercent(0.25)
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    enableSorting: true,
    flexGrow: true
  }
]

export default () => {
  const tableRef = useRef(null)
  const tableInstance = useRef(null)
  const [data, setData] = useState<String[]>([])
  const [hasMore, setHasMore] = useState(true)

  async function loadMore() {
    const append = await mockRequest()
    setData(val => [...val, ...append])
    setHasMore(append.length > 0)
  }

  useEffect(() => {
    if (tableRef.current) {
      tableInstance.current = tableRef.current.tableInstance
    }
  }, [tableRef])

  return (
    <>
      <h3>基础用法</h3>
      <div className='table-demo-container'>
        <Table
          ref={tableRef}
          columns={COLUMNS}
          data={data}
          dragZoom
          infiniteScrollOptions={{
            loadMore: loadMore,
            hasMore: hasMore
          }}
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

