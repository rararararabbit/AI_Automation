---
tags:
  - TinperM
  - tabs组件
---
# Tabs 标签页

## 基础用法

多页签基础示例

```tsx
import React from 'react'
import { Tabs, Badge, Radio } from '@tinper/m'
import './demo.less'

export default () => {
  const [decoration, setDecoration] = React.useState('1')
  const [activeLineMode, setActiveLineMode] = React.useState('1')
  const decorationMap = {
    '1': 'line',
    '2': 'dotLine',
    '3': 'thickLine',
    '4': 'gradientLine',
  }
  const activeLineModeMap = {
    '1': 'fixed',
    '2': 'full',
    '3': 'auto',
  }
  const style = {
    '--icon-size': '0.28rem',
    '--font-size': '0.3rem',
    '--gap': '0.08rem',
  }

  return (
    <div className='tabs-demo'>
      <h3>基础用法</h3>
      <Tabs fieldid='fieldid-tabs-0'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab title='页签选项' key='2' />
      </Tabs>

      <h3>均分</h3>
      <Tabs stretch fieldid='fieldid-tabs-1'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab title='页签选项' key='2' />
      </Tabs>

      <h3>自定义字号大小</h3>
      <Tabs style={{ '--active-title-font-size': '0.26rem' }} fieldid='fieldid-tabs-3'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab title='页签选项' key='2' />
      </Tabs>

      <h3>自定义样式</h3>
      <Tabs decoration='dotLine' fieldid='fieldid-tabs-4'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab title='页签选项' key='2' />
      </Tabs>

      <h3>禁用状态</h3>
      <Tabs fieldid='fieldid-tabs-5'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab title='页签选项' key='2' disabled />
      </Tabs>

      <h3>搭配 Badge</h3>
      <Tabs fieldid='fieldid-tabs-6'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab
          title={
            <Badge content="3" style={{ '--right': '-0.2rem', '--top': '0.16rem' }}>页签选项</Badge>
          }
          key='2'
        />
      </Tabs>

      <h3>超长自然滚动</h3>
      <Tabs fieldid='fieldid-tabs-7'>
        <Tabs.Tab title='页签选项' key='0' />
        <Tabs.Tab title='页签选项' key='1' />
        <Tabs.Tab title='页签选项' key='2' />
        <Tabs.Tab title='页签选项' key='3' />
        <Tabs.Tab title='页签选项' key='4' />
        <Tabs.Tab title='页签选项' key='5' />
      </Tabs>

      <h3>带内容区</h3>
      <Tabs fieldid='fieldid-tabs-8' style={{ '--content-padding': '0.32rem' }}>
        <Tabs.Tab title='页签选项' key='0'>
          <div className="tabs-content-demo">
            内容区0
          </div>
        </Tabs.Tab>
        <Tabs.Tab title='页签选项' key='1'>
          <div className="tabs-content-demo">
            内容区1
          </div>
        </Tabs.Tab>
        <Tabs.Tab title='页签选项' key='2'>
          <div className="tabs-content-demo">
            内容区2
          </div>
        </Tabs.Tab>
      </Tabs>

      <h3>带分割线</h3>
      <Tabs className='tabs-border-demo' fieldid='fieldid-tabs-9' style={{ '--content-padding': '0.32rem' }}>
        <Tabs.Tab title='页签选项' key='0'>
          <div className="tabs-content-demo">
            内容区0
          </div>
        </Tabs.Tab>
        <Tabs.Tab title='页签选项' key='1'>
          <div className="tabs-content-demo">
            内容区1
          </div>
        </Tabs.Tab>
        <Tabs.Tab title='页签选项' key='2'>
          <div className="tabs-content-demo">
            内容区2
          </div>
        </Tabs.Tab>
      </Tabs>

      <h3>下划线激活显示</h3>
      <div className='tabs-line-demo'>
        <div className='tabs-line-demo-title'>activeLineMode select：</div>
        <Radio.Group defaultValue='1' onChange={setActiveLineMode}>
          <Radio value='1' style={style}>fixed</Radio>
          <Radio value='2' style={style}>full</Radio>
          <Radio value='3' style={style}>auto</Radio>
        </Radio.Group>
      </div>
      <br />
      <div className='tabs-line-demo'>
        <div className='tabs-line-demo-title'>decoration select：</div>
        <Radio.Group defaultValue='1' onChange={setDecoration}>
          <Radio value='1' style={style}>line</Radio>
          <Radio value='2' style={style}>dotLine</Radio>
          <Radio value='3' style={style}>thickLine</Radio>
          <Radio value='4' style={style}>gradientLine</Radio>
        </Radio.Group>
      </div>
      <br />
      <Tabs fieldid='fieldid-tabs-8' style={{ '--content-padding': '0.32rem' }} decoration={decorationMap[decoration]} activeLineMode={activeLineModeMap[activeLineMode]}>
        <Tabs.Tab title='页签选项' key='0'>
          <div className="tabs-content-demo">
            内容区0
          </div>
        </Tabs.Tab>
        <Tabs.Tab title='页签选项' key='1'>
          <div className="tabs-content-demo">
            内容区1
          </div>
        </Tabs.Tab>
        <Tabs.Tab title='页签选项' key='2'>
          <div className="tabs-content-demo">
            内容区2
          </div>
        </Tabs.Tab>
      </Tabs>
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

