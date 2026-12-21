---
tags:
  - TinperMPro
  - mobile组件
---
# Mobile 手机号

## 特殊场景

Mobile组件特殊场景使用示例

```tsx
import React from 'react'
import { Mobile } from 'TneTinperMProForDev'
import './demo.less'

const dataSource = [
  {
    country: '韩国',
    country_code: 82
  }, {
    country: '中国香港',
    country_code: 852,
  }, {
    country: '中国台湾',
    country_code: 886,
  }, {
    country: '中国',
    country_code: 86,
  }, {
    country: '美国',
    country_code: 1
  }, {
    country: '新西兰',
    country_code: 64
  }, {
    country: '加拿大',
    country_code: 1
  }, {
    country: '德国',
    country_code: 49
  }, {
    country: '利比亚',
    country_code: 218
  }, {
    country: '澳大利亚',
    country_code: 61
  }
]

export default function Demo1() {
  return (
    <div className="mobile-demo">
      <h3>默认格式校验</h3>
      <Mobile defaultValue={"1983442="} />

      <h3>自定义错误提示内容</h3>
      <Mobile defaultValue={"1983442="} errorMessage="自定义错误信息" />

      <h3>禁用</h3>
      <Mobile disabled defaultValue={19834429091} />

      <h3>只读</h3>
      <Mobile readOnly defaultValue={19834429091} />

      <h3>可点击只读</h3>
      <Mobile readOnly defaultValue={19834429091} onTelClick={(a: string, b: any) => console.log("onTelClick==", a, b)} />

      <h3>带区号只读</h3>
      <Mobile readOnly defaultValue={19834429091} area dataSource={dataSource} />

      <h3>带区号可点击只读</h3>
      <Mobile readOnly defaultValue={19834429091} area dataSource={dataSource} onTelClick={(a: string, b: any) => console.log("onTelClick==", a, b)} />

      <h3>浏览态</h3>
      <Mobile browser defaultValue={19834429091} />
      <br />
      <Mobile browser defaultValue={19834429091} area dataSource={dataSource} />
    </div>
  )
}
```

```less
.mobile-demo {
    .mui-mobile {
        padding: .12rem .32rem;
    }

    .mui-component-browser {
        padding: .12rem .32rem;
    }
}
```

