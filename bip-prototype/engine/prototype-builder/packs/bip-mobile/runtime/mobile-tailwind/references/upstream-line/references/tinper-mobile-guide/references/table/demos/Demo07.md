---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 大数据虚拟加载

表格-大数据

```tsx
import React, { useState, useRef, useEffect } from 'react'
import { Table } from 'TneTinperMProForDev'
import { mockRequest } from './mockData'
import './demo.less'

export function getWidthByPercent (percent) {
  const totalWidth = document.documentElement.clientWidth;
  return totalWidth * percent
}

// 生成1000列的方法
const generateColumns = () => {
  const columns = []
  // 添加序号列
  columns.push({
    header: '序号',
    key: 'order',
    cell: info => info.row.index + 1,
    subTotalRender: () => '小计',
    totalRender: () => '合计',
    horizontalAlign: 'center',
    size: getWidthByPercent(0.15)
  })

  // 生成999个数据列
  for (let i = 1; i <= 999; i++) {
    columns.push({
      header: `列${i}`,
      key: `column${i}`,
      enableSorting: true,
      size: i === 1 ? getWidthByPercent(0.15) : getWidthByPercent(0.25),
      cell: info => `数据${i}-${info.row.index + 1}`
    })
  }

  return columns
}

export const COLUMNS = generateColumns()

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
      <h3>表格大数据</h3>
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

