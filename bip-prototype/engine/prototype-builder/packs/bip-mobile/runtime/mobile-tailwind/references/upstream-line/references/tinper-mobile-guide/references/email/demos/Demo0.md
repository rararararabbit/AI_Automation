---
tags:
  - TinperMPro
  - email组件
---
# Email 邮箱

## 基础用法

Email组件基础用法示例

```tsx
import React from 'react'
import { Email } from 'TneTinperMProForDev'
import './demo.less'

const dataSource = [
  {
    type: '@yonyou.com'
  }, {
    type: '@qq.com',
  }, {
    type: '@163.com',
  }
]

export default function Demo0() {

  return (
    <div className="email-demo">
      <h3>基础样式</h3>
      <Email className="class-demo" />

      <h3>预置可选后缀</h3>
      <Email defaultValue="zhangchongw" fieldid="ghg" showClose showDomain dataSource={dataSource} onDomainChange={(data) => console.log("onDomainChange", data)} />
    </div>
  )
}
```

```less
.email-demo {
    .mui-email {
        padding: .12rem .32rem;
    }
    .mui-component-browser {
        padding: .12rem .32rem;
    }
}
```

