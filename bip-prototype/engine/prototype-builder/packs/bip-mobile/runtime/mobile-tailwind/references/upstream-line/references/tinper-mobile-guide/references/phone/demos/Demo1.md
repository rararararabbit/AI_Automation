---
tags:
  - TinperMPro
  - phone组件
---
# Phone 电话

## 特殊场景

Phone组件特殊场景使用示例

```tsx
import React from 'react'
import { Phone } from 'TneTinperMProForDev'
import './demo.less'


export default function Demo1() {

  return (
    <div className="phone-demo">
      <h3>禁用</h3>
      <Phone disabled className="class-demo" defaultValue={{ H: "1234567", E: "007" }} />

      <h3>只读</h3>
      <Phone readOnly className="class-demo" defaultValue={{ H: "123452267", E: "007" }} noExtension={false}/>

      <h3>可点击只读</h3>
      <Phone readOnly onPhoneClick={(val, obj1) => console.log("onPhoneClick=>", val, obj1)} className="class-demo" defaultValue={{ H: "1234567", E: "007" }} noExtension={false} />
      
      <h3>浏览态</h3>
      <Phone showDomestic={false} defaultValue={{ H: "1234567", E: "007" }} browser/>
      <br />
      <Phone defaultValue={{ H: "1234567", E: "007" }} browser/>
      <br />
      <Phone showDomestic={false} noExtension={false} defaultValue={{ H: "1234567", E: "007" }} browser/>
      <br />
      <Phone noExtension={false} defaultValue={{ H: "1234567", E: "007" }} browser/>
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

