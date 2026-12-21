---
tags:
  - TinperMPro
  - mobile组件
---
## Mobile 属性

### API
属性 | 说明 | 类型 | 默认值 
----|-----|------|------
textAlign | 文字对齐方向 | `left` / `right` / `center` | `left`
inputStyle | 输入框样式 | `React.CSSProperties` | `-`
area | 是否显示区号选择部分，为`true`时显示默认区号，可以配合`dataSource`使用 | `boolean` | `false`
dataSource | 区号数据源 | `CountryData[]` | `-`
dataTitle | 区号数据源弹窗的标题字段 | `string` | 国际区号
errorMessage | 错误提示文案 | `string` | 手机号格式错误
onTelClick | 点击区号回调，配合`readOnly`可显示默认点击效果 | `(value: string, data: object) => void` | `-`
style | 样式设置 | `React.CSSProperties` | `-`
fieldid | `dom`标识 | `string` | `-`
defaultValue | 默认值 | `string` | `-`
value | 输入值 | `string` | `-`
placeholder | 占位符 | `string` | `请输入手机号`
disabled | 是否禁用 | `boolean` | `false`
readOnly | 是否只读 | `boolean` | `false`
maxLength | 最大输入长度 | `number` | `-`
onChange | 修改后回调 | `(value: string, data: CountryData) => void` | `-`
onTelChange | 切换区号回调 | `(data: CountryData) => void` | `-`
onFocus | 获取焦点回调 | `(value: string) => void` | `-`
onBlur | 失去焦点回调 | `(value: string) => void` | `-`
onClickClear | 点击清空按钮回调 | `(value: string) => void` | `-`
showClose | 是否打开清空按钮 | `boolean` | `false`
check | 是否需要校验 | `boolean` | `true`
customCheck | 用户自定义校验，默认走`libphonenumber-js`校验 | `(value: string, final?: boolean) => boolean` | `-`
onError | 校验失败回调 | `(value: string, pattern: { reg?: RegExp, text?: string }) => void` | `-`
onSuccess | 校验成功回调 | `(value: string) => void` | `-`
id | `input` 元素的 `id`，常用来配合 `label` 使用 | `string` | `-`
onEnterPress | 按下回车的回调 | `(e: React.KeyboardEvent<HTMLInputElement>) => void` | `-`
onlyShowClearWhenFocus | 如果为 `false`，那么输入框失去焦点后依旧会显示清除按钮(showClose配合使用) | `boolean` | `true`
suffix | 右边注释 | `string` / `node` | `-`
onSuffixClick | suffix 点击事件触发的回调函数 | `(e: Object) => void` | `-`
name | input 的 name | `string` | `-`
className | 类名 | `string` | `-`
clsPrefix | `class`前缀 | `string` | `mui`
pattern | 输入过程中的校验规则 | `RegExp` | `-`
finalPattern | 输入结束的校验规则。默认值为`/^[0-9#* /\.\+\-;()]*$/`；设置区号时，当区号为`86`时，默认值校验为`/^\d{11}$/ : /^\d+$/` | `RegExp / Array<{ reg: RegExp, text: string }>` | `/^[0-9#* /\.\+\-;()]*$/`或`/^\d{11}$/ : /^\d+$/`
validate | 输入限制 | `function` | `-`
editable | 设置为`false`时，区域选择无法打开 | `boolean` | `true`
browser | 是否开启浏览态 | `boolean` | `false`
browserStyle | 浏览态样式 | `CSSProperties` | `-`
browserClassName | 浏览态类名 | `string` | `-`

### CountryData

```ts
interface CountryData {
  country: string;
  country_code: number | string;
  // 可选属性
  [key: string]: any; // 允许其他任意属性
}
```

## fieldid 说明

| 场景             | 生成规则          |
| --------------- | ---------------- |
| 根元素           | fieldid + `"_mobile"`         |
| 区号选择区           | fieldid + `"_mobile_inner_input_prefix"`         |
| 错误提示           | fieldid + `"_mobile_inner_input_tips"`         |
| 清空按钮           | fieldid + `"_mobile_inner_input_clear"`         |
| 区号选择弹窗           | fieldid + `"_mobile_con_radio_control_popup"`         |
| 区号选择弹窗关闭按钮           | fieldid + `"_mobile_con_radio_control_popup_close_icon"`         |
