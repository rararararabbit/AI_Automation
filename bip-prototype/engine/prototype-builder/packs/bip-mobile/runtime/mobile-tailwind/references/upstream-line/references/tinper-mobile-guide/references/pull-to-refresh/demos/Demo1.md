---
tags:
  - TinperM
  - pull-to-refresh组件
---
# PullToRefresh 下拉刷新

## 基础用法

```tsx
import React, { useState } from 'react'
import { PullToRefresh, List } from '@tinper/m'
import { sleep } from '@utils/Sleeps'

const pageSize = 4
function getNextData(start: number = 0) {
  const ret: string[] = []
  for (let i = start; i < start + pageSize; i++) {
    ret.unshift(`${i + 1}`)
  }
  return ret
}

export default () => {
  const [index, setIndex] = useState(0)
  const [data, setData] = useState(() => getNextData(index))
  return (
    <div className='demo-wrapper'>
      <h3>基础用法</h3>
      <PullToRefresh
      onRefresh={async () => {
        await sleep(1000)
        setData([...getNextData(index + pageSize), ...data])
        setIndex(index + pageSize)
      }}
    >
      <List>
        {data.map((item, index) => (
          <List.Item key={index}>{item}</List.Item>
        ))}
      </List>
    </PullToRefresh>
    </div>
  )
}
```

```css
h3 {
  font-size: 0.28rem;
  color: #7D888D;
  padding-left: 0.24rem;
}
.demo-wrapper{
  height: 100%;
}

```

