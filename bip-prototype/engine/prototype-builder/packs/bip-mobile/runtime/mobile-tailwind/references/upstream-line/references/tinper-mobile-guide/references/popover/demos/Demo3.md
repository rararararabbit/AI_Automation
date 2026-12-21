---
tags:
  - TinperM
  - popover组件
---
# Popover 气泡弹出框

## Popover 带关闭按钮

Popover 带关闭按钮

```tsx
import './demo.less';
import React, { useState } from 'react'
import { Popover, Button } from '@tinper/m';
import Close from '@tinper/m-icons/lib/cjs/Close'
function SingleLine() {
  const [visible, setVisible] = useState(true)

  return (
    <Popover
      content={
        <div className='popover-demo singleLineContent'>
          <div>单行文字推荐关闭按钮居中</div>
          <div
            className='closeIcon'
            onClick={() => {
              setVisible(false)
            }}
          >
            <Close />
          </div>
        </div>
      }
      placement='bottom-start'
      mode='dark'
      visible={visible}
    >
      <Button onClick={() => {
        setVisible(v => !v)
      }}>Open Popover</Button>
    </Popover>
  )
}

function MultipleLine() {
  const [visible, setVisible] = useState(true)

  return (
    <Popover
      content={
        <div className="popover-demo multiLineContent">
          <div>
            多行文字推荐关闭按钮
            <br />
            竖直方向上居中
          </div>
          <div
            className="closeIcon"
            onClick={() => {
              setVisible(false)
            }}
          >
            <Close />
          </div>
        </div>
      }
      placement='bottom-start'
      mode='dark'
      visible={visible}
    >
      <Button onClick={() => {
        setVisible(v => !v)
      }}>Open Popover</Button>

    </Popover>
  )
}


const Demo = () => (
  <div className="popover-demo">
    <>
      <h3>单行文字推荐关闭按钮居中</h3>
      <SingleLine />
    </>
    <>
      <h3>多行文字推荐关闭按钮竖直方向上居中</h3>
      <MultipleLine />
    </>


  </div>
)

export default Demo
```

```css
.popover-demo {
  button {
    border-radius: 0.08rem;
    font-size: 0.3rem;
    padding: 0.20rem 0.40rem;
    font-weight: 400;
    margin-bottom: 0.6rem;
    text-wrap: nowrap;
  }

  .placementList {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    justify-items: center;
  }

  &.singleLineContent,
  &.multiLineContent {
    display: flex;
    justify-content: flex-start;
    align-items: center;
  }
  .closeIcon {
    font-size: 18px;
    color: #ffffff;
    opacity: 0.6;
    margin-left: 8px;
    cursor: pointer;
  }

  .imageContainer {
    margin-right: 12px;
  }

}


```

