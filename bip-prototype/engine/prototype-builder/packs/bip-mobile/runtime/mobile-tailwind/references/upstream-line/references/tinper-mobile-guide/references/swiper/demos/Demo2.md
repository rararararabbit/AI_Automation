---
tags:
  - TinperM
  - swiper组件
---
# Swiper 走马灯

## 非满宽滑块

```tsx
import React, { useState, useRef } from 'react'
import { Swiper, Toast, Button } from '@tinper/m';
import { SwiperRef } from '@tinper/m/lib/swiper/src'
import './demo.less'

const colors = ['#588CE9', '#18B681', '#FFA600', '#FF5735']

const items = colors.map((color, index) => (
  <Swiper.Item key={index}>
    <div
      className='demo-swiper-content'
      style={{ background: color }}
      onClick={() => {
        Toast.show(`你点击了卡片 ${index + 1}`)
      }}
    >
      {index + 1}
    </div>
  </Swiper.Item>
))

export default function Demo (){
  const ref = useRef<SwiperRef>(null)
  return (
    <>
      <h3>卡在边界</h3>
      <Swiper
        trackOffset={10}
        slideSize={80}
        style={{
          '--border-radius': '8px',
        }}
        defaultIndex={0}
      >
        {items}
      </Swiper>

      <h3>允许最后一项越过边界</h3>
      <Swiper stuckAtBoundary={false} slideSize={80} defaultIndex={3}>
        {items}
      </Swiper>

      <h3>居中显示</h3>
      <Swiper slideSize={80} trackOffset={10} stuckAtBoundary={false}>
        {items}
      </Swiper>

      <h3>居中循环</h3>
      <Swiper slideSize={70} trackOffset={15} loop stuckAtBoundary={false}>
        {items}
      </Swiper>
    </>
  )
}
```

```css
.demo-swiper-content {
  height: 2.88rem;
  opacity: 0.5;
  font-weight: 600;
  font-size: 0.96rem;
  color: #ffffff;
  display: flex;
  justify-content: center;
  align-items: center;
  font-size: 0.96rem;
  user-select: none;
  &-vertical{
    height: 100%;
  }
}

.customIndicator {
  position: absolute;
  top: 0.12rem;
  right: 0.12rem;
  background: rgba(0, 0, 0, 0.3);
  padding: 0.08rem 0.12rem;
  color: #ffffff;
  border-radius: 0.08rem;
  user-select: none;
}

.contentFull {
  height: 100vh;
  color: #ffffff;
  display: flex;
  justify-content: center;
  align-items: center;
  font-size: 0.96rem;
  user-select: none;
}

```

