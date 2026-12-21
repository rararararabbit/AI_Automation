---
tags:
  - TinperM
  - input组件
---
# Input 输入框

## 组件样式

Input组件样式相关示例

```tsx
import React, { Component } from 'react'
import { Input } from '@tinper/m';
import './demo.less'

export default class Demo2 extends Component {
  render() {
    return (
      <div className='input-demo'>
        <h3>内容位置</h3>
        <Input placeholder='居左对齐' textAlign='left' fieldid='fieldid-input-6'/>
        <Input placeholder='居中对齐' textAlign='center' fieldid='fieldid-input-7'/>
        <Input placeholder='居右对齐' textAlign='right' fieldid='fieldid-input-8'/>

        <h3>描边样式</h3>
        <Input placeholder='描边样式' style={{ border: '0.02rem solid #979797' }} fieldid='fieldid-input-9'/>

        <h3>下边线样式</h3>
        <Input placeholder='下边线样式' style={{ borderBottom: '0.02rem solid #979797', borderRadius: '0.08rem 0.08rem 0 0' }} fieldid='fieldid-input-10'/>

        <h3>无边线样式</h3>
        <Input placeholder='无边线样式' fieldid='fieldid-input-11'/>

        <h3>inputStyle样式</h3>
        <Input value='inputStyle样式' inputStyle={{ color: '#c4d0e7' }} fieldid='fieldid-input-12'/>
      </div>
    )
  }
}
```

```css
.input-demo .mui-input {
    margin-top: 0.12rem;
    margin-bottom: 0.12rem;
    padding: 0.12rem 0.32rem 0.12rem 0.32rem;
}

.demo0-length {
    font-size: 0.22rem;
    margin-bottom: 0.14rem;
    font-weight: 400;
    height: 0.32rem;
    line-height: 0.32rem;
    font-family: PingFangSC, PingFang SC;
}

.demo1-mode {
    color: #FF2626;
    font-size: 0.22rem;
    margin-bottom: 0.14rem;
    font-weight: 400;
    height: 0.24rem;
    line-height: 0.24rem;
    font-family: PingFangSC, PingFang SC;
}

.demo0-suffix1 {
    font-weight: 400;
    width: 0.3rem;
    height: 0.3rem;
    line-height: 0.3rem;
    font-size: 0.3rem;
    font-family: PingFangSC, PingFang SC;
}
```

