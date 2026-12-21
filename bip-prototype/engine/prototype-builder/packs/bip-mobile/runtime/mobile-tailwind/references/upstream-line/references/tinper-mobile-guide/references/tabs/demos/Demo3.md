---
tags:
  - TinperM
  - tabs组件
---
# Tabs 标签页

## 锚点定位

锚点定位示例

```tsx
import React, { useEffect, useState } from 'react'
import { Tabs } from '@tinper/m'
import { useThrottleFn } from '@tinper/hooks'
import './demo.less'

const tabItems = [
    { key: '1', title: '第一项', text: "First paragraph. " + "React lets you build user interfaces out of individual pieces called components. ".repeat(30) },
    { key: '2', title: '第二项', text: "Second paragraph. " + "Then combine them into entire screens, pages, and apps. ".repeat(35) },
    { key: '3', title: '第三项', text: "Third paragraph. " + "React lets you build user interfaces out of individual pieces called components. ".repeat(30) },
    { key: '4', title: '第四项', text: "Fourth paragraph. " + "Then combine them into entire screens, pages, and apps. ".repeat(44) },
]

export default () => {
    const [activeKey, setActiveKey] = useState('1')
    const [tabHeight, setTabHeight] = useState(38)

    const { run: handleScroll } = useThrottleFn(
        () => {
            let currentKey = tabItems[0].key
            for (const item of tabItems) {
                const element = document.getElementById(`anchor-${item.key}`)
                const eleList = document.getElementById(`tabs-list`);
                if (!element || !eleList) continue
                const rect = element.getBoundingClientRect()
                const rectList = eleList.getBoundingClientRect().height;
                setTabHeight(rectList)
                if (rect.top <= (rectList + 2)) {
                    currentKey = item.key
                } else {
                    break
                }
            }
            setActiveKey(currentKey)
        },
        {
            leading: true,
            trailing: true,
            wait: 100,
        }
    )

    useEffect(() => {
        window.addEventListener('scroll', handleScroll)
        return () => {
            window.removeEventListener('scroll', handleScroll)
        }
    }, [])

    return (
        <div className='tabs-demo tabs-demo3'>
            <h3>锚点定位</h3>
            <div className='tabs-anchor-tabsContainer'>
                <Tabs
                    fieldid='fieldid-tabs-11'
                    activeKey={activeKey}
                    onChange={key => {
                        let firstEle = document.getElementById('anchor-1')?.getBoundingClientRect();
                        let secondEle = document.getElementById('anchor-2')?.getBoundingClientRect();
                        let thirdEle = document.getElementById('anchor-3')?.getBoundingClientRect();
                        if (firstEle && secondEle && thirdEle) {
                            const obj = {
                                '1': 0,
                                '2': firstEle.height,
                                '3': firstEle.height + secondEle.height,
                                '4': firstEle.height + secondEle.height + thirdEle.height
                            }
                            const padding = secondEle.top - firstEle.top - firstEle.height;
                            const _offsetHeight = document.getElementsByClassName("tabs-anchor-tabsContainer")[0] as HTMLElement;
                            const offsetHeight = _offsetHeight.offsetHeight;
                            const _offsetTop = document.getElementsByClassName("tabs-anchor-content")[0] as HTMLElement;
                            const offsetTop = _offsetTop.offsetTop
                            document.getElementsByTagName('html')[0].scrollTop = obj[key] + padding * Number(key) + offsetTop - offsetHeight;
                        }
                    }}
                >
                    {tabItems.map(item => (
                        <Tabs.Tab title={item.title} key={item.key} />
                    ))}
                </Tabs>
            </div>
            <div className='tabs-anchor-content'>
                {tabItems.map(item => (
                    <div key={item.key} className="bg" id={`anchor-${item.key}`}>
                        {item.text}
                    </div>
                ))}
            </div>
        </div>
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

