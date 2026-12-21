---
tags:
  - TinperM
  - calendar-picker-view组件
---
# CalendarPickerView 日历选择器视图

## 自定义文案

自定义文案

```tsx
import React from 'react'
import { CalendarPickerView } from '@tinper/m'




export default () => {

  const renderBottom = (date: Date) =>
    [0, 6].includes(date.getDay()) && "周末";
  const renderDate = (date: Date) => date.getDate().toString().padStart(2, '0')
  const renderTop = (date: Date) => date.getDay() === 1 && '工作日'

  return (

    <CalendarPickerView title="请选择日期" weekStartsOn="Monday" selectionMode="range" renderTop={renderTop} renderBottom={renderBottom} renderDate={renderDate} />
  )
}
```

```css
.calendar-picker-view-demo {
  button {
    background: #FFFFFF;
    border-radius: 0.08rem;
    border: 0.03rem solid #D0D0D0;
    font-size: 0.3rem;
    color: #111111;
    padding: 0.18rem 0.56rem;
    margin-right: 0.4rem;
    font-weight: 400;
    margin-bottom: 0.6rem;
  }
  h3 {
    font-size: 0.36rem;
    color: #7D888D;
    font-weight: 400;
    margin-bottom: 0.24rem;
  }
}


```

