---
tags:
  - TinperM
  - table组件
---
# Table 表格

## 基础用法

```tsx
import React, { useState, useReducer } from 'react'
import { Table, Switch, Radio, Tag } from '@tinper/m'
import { mockRequest, makeOrderData } from './mockData'
export const COLUMNS = [
  {
    header: '序号',
    key: 'order',
    horizontalAlign: 'left',
    cell: info => info.row.index + 1,
    size: 52
  },
  {
    header: '订单编号',
    key: 'orderId',
    textDisplayMode: 'ellipsis',
    size: 78,
  },
  {
    header: '供应商名称',
    key: 'providerName',
    size: 88,
  },
  {
    header: '交易类型',
    key: 'transactionType',
    cell: info => <Tag color='primary' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    size: 80,
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    size: 78,
  },
  {
    header: '组织名称',
    key: 'org',
    size: 78,
  },
]

export default () => {
  const [columns, setColumns] = useState(COLUMNS)
  // const [data, setData] = useState(defaultData)
  const [data, setData] = useState<String[]>([])
  const [cacheData, setCacheData] = useState<String[]>([])
  const [hasMore, setHasMore] = useState(true)
  const [verticalSplitline, setVerticalSplitline] = useState(false)
  const [spacedRowColor, setSpacedRowColor] = useState(false)

  async function loadMore() {
    const append = await mockRequest()
    setData(val => [...val, ...append])
    setHasMore(append.length > 0)
  }

  return (
    <>
      <h3>基础用法</h3>
      <div style={{ padding: '0.16rem 0', background: 'var(--mui-color-background)'}} >
        <div className='table-control'>
          <Switch onChange={checked => setVerticalSplitline(checked)}/>显示竖线
          <Switch onChange={checked => setSpacedRowColor(checked)}/>斑马线
          <Switch onChange={
            checked => {
              if (checked) {
                setCacheData(data)
                setData([])
                setHasMore(false)
              } else {
                setData(cacheData)
                setHasMore(true)
              }
            }
          }/>空状态
          <br />
        </div>
        <Table
          columns={columns}
          data={data}
          infiniteScrollOptions={{
            loadMore: loadMore,
            hasMore: hasMore
          }}
          verticalSplitline={verticalSplitline}
          spacedRowColor={spacedRowColor}
        />
      </div>
    </>
  )
}
```

```css
.table-demo-image-viewer{
  .mui-image-viewer-slide-image-wrapper{
    img{
      width: 100%;
    }
  }
}

.mui-table{
  .table-demo-current-sumarry-td,.table-demo-all-sumarry-td{
    padding: 0;
  }
}

.table-demo-current-sumarry,.table-demo-all-sumarry{
  width: 100%;
  height: 0.72rem;
  background: rgba(255,166,0,0.06);
  display: flex;
  align-items: center;
  .table-demo-sumarry-text{
    flex: 0 0 50%;
    font-weight: 400;
    font-size: .26rem;
    color: #555555;
    line-height: 1.5;
    padding: 0 0.06rem;
  }
  .table-demo-sumarry-value{
    flex: 0 0 1.2rem;
    text-align: right;
    font-weight: 400;
    font-size: .26rem;
    color: #555555;
    line-height: 1.5;
  }
}

.table-demo-all-sumarry{
  background: rgba(255,166,0,0.1);
}

```

