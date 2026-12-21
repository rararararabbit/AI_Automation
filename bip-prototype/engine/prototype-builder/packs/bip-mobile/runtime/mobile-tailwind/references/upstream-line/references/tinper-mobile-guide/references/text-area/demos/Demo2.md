---
tags:
  - TinperM
  - text-area组件
---
# TextArea 多行文本框

## 各种状态

多行文本框状态示例

```tsx
import React, { Component } from 'react'
import { Switch, TextArea, FormItemWrapper } from '@tinper/m';
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import './demo.less'

export default class Demo1 extends Component<any, { browser: boolean }> {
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
                <div className='text-area-demo'>
                    <h3>禁用态</h3>
                    <div className="textarea-demos-wrapper">
                        <TextArea
                            placeholder='请输入内容'
                            defaultValue={'疏影横斜水清浅，暗香浮动月黄昏'}
                            disabled
                            fieldid='fieldid-text-area-5'
                        />
                    </div>

                    <h3>只读态</h3>
                    <div className="textarea-demos-wrapper">
                        <TextArea
                            placeholder='请输入内容'
                            value={'疏影横斜水清浅，暗香浮动月黄昏'}
                            readOnly
                            fieldid='fieldid-text-area-6'
                        />
                    </div>
                </div>

                <h3>浏览态</h3>
                <div className="form-required-switch">
                    <span>浏览态已{browser ? '开启' : '关闭'}</span>
                    <Switch checked={browser} onChange={this.handleChange} />
                </div>
                <FormItemWrapper label='默认场景' readOnly={browser}>
                    <TextArea placeholder='请输入' browser={browser} defaultValue="多行文本框浏览态示例多行文本框浏览态示例多行文本框浏览态示例多行文本框浏览态示例" />
                </FormItemWrapper>
            </div>
        )
    }
}
```

```css
.text-area-demo {
    .textarea-demos-wrapper {
        padding: 0.22rem 0.32rem;
        background: var(--ynfm-color-bg-textarea);
    }
}
```

