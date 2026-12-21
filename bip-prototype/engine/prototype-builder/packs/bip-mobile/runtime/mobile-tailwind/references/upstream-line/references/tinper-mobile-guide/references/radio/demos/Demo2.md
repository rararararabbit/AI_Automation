---
tags:
  - TinperM
  - radio组件
---
# Radio 单选框

## 浏览态

Radio 浏览态

```tsx
import React from 'react'
import { Radio, Switch, FormItemWrapper } from '@tinper/m'
import '@tinper/m-icons/lib/iconfont/iconfont.js'

import './demo1.less'

export default function Demo2() {
  const [browser, setBrowser] = React.useState(true)

  const handleChange = (checked: boolean) => {
    setBrowser(checked)
  }
  const selectData = [
    { value: 1, text: '选项一' },
    { value: 2, text: '选项二' },
    { value: 3, text: '选项三', disabled: true },
    { value: 4, text: '选项四' },
  ]

  return (
    <div className="radio-demos-browser">
      <div className="form-required-switch">
        <span>浏览态已{browser ? '开启' : '关闭'}</span>
        <Switch checked={browser} onChange={handleChange} />
      </div>
      <FormItemWrapper label='单选' readOnly={browser}>
        <div className="space-vertical">
          <Radio.Group defaultValue='2' browser={browser}>
            <Radio value='1'>第一项</Radio>
            <Radio value='2'>第二项</Radio>
            <Radio value='3'>第三项</Radio>
          </Radio.Group>
        </div>
      </FormItemWrapper>
      <br />
      <FormItemWrapper label='单行单选' readOnly={browser}>
        <Radio.Control dataSource={selectData} label='单选框' mode='list' showCloseButton title="标题文本" browser={browser} />
      </FormItemWrapper>
      <FormItemWrapper label='单行单选平铺' readOnly={browser} className="demo-baseline">
        <Radio.Control dataSource={selectData} label='单选框' mode='list' showCloseButton title="标题文本" browser={browser} browserShow />
      </FormItemWrapper>
      <FormItemWrapper label='单行多选' readOnly={browser}>
        <Radio.Control dataSource={selectData} label='单选框' mode='list' multiple title="标题文本" browser={browser} />
      </FormItemWrapper>
      <FormItemWrapper label='tag平铺多选' readOnly={browser} className="demo-baseline">
        <Radio.Control dataSource={selectData} label='tag模式' mode='tag' multiple browserShow browser={browser} />
      </FormItemWrapper>
      <FormItemWrapper label='tag多选' readOnly={browser} >
        <Radio.Control dataSource={selectData} label='tag模式' mode='tag' multiple browser={browser}/>
      </FormItemWrapper>
    </div>
  )
}
```

