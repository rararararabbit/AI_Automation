---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 树型表

表格-树型表

```tsx
import React, { useState, useEffect, useRef } from 'react'
import { Tag,  Radio } from '@tinper/m'
import { Table } from 'TneTinperMProForDev'
import { makeOrderData } from './mockData'

export function getWidthByPercent (percent) {
  const totalWidth = document.documentElement.clientWidth;
  return totalWidth * percent
}

export const COLUMNS = [
  {
    header: '订单编号',
    key: 'orderId',
    textDisplayMode: 'ellipsis',
    showExpandIcon: true,
    size: getWidthByPercent(0.22),
  },
  {
    header: '供应商名称',
    key: 'providerName',
    size: getWidthByPercent(0.3),
  },
  {
    header: '交易类型',
    key: 'transactionType',
    cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    compact: false,
    size: getWidthByPercent(0.22),
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    flexGrow: true
  },
]
const expandableValue ={
  '0': true,
  '1': {expanded: 1},
  '2': {expanded: 2},
  '3': {expanded: {
    '1': true,
    '3': true,
    '0.0':true,
  }},
}

export default () => {
  const [expandable, setExpandable] = useState(true)
  const tableRef = useRef(null)
  const tableInstance = useRef(null)
  useEffect(() => {
    if (tableRef.current) {
      tableInstance.current = tableRef.current.tableInstance
    }
  }, [tableRef])
  return (
    <>
      <h3>树型表</h3>
      <h4>展开层级</h4>
        <div style={{ padding: '0.2rem', display: 'grid', gridTemplateColumns: 'repeat(4, 25%)'}}>
          <Radio.Group
            defaultValue={'0'}
            onChange={val => {
              setExpandable(expandableValue[val])
              tableInstance.current?.reset()
            }}
          >
            <Radio value={'0'}>全部展开</Radio>
            <Radio value={'1'}>展开一级</Radio>
            <Radio value={'2'}>展开二级</Radio>
            <Radio value={'3'}>展开指定节点</Radio>
          </Radio.Group>
      </div>
      <div className='table-demo-container' >
        <Table
          columns={COLUMNS}
          ref={tableRef}
          data={makeOrderData([100, 3, 2])}
          expandable={expandable}
          showRowCount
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

