---
tags:
  - TinperM
  - hyperlinks组件
---
# Hyperlinks 超链接

## 基础用法

```tsx
import { Hyperlinks } from '@tinper/m';
import { useState } from 'react';
import './demo.less';

function BasicUsage(props: any) {
  const [value, setValue] = useState()
  return (
    <Hyperlinks
      {...props}
      className="px-2"
      value={value}
      onChange={v => {
        setValue(JSON.parse(v))
      }}
      onBlur={value1 => {
        console.log('onBlur', value1)
      }}
      onFocus={value1 => {
        console.log('onFocus', value1)
      }}
      linkAddressPlaceholder="请输入网址链接"
      linkTextPlaceholder="请输入网址名称"
    />
  );
}

function DataDisplay() {
  return (
    <Hyperlinks
      className="px-2"
      onChange={console.log}
      defaultValue={{
        linkAddress: "https://yonbip.yonyou.com/web/#/item/project/",
        linkText: "yonyou web",
      }}
      linkAddressPlaceholder="请输入网址链接"
      linkTextPlaceholder="请输入网址名称"
    />
  );
}

function Disabled() {
  return (
    <Hyperlinks
      className="px-2"
      defaultValue={{
        linkAddress: "https://yonbip.yonyou.com/web/#/item/project/",
        protocol: "https:",
        linkText: "yonyou web",
      }}
      disabled
      linkAddressPlaceholder="请输入网址链接"
      linkTextPlaceholder="请输入网址名称"
    />
  );
}

function ReadOnly() {
  return (
    <Hyperlinks
      className="px-2"
      defaultValue={{
        linkAddress: "https://yonbip.yonyou.com/web/#/item/project/",
        protocol: "https:",
        linkText: "yonyou web",
      }}
      readOnly
      linkAddressPlaceholder="请输入网址链接"
      linkTextPlaceholder="请输入网址名称"
    />
  );
}

function Browser() {
  return (
    <div className="demo-block">
      <Hyperlinks
        defaultValue={{
          linkAddress: "https://yondesign.yonyou.com/homepage/#/",
          protocol: "https:",
          linkText: "yonyou web ",
        }}
        browser
        linkAddressPlaceholder="请输入网址链接"
        linkTextPlaceholder="请输入网址名称"
      />
    </div>
  );
}

function BrowserMultLine() {
  return (
    <div className="demo-block">
      <Hyperlinks
        defaultValue={{
          linkAddress: "https://yondesign.yonyou.com/homepage/#/",
          protocol: "https:",
          linkText:
            "为了全面提升用户体验，设计赋能业务，我们提供了更多维的设计规范，帮助用户打造更好的产品。",
        }}
        browser
        linkAddressPlaceholder="请输入网址链接"
        linkTextPlaceholder="请输入网址名称"
      />
    </div>
  );
}

export default function Demo() {
  return (
    <div className="hyperlinks-demo">
      <>
        <h3>基础用法</h3>
        <BasicUsage />
      </>
      <>
        <h3>数据显示</h3>
        <DataDisplay />
      </>
      <>
        <h3>无协议</h3>
        <BasicUsage hideProtocol />
      </>
      <>
        <h3>无文本</h3>
        <BasicUsage hideText />
      </>
      <>
        <h3>禁用</h3>
        <Disabled />
      </>
      <>
        <h3>只读</h3>
        <ReadOnly />
      </>
      <>
        <h3>浏览态</h3>
        <Browser />
      </>
      <>
        <h3>浏览态多行</h3>
        <BrowserMultLine />
      </>
    </div>
  );
}
```

```css
.hyperlinks-demo {
    .demo-block {
        display: flex;
        align-items: center;
        gap: .5rem;
        background-color: var(--mui-color-background);
        padding-left: .25rem;
        padding-right: .25rem;
        padding-top: 6px;
        padding-bottom: 6px;
    }
}

.px-2 {
    padding-left:0.5rem;
    padding-right:0.5rem;
}
```

