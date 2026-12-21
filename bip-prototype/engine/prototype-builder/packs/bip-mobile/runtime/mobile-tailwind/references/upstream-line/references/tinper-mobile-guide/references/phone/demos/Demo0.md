---
tags:
  - TinperMPro
  - phone组件
---
# Phone 电话

## 基础用法

Phone组件基础用法示例

```tsx
import React from 'react'
import { Phone } from 'TneTinperMProForDev'
import './demo.less'

export default function Demo0() {

  return (
    <div className="phone-demo">
      <h3>基础样式</h3>
      <Phone className="class-demo" />

      <h3>带分机号</h3>
      <Phone noExtension={false} />

      <h3>带清除按钮</h3>
      <Phone noExtension={false} defaultValue={{ H: "3237865123", E: "4314" }} className="class-demo" showClose onClickClear={(val) => console.log("onClickClear=>", val)}/>

    </div>
  )
}
```

```less
.phone-demo {
    .mui-phone {
        padding: .12rem .32rem;
    }

    .mui-component-browser {
        padding: .12rem .32rem;
    }
}
```

