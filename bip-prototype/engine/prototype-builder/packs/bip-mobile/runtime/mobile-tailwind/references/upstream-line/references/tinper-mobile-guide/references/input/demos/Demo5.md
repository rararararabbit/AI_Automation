---
tags:
  - TinperM
  - input组件
---
# Input 输入框

## 浏览态

Input组件浏览态相关示例

```tsx
import React, { Component } from 'react'
import { Switch, Input, FormItemWrapper } from '@tinper/m';
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import './demo.less'

export default class Demo4 extends Component<any, { browser: boolean }> {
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
            <div>
                <div className="form-required-switch">
                    <span>浏览态已{browser ? '开启' : '关闭'}</span>
                    <Switch checked={browser} onChange={this.handleChange} />
                </div>
                <FormItemWrapper label='默认场景' readOnly={browser}>
                    <Input placeholder='请输入' browser={browser} defaultValue="李三四" />
                </FormItemWrapper>
                <FormItemWrapper label='带前后缀' readOnly={browser}>
                    <Input placeholder='请输入' prefix="@" suffix="*" browser={browser} defaultValue="1234567890" />
                </FormItemWrapper>

                 <h3>上下布局场景</h3>
                <FormItemWrapper singleLine={false} label='默认场景' readOnly={browser}>
                    <Input placeholder='请输入' browser={browser} defaultValue="李三四" />
                </FormItemWrapper>
                <FormItemWrapper singleLine={false} label='带前后缀' readOnly={browser}>
                    <Input placeholder='请输入' prefix="@" suffix="*" browser={browser} defaultValue="1234567890" />
                </FormItemWrapper>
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

