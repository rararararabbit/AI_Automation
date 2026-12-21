---
tags:
  - TinperM
  - input-number组件
---
# InputNumber 数字输入框

## 组件状态及组件样式

InputNumber 组件状态及组件样式相关示例

```tsx
import React, { Component } from 'react'
import { InputNumber, Switch, FormItemWrapper } from '@tinper/m';
import './demo.less'

export default class Demo2 extends Component<any, { browser: boolean }> {
  constructor(props: any) {
    super(props);
    this.state = {
      browser: true
    }
  }
  handleChange = (checked: boolean) => {
    this.setState({ browser: checked })
  }

  render() {
    const { browser } = this.state;
    return (
      <div className='input-number-demo'>
        <h3>禁用</h3>
        <InputNumber defaultValue={9999} disabled />

        <h3>只读</h3>
        <InputNumber defaultValue={899} readOnly />

        <h3>浏览</h3>
        <div className="form-required-switch">
          <span>浏览态已{browser ? '开启' : '关闭'}</span>
          <Switch checked={browser} onChange={this.handleChange} />
        </div>
        <FormItemWrapper label='默认场景' readOnly={browser}>
          <InputNumber placeholder='请输入' browser={browser} defaultValue="1234567" />
        </FormItemWrapper>
        <FormItemWrapper label='带格式场景' readOnly={browser}>
          <InputNumber placeholder='请输入' toThousands browser={browser} defaultValue="1234567890.12" />
        </FormItemWrapper>
        <FormItemWrapper label='带数量级' readOnly={browser}>
          <InputNumber placeholder='请输入' showUnit browser={browser} defaultValue="1234567890" />
        </FormItemWrapper>
        <FormItemWrapper label='带前后缀' readOnly={browser}>
          <InputNumber placeholder='请输入' addonBefore='¥' addonAfter='*' browser={browser} defaultValue="1234567890" />
        </FormItemWrapper>
        <FormItemWrapper label='文字大写' readOnly={browser}>
          <InputNumber placeholder='请输入' browser={browser} defaultValue="1234567" showAmountInWords/>
        </FormItemWrapper>
        <FormItemWrapper label='文字大写2' readOnly={browser}>
          <InputNumber placeholder='请输入' showUnit browser={browser} defaultValue="1234567890" showAmountInWords/>
        </FormItemWrapper>

        <h3>内容位置</h3>
        <InputNumber align='left' placeholder='居左对齐' />
        <br />
        <InputNumber align='center' placeholder='居中对齐' />
        <br />
        <InputNumber align='right' placeholder='居右对齐' />
      </div>
    )
  }
}
```

```css
.input-number-demo {
    .mui-input-number {
        padding: 0.12rem 0.32rem 0.12rem 0.32rem;
    }
}
```

