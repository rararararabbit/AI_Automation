---
tags:
  - TinperMPro
  - time-range-options组件
---
## TimeRangeOptions 属性

### API

| 属性         | 说明                                            | 类型                                                             | 默认值  |
| ------------ | ----------------------------------------------- | ---------------------------------------------------------------- | ------- |
| value        | 日期值                                          | `RangeDate`                                                         | -       |
| defaultValue   | 日期默认值                                          | `RangeDate`                                                         | -       |
| showClear   | 是否显示清空并返回按钮                                          | `boolean`                                                         | `true`       |
| defaultRadioValue   | 默认选中的快捷选项(建议不要和`defaultValue`共同使用)    | `string`                                                         | -       |
| clsPrefix   | `class`前缀                                           | `string`                                                         | `mui`       |
| className   | 类名                                           | `string`                                                         | -       |
| fieldid   | `dom`标识                                           | `string`                                                         | -       |
| style   | 样式                                          | `React.CSSProperties`                                                         | -       |
| placeholder   | 占位文本，使用`-`连接，例如`start-end`               | `string`                                                         | -       |
| disabled   | 是否禁用               | `boolean`                                                         | `false`       |
| minuteStep   | 分钟数递增步长设置               | `number`                                                         | `1`       |
| use12Hours   | 是否为12小时制               | `boolean`                                                         | `false`       |
| mode   | 精度               | `'year' \| 'month' \| 'day' \|  'minute' \| 'second' \| 'time' \| 'hms'`  | `day`       |
| popTitle   | 弹框标题                                           | `string`                                                         | -       |
| popupClassName   | 弹框类名               | `string`                                                         | -       |
| popupStyle   | 弹框样式                                          | `React.CSSProperties`                    | -       |
| minDate   | 最小值                                          | `'Date' \| 'string'`          | -       |
| maxDate   | 最大值                                          | `'Date' \| 'string'`          | -       |
| getContainer   | 指定挂载的`HTML`节点，默认为`body`，如果为`null`的话，会渲染到当前节点       | `'HTMLElement' \| '() => HTMLElement' \| 'null'`     | `document.body`  |
| onDismiss   | 取消时触发       | `() => void`     | `-`  |
| onOk   | 确认时触发       | `(value: RangeDate) => void`     | `-`  |
| onChange   | 日期变化时触发，可用于受控时使用       | `(value: RangeDate, selectedData: dateType) => void`     | `-`  |
| onClearReturn   | 点击清空并返回时触发       | `() => void`     | `-`  |
| onOptionChange   | 点击快捷选项时触发       | `(selectedValue: string[], selectedData: dataType[]) => void`     | `-`  |
| ranges   | 快捷选项设置，不设置时显示内置的九项`range`。传自定义快捷选项时，需要传入`{key, label, value}`，使用某项默认快捷选项时，直接传对应的key       | `string/{key: string, label: string, value: RangeDate}[]`     | `range`  |
| filter   | 过滤可供选择的时间       | `DatePickerFilter`     | `-`  |

* 当`mode`为`year`时，内置`range`的`key`为：`currentYear`

* 当`mode`为`month`时，内置`range`的`key`为：`currentMonth、currentQuarter、currentYear`

* 其余情况下内置`range`的`key`分别为：`today、yesterday、last7d、last30d、last90d、currentWeek、currentMonth、currentQuarter、currentYear`

* `RangeDate` 类型为 `[start:Date | string, end:Date | string]`

* `DatePickerFilter` 类型如下
```jsx
type DatePickerFilter = Partial<
  Record<
    Precision,
    (
      val: number,
      extend: {
        date: Date
      }
    ) => boolean
  >
>

type Precision = DatePrecision | WeekPrecision | QuarterPrecision

type DatePrecision =
  | 'year'
  | 'month'
  | 'day'
  | 'hour'
  | 'minute'
  | 'second'

type WeekPrecision = 'year' | 'week' | 'week-day'

type QuarterPrecision = 'year' | 'quarter'
```

## fieldid 说明

| 场景             | 生成规则          |
| --------------- | ---------------- |
| 根元素           | fieldid + `"_time_range_options"`         |
| 快捷选项区           | fieldid + `"_time_range_options_tags"`         |
| 日期选择区           | fieldid + `"_time_range_options_picker_input"`         |
| 弹框区域        | fieldid + `"_time_range_options_picker_popup"`         |
