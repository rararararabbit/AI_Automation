---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 选中单元格

表格-选中单元格

```tsx
import React, { useState, useEffect, useRef } from 'react'
import { Tag, Radio } from '@tinper/m'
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
    flexGrow: true
  },
]

const customSelectionStyle = {
  '--cell-selected-bg-color': 'pink',
  '--row-selected-bg-color': 'skyblue',
  '--col-selected-bg-color': 'yellow',
  '--row-col-selected-bg-color': 'red'
}

export default () => {
  const [cellSelectionMode, setCellSelectionMode] = useState('cell')
  const [selectionStyle, setSelectionStyle] = useState({})
  const tableRef = useRef(null)
  const tableInstance = useRef(null)
  useEffect(() => {
    if (tableRef.current) {
      tableInstance.current = tableRef.current.tableInstance
    }
  }, [tableRef])
  return (
    <>
      <h3>选中单元格</h3>
        <h4>切换选中模式</h4>
        <div style={{ padding: '0.2rem', display: 'grid', gridTemplateColumns: 'repeat(4, 25%)'}}>
          <Radio.Group
            defaultValue='cell'
            onChange={val => {
              tableInstance.current?.reset()
              setCellSelectionMode(val)
            }}
          >
            <Radio value='cell'>选中单元</Radio>
            <Radio value='row'>选中行</Radio>
            <Radio value='column'>选中列</Radio>
            <Radio value='all'>选中行列</Radio>
          </Radio.Group>
        
      </div>
      <h4>自定义选中样式</h4>
      <div style={{ padding: '0.2rem', display: 'grid', gridTemplateColumns: 'repeat(4, 25%)'}}>
        <Radio.Group
          defaultValue='0'
          onChange={val => {
            tableInstance.current?.reset()
            const style = val === '1' ? customSelectionStyle: {}
            setSelectionStyle(style)
          }}
        >
          <Radio value='0'>默认</Radio>
          <Radio value='1'>自定义</Radio>
        </Radio.Group>
      </div>
      <div className='table-demo-container' >
        <Table
          ref={tableRef}
          style={selectionStyle}
          columns={COLUMNS}
          cellSelectionMode={cellSelectionMode}
          data={makeOrderData([7])}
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

