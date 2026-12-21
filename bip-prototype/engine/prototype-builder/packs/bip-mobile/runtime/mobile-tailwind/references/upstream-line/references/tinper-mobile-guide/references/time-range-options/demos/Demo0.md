---
tags:
  - TinperMPro
  - time-range-options组件
---
# TimeRangeOptions 时间范围枚举

## 基础用法

基础用法

```tsx
import React, { useState } from 'react'
import { TimeRangeOptions } from 'TneTinperMProForDev'
import { startOfDay, endOfDay, subDays, subMonths, setDate } from 'date-fns'

export default () => {
  const [value, setValue] = useState(['2021-08-09 00:00:00', '2021-08-13 00:00:00'])
  return (
    <>
      <h3>基础用法</h3>
      <TimeRangeOptions />

      <h3>扩展选项</h3>
      <TimeRangeOptions
        fieldid="options0"
        ranges={[
          "today",
          "yesterday",
          "last7d",
          "last30d",
          "last90d",
          "currentWeek",
          "currentMonth",
          "currentQuarter",
          "currentYear",
          {
            key: "last128d",
            label: "近128天",
            value: [startOfDay(subDays(new Date(), 127)), endOfDay(new Date())]
          },
          {
            key: "currentAttendance",
            label: "本考勤月",
            value: [startOfDay(setDate(subMonths(new Date(), 1), 25)), endOfDay(setDate(new Date(), 25))]
          }
        ]}
      />

      <h3>只显示部分枚举项</h3>
      <TimeRangeOptions
        ranges={[
          "today",
          "yesterday",
          "currentWeek",
          "currentMonth",
          "currentQuarter",
          "currentYear"
        ]}
      />

      <h3>隐藏快捷枚举</h3>
      <TimeRangeOptions
        ranges={[]}
      />

      <h3>受控</h3>
      <TimeRangeOptions
        mode="minute"
        value={value}
        onChange={setValue}
      />
    </>
  )
}
```

