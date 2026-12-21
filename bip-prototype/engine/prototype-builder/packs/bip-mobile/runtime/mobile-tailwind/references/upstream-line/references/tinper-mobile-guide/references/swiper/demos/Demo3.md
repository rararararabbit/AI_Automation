---
tags:
  - TinperM
  - swiper组件
---
# Swiper 走马灯

## 指示器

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
      <h3>指示器颜色</h3>
      <Swiper
        indicatorProps={{
          color: 'white',
        }}
        defaultIndex={1}
      >
        {items}
      </Swiper>

      <h3>指示器在滑块外</h3>
      <Swiper
        style={{
          '--track-padding': ' 0 0 0.32rem',
        }}
      >
        {items}
      </Swiper>

      <h3>自定义指示器</h3>
      <Swiper
        indicator={(total, current) => (
          <div className='customIndicator'>
            {`${current + 1} / ${total}`}
          </div>
        )}
      >
        {items}
      </Swiper>

      <h3>无指示器</h3>
      <Swiper
        indicator={() => null}
      >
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

