---
tags:
  - TinperM
  - calendar组件
---
# Calendar 日历

## 高级用法

高级用法

```tsx
import React, { useState } from 'react';
import { Calendar } from '@tinper/m';

function CollapseCalendar() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <Calendar
      showCollapse={true}
      defaultCollapsed={false}
      fieldid='calendar-demo'
      onCollapseChange={(collapsed) => {
        console.log('日历折叠状态:', collapsed);
        setCollapsed(collapsed);
      }}
    />
  );
}

function PrependDaysCalendar() {
  // 前置天数必须是7的倍数
  return (
    <Calendar
      prependDays={14}
    />
  );
}

function MaxRowsCalendar() {
  return (
    <Calendar
      // 最大行数，当前显示8行
      maxRows={8}
      // 设置了maxRows后，前置天数prependDays失效
      prependDays={14}
    />
  );
}

function SwipeableCalendar() {
  return (
    <Calendar
      swipeable={true}
      onSwipe={(direction) => {
        console.log(`用户向${direction === 'left' ? '左' : '右'}滑动`);
      }}
    />
  );
}

function CustomHeaderCalendar() {
  return (
    <Calendar
      headerClassName="custom-header"
      headerExtra={<div style={{ color: '#1890ff' }}>自定义头部内容</div>}
      bodyExtra={<div style={{ padding: '8px', background: '#f5f5f5' }}>自定义主体内容</div>}
    />
  );
}

function CellExtraCalendar() {
  return (
    <Calendar
      cellExtraMaxLines={3}
      renderCellExtra={date => {
        const currentDate = new Date()
        const currentMounth = currentDate.getMonth() + 1
        const mounth = date.getMonth() + 1
        if (mounth === currentMounth) {
          return `我是${date.getFullYear()}-${mounth}-${date.getDate()}`
        }
      }}
    />
  );
}

const Demo = () => (
  <div>
    <h3>日历折叠功能</h3>
    <CollapseCalendar />
    <h3>前置天数</h3>
    <PrependDaysCalendar />
    <h3>最大行数</h3>
    <MaxRowsCalendar />
    <h3>手势滑动切换月份</h3>
    <SwipeableCalendar />
    <h3>头部和主体扩展</h3>
    <CustomHeaderCalendar />
    <h3>单元格额外内容</h3>
    <CellExtraCalendar />
  </div>
);

export default Demo;
```

