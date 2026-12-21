---
tags:
  - TinperM
  - tabs组件
---
# Tabs 标签页

## 特殊使用案例

特殊使用案例

```tsx
import React, { useRef, useState } from 'react'
import { Tabs, Swiper, Button } from '@tinper/m'
import { SwiperRef } from '../../swiper/src/iSwiper'
import classNames from 'classnames'
import { GroupIcon } from './Group.tsx'
import './demo.less'

const tabItems = [
  { key: 'o', title: '页签选项0' },
  { key: 't', title: '页签选项1' },
  { key: 'th', title: '页签选项2' },
]

const tabItems1 = [
  { key: '0', title: '页签选项0' },
  { key: '1', title: '页签选项1' },
  { key: '2', title: '页签选项2' },
  { key: '3', title: '页签选项3' },
  { key: '4', title: '页签选项4' },
  { key: '5', title: '页签选项5' },
  { key: '6', title: '超长文字页签显示6' },
  { key: '7', title: '超长文字页签显示7' },
  { key: '8', title: '超长文字页签显示8' },
]

export default () => {
  const [activeIndex, setActiveIndex] = useState(0)
  const swiperRef = useRef<SwiperRef>(null)

  const [activeIndex1, setActiveIndex1] = useState(0)
  const [visible, setVisible] = useState(false)

  const handleClick = (item) => {
    setActiveIndex1(item.key)
    setVisible(false)
  }
  return (
    <div className='tabs-demo tabs-demo2'>
      <h3>配合 Swiper 实现手势滑动</h3>
      <Tabs
        fieldid='fieldid-tabs-10'
        activeKey={tabItems[activeIndex].key}
        onChange={key => {
          const index = tabItems.findIndex(item => item.key === key)
          setActiveIndex(index)
          swiperRef.current?.swipeTo(index)
        }}
      >
        {tabItems.map(item => (
          <Tabs.Tab title={item.title} key={item.key} />
        ))}
      </Tabs>
      <Swiper
        direction='horizontal'
        loop
        indicator={() => null}
        ref={swiperRef}
        defaultIndex={activeIndex}
        onIndexChange={index => {
          setActiveIndex(index)
        }}
      >
        <Swiper.Item>
          <div className="tabs-swiper-demos">页签选项0</div>
        </Swiper.Item>
        <Swiper.Item>
          <div className="tabs-swiper-demos">页签选项1</div>
        </Swiper.Item>
        <Swiper.Item>
          <div className="tabs-swiper-demos">页签选项2</div>
        </Swiper.Item>
      </Swiper>

      <h3>拓展图标展开全部选项</h3>
      <div style={{ position: "relative" }}>
        <Tabs
          style={{ '--content-padding': '0.32rem' }}
          activeKey={tabItems1[activeIndex1].key}
          onChange={key => {
            const index = tabItems1.findIndex(item => item.key === key)
            setActiveIndex1(index)
          }}
          className="tabs-group-demo"
        >
          {tabItems1.map(item => (
            <Tabs.Tab title={item.title} key={item.key}>
              <div className="tabs-content-demo">
                {'content' + item.key}
              </div>
            </Tabs.Tab>
          ))}
        </Tabs>
        <span className="image-of-tabs-demo" onClick={() => setVisible(!visible)}><GroupIcon /></span>
        <div className="tabs-inner-wrapper" style={{ display: visible ? 'flex' : 'none' }}>
          {tabItems1.map(item => (
            <Button
              className={classNames("tabs-inner-button", { ["tabs-inner-button-active"]: Number(item.key) == activeIndex1 })}
              mode="default"
              size="small"
              onClick={() => handleClick(item)}
            >{item.title}</Button>
          ))}
        </div>
      </div>
    </div >
  )
}
```

```css
.tabs-demo {
    .mui-tabs {
        background: var(--mui-color-background);
    }

    .tabs-border-demo {
        .mui-tabs-header {
            border-bottom: solid 0.02rem var(--mui-color-border);
        }
    }
}

.tabs-demo2 {
    .mui-swiper-slide {
        background-color: var(--mui-color-background);
        box-sizing: border-box;
        padding: 0.32rem;
    }

    .tabs-swiper-demos {
        height: 1.6rem;
        color: var(--mui-color-title-text);
        display: flex;
        justify-content: center;
        align-items: center;
        font-size: 0.28rem;
        user-select: none;
        background: var(--mui-color-border);
    }

    .mui-tabs-header {
        border-bottom: solid 1px var(--mui-color-border);
    }

    .tabs-group-demo {
        .mui-tabs-header {
            padding-right: 0.68rem;
        }

        .mui-tabs-header-mask-right {
            right: 0.68rem;
            background: linear-gradient(to left,
                    var(--mui-color-background),
                    rgba(255, 255, 255, 0));
        }
    }

    .image-of-tabs-demo {
        position: absolute;
        top: 0.16rem;
        right: 0.24rem;
    }

    .tabs-inner-wrapper {
        background-color: var(--mui-color-background);
        justify-content: space-between;
        flex-wrap: wrap;
        padding: 0.32rem 0.32rem 0.08rem 0.32rem;
        position: absolute;
        top: 0.74rem;
    }

    .tabs-inner-button {
        width: calc((100% - 0.32rem) / 3);
        padding: 0.08rem 0.24rem;
        background: var(--mui-color-border);
        border-radius: 0.08rem;
        border-color: transparent;
        font-size: 0.24rem;
        line-height: 0.4rem;
        color: var(--mui-color-title-text);
        margin-bottom: 0.16rem;

        span {
            text-overflow: unset;
            white-space: unset;
        }
    }

    .tabs-inner-button-active {
        border: 1px solid var(--ynfm-color-border-tag-selector-selected, #EE2233);
        background: var(--ynfm-color-bg-tag-selector-selected, #FFE7E8);
        color: var(--mui-radio-color-text-tag-selector-selected);
    }
}

.tabs-demo3 {
    .tabs-anchor-tabsContainer {
        position: sticky;
        top: 0;
        z-index: 100;
    }

    .tabs-anchor-content {
        padding: 0.32rem;
        background-color: var(--mui-color-background);

        .bg {
            background: var(--mui-color-border);
            padding: 0.1rem;
            margin-bottom: 0.32rem;
        }
    }

    .mui-tabs-header {
        border-bottom: solid 1px var(--mui-color-border);
    }
}

.tabs-content-demo {
    background: var(--mui-color-border);
    height: 1.6rem;
    font-size: 0.28rem;
    color: var(--mui-color-title-text);
    line-height: 0.4rem;
    display: flex;
    justify-content: center;
    align-items: center;
}

.tabs-line-demo {
    background: var(--mui-color-background);
    padding-left: 0.32rem;
    padding-bottom: 0.2rem;

    .tabs-line-demo-title {
        padding: 0.2rem 0 0.1rem 0;
        color: var(--ynfm-color-text-tab-selected);
    }

    .mui-radio {
        padding-right: 0.2rem;
    }
}
```

