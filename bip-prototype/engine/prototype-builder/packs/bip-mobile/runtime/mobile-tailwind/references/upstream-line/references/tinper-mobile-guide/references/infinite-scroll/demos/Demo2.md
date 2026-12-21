---
tags:
  - TinperM
  - infinite-scroll组件
---
# InfiniteScroll 无限滚动

## 加载失败

```tsx
import React, { useState } from 'react'
import { InfiniteScroll, List } from '@tinper/m'
import { mockErrorRequest } from './mock-request'
import './demo.less'

export default function Demo0() {
  const [data, setData] = useState<String[]>([])
  const [hasMore, setHasMore] = useState(true)
  async function loadMore() {
    const append = await mockErrorRequest()
    setData(val => [...val, ...append])
    setHasMore(append.length > 0)
  }

  return (
    <>
      <h3>加载失败</h3>
      <List>
        {data.map((item, index) => (
          <List.Item key={index}>{item}</List.Item>
        ))}
      </List>
      <InfiniteScroll loadMore={loadMore} hasMore={hasMore} />
    </>
  )
}
```

```css
h3 {
  font-size: 0.28rem;
  color: #7D888D;
  padding-left: 0.24rem;
}

```

