---
tags:
  - TinperM
  - date-time-picker组件
---
# DateTimePicker 日期时间选择器

## 日期格式

日期格式

```tsx
import React from 'react'
import { DateTimePicker } from '@tinper/m'
import { format } from 'date-fns/fp';
import './demo.less'

const Demo = () => (
  <div className="datetimepicker-demo">
    <h3>yyyy/MM/dd</h3>
    <DateTimePicker  className="demo-block" format={format('yyyy/MM/dd')} />
    <h3>yyyy.MM.dd</h3>
    <DateTimePicker className="demo-block"  format={format('yyyy.MM.dd')} />
    <h3>MM-dd-yyyy</h3>
    <DateTimePicker className="demo-block" format={format('MM-dd-yyyy')} />
    <h3>dd-MM-yyyy</h3>
    <DateTimePicker className="demo-block" format={format('dd-MM-yyyy')} />


  </div>
)

export default Demo
```

```css
.datetimepicker-demo {
    .demo-block {
        display: flex;
        align-items: center;
        gap: .5rem;
        background-color: var(--mui-color-background);
        padding-left: .25rem;
        padding-right: .25rem;
        padding-top: 6px;
        padding-bottom: 6px;
    }
}
```

