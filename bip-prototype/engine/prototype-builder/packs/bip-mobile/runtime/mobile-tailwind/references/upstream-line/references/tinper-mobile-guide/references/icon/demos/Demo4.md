---
tags:
  - TinperM
  - icon组件
---
# Icon 图标

## 

```tsx
export const styles = {
  title: {
    fontSize: '0.3rem',
    paddingLeft: '0.24rem'
  },
  block: {
    display: 'flex',
    alignItems: 'flex-end',
    columnGap: '0.2rem',
    rowGap: '0.2rem',
    padding: '0.24rem',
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

