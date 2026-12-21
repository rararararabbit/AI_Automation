---
tags:
  - TinperM
  - icon组件
---
# Icon 图标

## 按需使用

图标使用

```tsx
import React, { Component } from 'react'
import Heart from '@tinper/m-icons/lib/cjs/Heart'
import { styles } from './demoStyles'
export default class Demo1 extends Component {
  render () {
    return (
      <>
        <h3 style={styles.title}>基础用法</h3>
        <div style={styles.block} >
          <Heart fieldid='icon_import1' style={{ width: '0.48rem', height: '0.48rem' }} onClick={() => console.log('icon click')} />
        </div>
        <h3 style={styles.title}>图标颜色</h3>
        <div style={styles.block} >
          <Heart fieldid='icon_import2' style={{ color: '#EE2233', width: '0.48rem', height: '0.48rem' }} />
          <Heart fieldid='icon_import3' style={{ color: '#F59E0D', width: '0.48rem', height: '0.48rem' }} />
          <Heart fieldid='icon_import4' style={{ color: '#3B82F6', width: '0.48rem', height: '0.48rem' }} />
        </div>
        <h3 style={styles.title}>图标大小</h3>
        <div style={styles.block} >
          <Heart fieldid='icon_import5' style={{ width: '0.32rem', height: '0.32rem' }} />
          <Heart fieldid='icon_import6' style={{ width: '0.48rem', height: '0.48rem' }}/>
          <Heart fieldid='icon_import7' style={{ width: '0.64rem', height: '0.64rem' }}/>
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

