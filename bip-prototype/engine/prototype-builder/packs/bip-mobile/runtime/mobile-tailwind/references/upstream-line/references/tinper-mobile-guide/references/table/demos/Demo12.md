---
tags:
  - TinperMPro
  - table组件
---
# Table 表格

## 图标替换

表格-图标替换

```tsx
import React, { useState, useRef, useEffect } from 'react'
import Set from '@tinper/m-icons/lib/cjs/Set'
import Search from '@tinper/m-icons/lib/cjs/Search'
import InforCircle from '@tinper/m-icons/lib/cjs/InforCircle'
import { Tag, Toast, Popover, NavBar } from '@tinper/m'
import { Table } from 'TneTinperMProForDev'
import { makeOrderData, mockRequest } from './mockData'
import './demo.less'

export function getWidthByPercent (percent) {
  const totalWidth = document.documentElement.clientWidth;
  return totalWidth * percent
}

export const COLUMNS = [
  {
    header: '序号',
    fixed: 'left',
    headerIcons: (defaultIcon) => {
    return <>
      <InforCircle onClick={(e) => {
        e.stopPropagation()
        Toast.show({
          content: 'Hello World',
        })
      }} />
    </>},
    key: 'order',
    cell: info => info.row.index + 1,
    compact: false,
    subTotalRender: () => '小计',
    totalRender: () => '合计',
    horizontalAlign: 'center',
    size: getWidthByPercent(0.2)
  },
  {
    header: '订单编号',
    key: 'orderId',
    headerIcons: (defaultIcon) => {
      return <>
      {defaultIcon}
      <Search onClick={(e) => {
         e.stopPropagation()
        Toast.show({
          content: '点击订单编号搜索按钮',
        })
      }} />
      </>
    },
    enableSorting: true,
    size: getWidthByPercent(0.3)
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
    headerIcons: (defaultIcon) => {
      return <Popover
          content={<div style={{ display: 'flex', 'alignItems': 'center' }}>
            {defaultIcon}
            <Search onClick={(e) => {
             e.stopPropagation()
             Toast.show({
               content: '点击订单编号搜索按钮',
             })
            }} />
        </div>}
        placement='bottom'
        trigger='click'
      >
        <Set />
      </Popover>
    },
    cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    compact: false,
    enableSorting: true,
    horizontalAlign: 'center',
    size: getWidthByPercent(0.3)
  },
  {
    header: '金额',
    key: 'price',
    horizontalAlign: 'right',
    enableSorting: true,
    flexGrow: true
  }
]

export const COLUMNS2 = [
  {
    header: '序号',
    key: 'order',
    cell: info => info.row.index + 1,
    compact: false,
    subTotalRender: () => '小计',
    totalRender: () => '合计',
    horizontalAlign: 'center',
    size: getWidthByPercent(0.15)
  },
  {
    header: '订单编号',
    key: 'orderId',
    enableSorting: true,
    size: getWidthByPercent(0.22)
  },
  {
    header: '供应商',
    key: 'providerName',
    enableSorting: true,
    size: getWidthByPercent(0.18)
  },
  {
    header: '交易类型',
    key: 'transactionType',
    cell: info => <Tag color='message' fill='solid' label={{0: '普通', 1: '紧急', 2: '超期'}[info.getValue()]} />,
    compact: false,
    enableSorting: true,
    horizontalAlign: 'center',
    size: getWidthByPercent(0.22)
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
  useEffect(() => {
    if (tableRef.current) {
      tableInstance.current = tableRef.current.tableInstance
    }
  }, [tableRef])

  return (
    <>
      <div className='table-demo-container' style={{overflow: 'scroll', position: 'relative', height: '100vh'}}>
        <h3>表头图标替换</h3>
        <Table
          ref={tableRef}
          columns={COLUMNS}
          headerSticky
          headerStickyContainer='.table-demo-container'
          data={makeOrderData([10])}
          dragZoom
          paginationMode='pagination'
        />
        <h3>表格配置图标替换</h3>
        默认表格配置图标
        <Table
          ref={tableRef}
          columns={COLUMNS2}
          headerSticky
          headerStickyContainer='.table-demo-container'
          paginationMode='pagination'
          tableOption={{
            visible: true,
          }}
          data={makeOrderData([10])}
          dragZoom
        />
        自定义图标和弹窗内容
        <Table
          ref={tableRef}
          columns={COLUMNS2}
          headerSticky
          headerStickyContainer='.table-demo-container'
          paginationMode='pagination'
          tableOption={{
            visible: true,
            icon: <Set />,
            popup: {
              content: ({popupContent, close}) => {return <>
                <NavBar
                  fieldid='basic_navbar'
                  onBack={close}
                >
                  表格配置
                </NavBar>
                {popupContent}
              </>},
              bodyStyle: {width: '100%', height: '100%'},
              position: 'right'
            }
          }}
          data={makeOrderData([10])}
          dragZoom
        />
        <Table
          ref={tableRef}
          columns={COLUMNS2}
          headerSticky
          headerStickyContainer='.table-demo-container'
          paginationMode='pagination'
          tableOption={{
            visible: true,
            icon: <Set />,
            popup: {
              content: ({popupContent, close}) => {return <>
                <NavBar
                  fieldid='basic_navbar'
                  onBack={close}
                >
                  表格配置
                </NavBar>
                {popupContent}
              </>},
              bodyStyle: {width: '100%', height: '100%'},
              position: 'right'
            }
          }}
          data={makeOrderData([10])}
          dragZoom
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

