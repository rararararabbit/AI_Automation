---
tags:
  - TinperMPro
  - email组件
---
## Email 属性

### API
属性 | 说明 | 类型 | 默认值 
----|-----|------|------
inputStyle | 输入框样式 | `React.CSSProperties` | `-`
showDomain | 是否显邮箱域名选择部分，配合`dataSource`使用 | `boolean` | `false`
dataSource |  邮箱域名数据源 | `EmailData[]` | `-`
dataTitle | 邮箱域名数据源弹窗的标题字段 | `string` | 邮箱域名
errorMessage | 错误提示文案 | `string` | 邮箱格式错误
onEmailClick | 点击邮箱回调，配合`readOnly`可显示默认点击效果 | `(value: string, data?: EmailData) => void` | `-`
style | 样式设置 | `React.CSSProperties` | `-`
fieldid | `dom`标识 | `string` | `-`
defaultValue | 默认值 | `string` | `-`
value | 输入值 | `string` | `-`
placeholder | 占位符 | `string` | 请输入邮箱
disabled | 是否禁用 | `boolean` | `false`
readOnly | 是否只读 | `boolean` | `false`
maxLength | 最大输入长度 | `number` | `-`
onChange | 修改后回调 | `(value: string, data?: EmailData) => void` | `-`
onFocus | 获取焦点回调 | `(value: string) => void` | `-`
onBlur | 失去焦点回调 | `(value: string) => void` | `-`
onClickClear | 点击清空按钮回调 | `(value: string) => void` | `-`
showClose | 是否打开清空按钮 | `boolean` | `false`
check | 是否需要校验 | `boolean` | `true`
customCheck | 用户自定义校验 | `(value: string, final?: boolean) => boolean` | `-`
onError | 校验失败回调 | `(value: string, pattern: { reg?: RegExp, text?: string }) => void` | `-`
onSuccess | 校验成功回调 | `(value: string) => void` | `-`
id | `input` 元素的 `id`，常用来配合 `label` 使用 | `string` | `-`
onEnterPress | 按下回车的回调 | `(e: React.KeyboardEvent<HTMLInputElement>) => void` | `-`
onlyShowClearWhenFocus | 如果为 `false`，那么输入框失去焦点后依旧会显示清除按钮(showClose配合使用) | `boolean` | `true`
name | input 的 name | `string` | `-`
className | 类名 | `string` | `-`
clsPrefix | `class`前缀 | `string` | `mui`
onDomainChange | 邮箱域名切换时回调 | `(data: EmailData) => void` | `-`
pattern | 输入过程中的校验规则 | `RegExp` | `-`
finalPattern | 输入结束的校验规则。 | `RegExp / Array<{ reg: RegExp, text: string }>` | 无邮箱后缀时，默认值为`/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9]+(\.[A-Za-z0-9-]+)*$/`，有邮箱后缀时，默认值为`/^[A-Za-z0-9_.+-]+$/`
browser | 是否开启浏览态 | `boolean` | `false`
browserStyle | 浏览态样式 | `CSSProperties` | `-`
browserClassName | 浏览态类名 | `string` | `-`

### EmailData

```ts
interface EmailData {
  type: string;
  // 可选属性
  [key: string]: any; // 允许其他任意属性
}
```
## fieldid 说明

| 场景             | 生成规则          |
| --------------- | ---------------- |
| 根元素           | fieldid + `"_email"`         |
| 邮箱域名选择区           | fieldid + `"_email_inner_input_suffix"`         |
| 错误提示           | fieldid + `"_email_inner_input_tips"`         |
| 清空按钮           | fieldid + `"_email_inner_input_clear"`         |
| 邮箱域名选择弹窗           | fieldid + `"_email_con_radio_control_popup"`         |
| 邮箱域名选择弹窗关闭按钮           | fieldid + `"_email_con_radio_control_popup_close_icon"`         |
