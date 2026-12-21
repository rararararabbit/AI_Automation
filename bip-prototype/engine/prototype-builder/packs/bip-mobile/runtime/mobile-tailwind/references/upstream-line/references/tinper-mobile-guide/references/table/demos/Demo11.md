---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 自定义样式

自定义样式

```tsx
import React from 'react'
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
    size: getWidthByPercent(0.2)
  },
  {
    header: '订单编号',
    key: 'orderId',
    textDisplayMode: 'ellipsis',
    size: getWidthByPercent(0.3)
  },
  {
    header: '供应商名称',
    key: 'providerName',
    flexGrow: true
  }
]

export const COLUMNS2 = [
  {
    header: '序号',
    key: 'order',
    horizontalAlign: 'center',
    cell: info => info.row.index + 1,
    compact: false,
    size: getWidthByPercent(0.2)
  },
  {
    header: '订单编号',
    key: 'orderId',
    textDisplayMode: 'ellipsis',
    onCell: (_, rowIndex) => {
      if (rowIndex % 4 === 0) {
        return {
          // 预置单元格类型及对应变量见文档
          cellType: 'row-total'
        }
      }
    },
    size: getWidthByPercent(0.3)
  },
  {
    header: '供应商名称',
    key: 'providerName',
    onCell: (_, rowIndex) => {
      if (rowIndex % 2 === 0) {
        return {
          // 预置单元格类型及对应变量见文档
          cellType: 'total'
        }
      }
    },
    flexGrow: true
  }
]
export default () => {
  return (
    <>
      <h3>通过onRow自定义行样式</h3>
      <div id='table-demo-container' className='table-demo-container' >
        <Table
          columns={COLUMNS}
          onRow={(rowIndex) => {
            if (rowIndex % 3 === 0) {
              return {
                // 预置行类型见文档
                rowType: 'subtotal'
              }
            }
          }}
          data={makeOrderData([30])}
        />
      </div>
      <h3>通过onCell自定义单元格样式</h3>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS2}
          style={{
            '--row-total-bg-color': 'pink'
          }}
          data={makeOrderData([30])}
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

