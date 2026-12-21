---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 列数宽度和不足父级宽度，最后一列充满父容器

表格-最后一列充满父容器

```tsx
import React from 'react'
import { Table } from 'TneTinperMProForDev'
import { Button } from '@tinper/m'
import { makeOrderData } from './mockData'
import { useState } from 'react';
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

export default () => {
  const [dataCounts, setDataCounts] = useState(5)
  return (
    <>
      <h3>列数宽度和不足父级宽度，最后一列充满父容器</h3>
      <div style={{ display:'flex', paddingLeft: '8px'}}>
        <Button onClick={() => setDataCounts(5)}>重置数据</Button>
        <Button onClick={() => setDataCounts(dataCounts + 5)}>追加数据</Button>
      </div>
      <div id='table-demo-container' className='table-demo-container' style={{height: '500px'}} >
        <Table
          columns={COLUMNS}
          bordered
          tableHeight='auto'
          data={makeOrderData([dataCounts])}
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

