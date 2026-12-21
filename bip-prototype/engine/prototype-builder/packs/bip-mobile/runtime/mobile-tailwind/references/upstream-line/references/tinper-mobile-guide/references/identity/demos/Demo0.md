---
tags:
  - TinperMPro
  - identity组件
---
# Identity 证件号

## 基础用法

Identity组件基础用法示例

```tsx
import React from 'react'
import { Identity } from 'TneTinperMProForDev'
import './demo.less'

export default function Demo0() {

  const dataSource = [
    { type: "证件类型1", idType: "o" },
    { type: "证件类型2", idType: "t" },
    { type: "证件类型3", idType: "th" },
  ]

  return (
    <div className="identity-demo">
      <h3>基础用法</h3>
      <Identity className="class-demo"/>

      <h3>切换证件号类型</h3>
      <Identity showIdData className="class-demo" fieldid="fff"/>

      <h3>自定义证件号类型</h3>
      <Identity showIdData dataSource={dataSource} onIdentityChange={(data) => console.log("onIdentityChange==", data)}/>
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

