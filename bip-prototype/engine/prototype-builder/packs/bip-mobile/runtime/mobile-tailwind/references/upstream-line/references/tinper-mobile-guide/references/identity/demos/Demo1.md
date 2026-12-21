---
tags:
  - TinperMPro
  - identity组件
---
# Identity 证件号

## 特殊场景

Identity组件特殊场景使用示例

```tsx
import React from 'react'
import { Identity } from 'TneTinperMProForDev'
import './demo.less'

export default function Demo1() {

  return (
    <div className="identity-demo">
      <h3>禁用</h3>
      <Identity defaultValue="456789000006161288" disabled/>

      <h3>带证件类型禁用</h3>
      <Identity showIdData defaultValue="456789000006161288" disabled/>

      <h3>只读</h3>
      <Identity defaultValue="456789000006161288" readOnly/>

      <h3>带证件类型只读</h3>
      <Identity showIdData defaultValue="456789000006161288" readOnly/>

      <h3>浏览态</h3>
      <Identity defaultValue="456789000006161288" browser/>

      <h3>带证件类型浏览态</h3>
      <Identity showIdData defaultValue="456789000006161288" browser/>
    </div>
  )
}
```

```less
.identity-demo {
    .mui-identity {
        padding: .12rem .32rem;
    }

    .mui-component-browser {
        padding: .12rem .32rem;
    }
}
```

