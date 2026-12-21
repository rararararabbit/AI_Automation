---
tags:
  - TinperM
  - dropdown组件
---
# Dropdown 下拉菜单

## 基础用法

基础用法

```tsx
import React, { useRef } from 'react'
import { Button, Dropdown, Radio, Space } from '@tinper/m';
import './demo.less'


function RefDemo() {
  const ref = useRef(null)

  return (
    <Dropdown ref={ref}>
      <Dropdown.Item key="single" title="单选">
        <div className="dropdown-demos">
          <Radio.Group defaultValue="1">
            <Space direction="vertical" block style={{ '--gap-vertical': 0 }}>
              <Radio block value="1" >
                选项1
              </Radio>
              <Radio block value="2">
                选项2
              </Radio>
              <Radio block value="3" className="boundary">
                选项3
              </Radio>
            </Space>
          </Radio.Group>
          <div className="border flex justify-center items-center  py-1">
            <Button type="primary" className="w-full" onClick={() => ref.current?.close()}>确定</Button>
          </div>
        </div>
      </Dropdown.Item>
    </Dropdown>
  )
}

function DisableCloseDemo() {
  return (
    <Dropdown closeOnMaskClick={false}>
      <Dropdown.Item key="single" title="单选">
        <div className="dropdown-demos">
          <Radio.Group defaultValue="1">
            <Space direction="vertical" block style={{ '--gap-vertical': 0 }}>
              <Radio block value="1" >
                选项1
              </Radio>
              <Radio block value="2">
                选项2
              </Radio>
              <Radio block value="3" className="boundary">
                选项3
              </Radio>
            </Space>
          </Radio.Group>
        </div>
      </Dropdown.Item>
    </Dropdown>
  )
}


export default () => {
  return (
    <>

      <h3>避免自动关闭</h3>
      <DisableCloseDemo/>
      <h3>点击内部按钮隐藏</h3>
      <RefDemo/>


    </>
  )
}
```

```css
.dropdown-demos {

  .mui-radio-checked,
  .mui-checkbox-checked {
    background-color: var(--mui-color-fill-content);
  }

  .mui-radio,
  .mui-checkbox {
    padding: 0.24rem 0.32rem;
  }

  .boundary {
    border-bottom-left-radius: var(--mui-popup-border-radius-top-popup);
    border-bottom-right-radius: var(--mui-popup-border-radius-top-popup);
  }

  .boundary-top {
    border-top-left-radius: var(--mui-popup-border-radius-bottom-popup);
    border-top-right-radius: var(--mui-popup-border-radius-bottom-popup);
  }

  .demo-item {
    background-color: var(--mui-color-background);
    padding-top: 6px;
    padding-bottom: 6px;
    padding-left: .25rem;
    padding-right: .25rem;
  }
}


#docs-basic-components-dropdown-demo-demo1,
#docs-basic-components-dropdown-demo-demo2 {
  padding-left: 0;
  padding-right: 0;
}
```

