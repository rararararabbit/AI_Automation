---
tags:
  - TinperM
  - calendar-picker-view组件
---
# CalendarPickerView 日历选择器视图

## 选择日期范围

选择日期范围

```tsx
import React from 'react'
import { CalendarPickerView } from '@tinper/m'




export default () => {
  const onChange = (value: any) => {
    console.log(value)
  }
  return (

    <CalendarPickerView selectionMode="range" defaultValue={['2024-01-10', '2024-01-13']} onChange={onChange}/>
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

