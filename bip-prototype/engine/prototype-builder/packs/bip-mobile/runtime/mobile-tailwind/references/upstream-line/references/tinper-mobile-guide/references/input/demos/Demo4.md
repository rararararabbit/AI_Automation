---
tags:
  - TinperM
  - input组件
---
# Input 输入框

## 组件校验

Input组件校验相关示例

```tsx
import React, { Component } from 'react'
import { Input } from '@tinper/m';
import './demo.less'

export default class Demo3 extends Component {
  onError1 = (v1: string, v2: { reg?: RegExp, text?: string }) => {
    console.log('pattern error: ', v1, v2.reg)
  }
  onError2 = (v1: string, v2: { reg?: RegExp, text?: string }) => {
    console.log('finalPattern error: ', v1, v2)
  }
  onError3 = () => {
    console.log('required error')
  }
  onError4 = (v1: string) => {
    console.log('customCheck error: customCheck should return true', v1)
  }
  customCheck = (v1: string) => v1 === 'test'
  render() {
    return (
      <div className='input-demo'>
        <h3>输入过程中的校验</h3>
        <Input placeholder='输入过程中应满足/^[0-9xX]*$/}' check onError={this.onError1} pattern={/^[0-9xX]*$/} fieldid='fieldid-input-13'/>

        <h3>输入结束的校验</h3>
        <Input placeholder='输入结束时应满足/^[0-9xX]*$/}' check onError={this.onError2} finalPattern={/^[0-9xX]*$/} fieldid='fieldid-input-14'/>

        <h3>必填校验</h3>
        <Input placeholder='必填校验' check onError={this.onError3} required defaultValue='必填' fieldid='fieldid-input-15'/>

        <h3>自定义校验规则</h3>
        <Input placeholder='输入 test 校验通过' check onError={this.onError4} customCheck={this.customCheck} fieldid='fieldid-input-16'/>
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

