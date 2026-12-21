---
tags:
  - TinperMPro
  - mobile组件
---
# Mobile 手机号

## 基础用法

Mobile组件基础用法示例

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
    country_code: 86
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

export default function Demo0() {

  return (
    <div className="mobile-demo">
      <h3>基础样式</h3>
      <Mobile className="class-demo" />

      <h3>带清除按钮显示默认区号</h3>
      <Mobile showClose defaultValue={19834429091} area/>

      <h3>区号选择</h3>
      <Mobile area dataSource={dataSource} fieldid="fie" />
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

