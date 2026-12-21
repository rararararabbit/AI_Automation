---
tags:
  - TinperMPro
  - identity组件
---
## Identity 属性

### API
属性 | 说明 | 类型 | 默认值 
----|-----|------|------
defaultValue | 默认值 | `string` | `-`
value | 输入值 | `string` | `-`
fieldid | `dom`标识 | `string` | `-`
className | 类名 | `string` | `-`
clsPrefix | `class`前缀 | `string` | `mui`
id | `input` 元素的 `id`，常用来配合 `label` 使用 | `string` | `-`
style | 样式设置 | `React.CSSProperties` | `-`
placeholder | 占位符 | `string` | 请输入证件号
disabled | 是否禁用 | `boolean` | `false`
readOnly | 是否只读 | `boolean` | `false`
maxLength | 最大输入长度 | `number` | `-`
showClose | 是否打开清空按钮 | `boolean` | `false`
dataTitle | 证件号类型数据源弹窗的标题字段 | `string` | 证件类型
name | input 的 name | `string` | `-`
showIdData | 是否显示证件号类型，配合`dataSource`使用 | `boolean` | `false`
dataSource |  证件号类型数据源 | `IdentityData[]` | `defaultDataSource`
check | 是否需要校验 | `boolean` | `true`
customCheck | 用户自定义校验 | `(value: string, final?: boolean) => boolean` | `-`
pattern | 输入过程中的校验规则。在默认的`dataSource`中，只有根据`idType`判断出为身份证和银行卡时有默认值 | `RegExp` | `idType`为`IdCard`时，默认值为`/^[0-9xX]{0,18}$/`；`idType`为`BankCard`时，默认值为`/^[0-9]{0,20}$/`
finalPattern | 输入结束的校验规则。 | `RegExp` | 默认的思想家证件号对应的默认校验规则详见`DefaultRegx`
errorMessage | 错误提示文案 | `string` | 证件号格式错误
onlyShowClearWhenFocus | 如果为 `false`，那么输入框失去焦点后依旧会显示清除按钮(showClose配合使用) | `boolean` | `true`
onIdentityChange | 证件号类型切换时回调 | `(data: IdentityData) => void` | `-`
onChange | 修改后回调 | `(value: string, data?: IdentityData) => void` | `-`
onFocus | 获取焦点回调 | `(value: string) => void` | `-`
onBlur | 失去焦点回调 | `(value: string) => void` | `-`
onClickClear | 点击清空按钮回调 | `(value: string) => void` | `-`
onError | 校验失败回调 | `(value: string, pattern: { reg?: RegExp, text?: string }) => void` | `-`
onSuccess | 校验成功回调 | `(value: string) => void` | `-`
onEnterPress | 按下回车的回调 | `(e: React.KeyboardEvent<HTMLInputElement>) => void` | `-`
hiddenTypes | 隐藏哪些默认证件号类型，数组中`1`-`4`分别对应隐藏四项默认证件号 | `Array` | `-`
selectType | 选中的证件号类型，数组中`1`-`4`分别对应隐藏四项默认证件号 | `string` | `-`
browser | 是否开启浏览态 | `boolean` | `false`
browserStyle | 浏览态样式 | `CSSProperties` | `-`
browserClassName | 浏览态类名 | `string` | `-`

### IdentityData

```ts
interface IdentityData {
  type: string;
  idType: string; // “1”-“4”分别指代身份证、军官证、护照、银行卡
  // 可选属性
  [key: string]: any; // 允许其他任意属性
}
```

### defaultIdDataSource

```ts
const defaultIdDataSource = [
  { type: "身份证", idType: "1" },
  { type: "军官证", idType: "2" },
  { type: "护照", idType: "3" },
  { type: "银行卡", idType: "4" }
]
```

### DefaultRegx

```ts
const IdCardDefaultRegx = /^[1-9]\d{5}(?:18|19|20)\d{2}(?:(?:0[1-9])|(?:1[0-2]))(?:(?:[0-2][1-9])|10|20|30|31)\d{3}[0-9Xx]$/  
const militaryDefaultRegx = /^[\u4E00-\u9FA5](字第)([0-9a-zA-Z]{4,8})(号?)$/
const passportDefaultRegx = /^([a-zA-z]|[0-9]){9}$/
const bankCardDefaultRegx = /^[0-9]{0,20}$/
```


## fieldid 说明

| 场景             | 生成规则          |
| --------------- | ---------------- |
| 根元素           | fieldid + `"_identity"`         |
| 证件号类型选择区           | fieldid + `"_identity_inner_input_prefix"`         |
| 错误提示           | fieldid + `"_indentity_inner_input_tips"`         |
| 清空按钮           | fieldid + `"_identity_inner_input_clear"`         |
| 证件号类型选择弹窗           | fieldid + `"_identity_con_radio_control_popup"`         |
| 证件号类型选择弹窗关闭按钮           | fieldid + `"_identity_con_radio_control_popup_close_icon"`         |
