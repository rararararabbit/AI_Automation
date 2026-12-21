---
tags:
  - TinperM
  - icon组件
---
# Icon 图标

## Icon使用

Icon使用

```tsx
import React, { Component } from 'react'
import { Icon } from '@tinper/m'
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import { styles } from './demoStyles'
export default class Demo2 extends Component {
  render () {
    return (
      <>
        <h3 style={styles.title}>基础用法</h3>
        <div style={styles.block} >
          <Icon fieldid='icon_1' type='archeart' onClick={() => console.log('icon click')} />
        </div>
        <h3 style={styles.title}>图标颜色</h3>
        <div style={styles.block} >
          <Icon fieldid='icon_2' type='archeart' color='#EE2233'/>
          <Icon fieldid='icon_3' type='archeart' color='#F59E0D'/>
          <Icon fieldid='icon_4' type='archeart' color='#3B82F6'/>
        </div>
        <h3 style={styles.title}>图标大小</h3>
        <div style={styles.block} >
          <Icon fieldid='icon_5' type='archeart' size='sm'/>
          <Icon fieldid='icon_6' type='archeart' size='md'/>
          <Icon fieldid='icon_7' type='archeart' size='lg'/>
        </div>
      </>

    )
  }
}
```

```css
body{
  height: 100%;
  .select-copy-type{
    input[type="radio"] {
      margin: 0;
      &:checked{
        border-color: #ee2233;
      }
      &:focus{
        border-color: #ee2233;
      }
    }
    label{
      line-height: normal;
      color: #7D888D;
      font-size: 16px;
      font-weight: 500;
      margin-left: 10px;
      margin-right: 20px;
    }
  }
  .icon_lists{
      display: flex;
      flex-wrap: wrap;
      background: white;
      column-gap: 20px;
      row-gap: 20px;
      .dib{
        display: flex;
        height: 130px;
        width: 145px;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        text-align: center;
        &:hover{
          background: #ddd;
        }
        .id{
          width: 100%;
          font-size: 12px;
          color: #888;
          overflow: hidden;
        }
        .code-name{
          width: 100%;
          font-size: 12px;
          color: #555;
          overflow: hidden;
        }
      }
  }
  #icon-copy-toast{
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translateX(-50%);
    background-color: rgba(0, 0, 0, 0.8);
    color: #fff;
    padding: 10px 20px;
    border-radius: 4px;
    font-size: 16px;
    display: none;
    z-index: 999;
  }
}

```

