---
tags:
  - TinperMPro
  - phone组件
---
## Phone 属性

### API
属性 | 说明 | 类型 | 默认值 
----|-----|------|------
defaultValue | 默认值，`H`表示主机号值，`E`表示分机号值 | `{H: string, E: string}` | `-`
value | 输入值，`H`表示主机号值，`E`表示分机号值 | `{H: string, E: string}` | `-`
fieldid | `dom`标识 | `string` | `-`
className | 类名 | `string` | `-`
clsPrefix | `class`前缀 | `string` | `mui`
style | 样式设置 | `React.CSSProperties` | `-`
showDomestic | 是否显示国内区号，配合`domesticSource`设置显示区号内容 | `boolean` | `true`
domesticSource | 国内区号数据源 | `RegionData[]` | `-`
disabled | 禁用 | `boolean` | `false`
readOnly | 只读 | `boolean` | `false`
textAlign | 文字对齐方向 | `left` / `right` / `center` | `left`
firstMaxLength | 主机号最大输入长度 | `number` | `-`
lastMaxLength | 分机号最大输入长度 | `number` | `-`
showClose | 是否打开清空按钮 | `boolean` | `false`
dataDomesticTitle | 国内区号数据源弹窗的标题字段 | `string` | 国内区号
noExtension | 是否不显示分区号 | `boolean` | `true`
swapOrder | 是否要调换主机号分机号位置。只有在`noExtension`为`false`时，才有效 | `boolean` | `false`
onChange | 输入值变化回调函数 | `(value: {H: string, E: string}, type: "H" / "E", obj1?: RegionData) => void` | `-`
onFocus | 聚焦输入框回调函数 | `(value: {H: string, E: string}, type: "H" / "E", obj1?: RegionData) => void` | `-`
onBlur | 输入框失焦回调函数 | `(value: {H: string, E: string}, type: "H" / "E", obj1?: RegionData) => void` | `-`
onClickClear | 清空输入框回调函数 | `(value: string) => void` | `-`
onPhoneClick | 点击电话号回调，配合`readOnly`可显示默认点击效果 | `(value: {H: string, E: string}, obj1: RegionData) => void` | `-`
check | 是否开启校验 | `boolean` | `false`
required | 是否必填 | `{H: boolean, E: boolean}` | `-`
pattern | 输入过程中的校验规则 | `{H: RegExp, E: RegExp}` | `-`
finalPattern | 输入结束的校验规则 | `{H: RegExp / Array<{ reg: RegExp, text: string }>, E: RegExp / Array<{ reg: RegExp, text: string }>}` | `-`
customCheck | 用户自定义校验 | `{H: (value: string, final?: boolean) => boolean, E: (value: string, final?: boolean) => boolean}` | `-`
onInternationalChange | 国际区号切换回调函数 | `(data: any) => void` | `-`
onDomesticChange | 国内区号切换回调函数 | `(data: any) => void` | `-`
onError | 检验失败回调函数 | `(temp: string) => void` | `-`
onSuccess | 校验成功回调函数，只有两个输入框都校验成功才会触发 | `(value?: {H: string, E: string}, obj1?: RegionData) => void` | `-`
validate | 输入限制 | `function` | `-`
placeholder | 占位符 | `{H: '', E: ''}` | `-`
editable | 设置为`false`时，区域选择无法打开 | `boolean` | `true`
browser | 是否开启浏览态 | `boolean` | `false`
browserStyle | 浏览态样式 | `CSSProperties` | `-`
browserClassName | 浏览态类名 | `string` | `-`

### RegionData

```ts
interface RegionData {
  cityName: string;
  code: number | string;
  // 可选属性
  [key: string]: any; // 允许其他任意属性
}
```

## fieldid 说明

| 场景             | 生成规则          |
| --------------- | ---------------- |
| 根元素           | fieldid + `"_phone"`         |
| 国际区号区域           | fieldid + `"_phone_inter"`         |
| 国内区号区域           | fieldid + `"_phone_dome"`         |
| 主机号输入框           | fieldid + `"_phone_host"`         |
| 分机号输入框           | fieldid + `"_phone_extension"`         |