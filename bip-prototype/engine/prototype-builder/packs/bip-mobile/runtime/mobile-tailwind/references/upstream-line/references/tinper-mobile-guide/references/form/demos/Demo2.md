---
tags:
  - TinperM
  - form组件
---
# Form 表单

## 复杂逻辑

复杂逻辑示例

```tsx
import React, { useState } from 'react'
import {
  Form,
  Input,
  Button,
  Dialog,
  Checkbox,
  DatePicker,
  Icon,
  TextArea
} from '@tinper/m'
import dayjs from 'dayjs'
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import './demo.less'

export default () => {
  const [form] = Form.useForm()
  const onSubmit = () => {
    const values = form.getFieldsValue()
    Dialog.alert({
      content: <TextArea readOnly value={JSON.stringify(values, null, 2)} autoSize={{ minRows: 4, maxRows: 10 }}></TextArea>,
    })
  }

  return (
    <div className="form-demo">
      <Form
        fieldid="form-demo-8"
        form={form}
        initialValues={{
          a: 'aaa',
          b: [],
        }}
        footer={
          <Button block mode='primary' onClick={onSubmit} size='large'>
            提交
          </Button>
        }
        className="demo-form-header-h"
      >
        <Form.Header>复杂逻辑</Form.Header>
        <Form.Item name='a' label='字段A' help={'描述内容'}>
          <Input placeholder='请输入' style={{ "--mui-input-size-height-input": "0.46rem" }} />
        </Form.Item>
        <Form.Item name='b' label='字段B' required className="space-vertical">
          <Checkbox.Group>
            <Checkbox value='1'>选项1</Checkbox>
            <Checkbox value='2'>选项2</Checkbox>
            <Checkbox value='3' disabled>
              选项3
            </Checkbox>
          </Checkbox.Group>
        </Form.Item>
        <Form.Item
          label='表单联动-字段B'
          description='相关描述内容'
          shouldUpdate={(prevValues, curValues) => prevValues.b !== curValues.b}
        >
          {({ getFieldValue }) => JSON.stringify(getFieldValue('b'))}
        </Form.Item>
        <DatePickerInputItem />
      </Form>
    </div>
  )
}

const DatePickerInputItem = () => {
  const [pickerVisible, setPickerVisible] = useState(false)

  return (
    <Form.Item
      noStyle
      shouldUpdate={(prevValues, curValues) =>
        prevValues.birthday !== curValues.birthday
      }
    >
      {({ getFieldValue, setFieldsValue }) => (
        <Form.Item
          name='birthday'
          label='带清除图标的时间选择器'
          trigger='onConfirm'
          arrow={
            getFieldValue('birthday') ? (
              <Icon
                type='arcclose-circle-Fill'
                onClick={e => {
                  e.stopPropagation()
                  setFieldsValue({ birthday: null })
                }}
                style={{
                  color: '#111',
                  width: '0.32rem',
                  height: '0.32rem',
                }} />
            ) : (
              true
            )
          }
          onClick={() => {
            setPickerVisible(true)
          }}
        >
          <DatePicker
            visible={pickerVisible}
            onClose={() => {
              setPickerVisible(false)
            }}
          >
            {value =>
              value ? dayjs(value).format('YYYY-MM-DD') : '请选择日期'
            }
          </DatePicker>
        </Form.Item>
      )}
    </Form.Item>
  )
}
```

```css
.form-demo {

    .mui-radio-control.mui-radio-control-list-wrapper .mui-radio-control-items {
        justify-content: flex-start;
    }

    .mui-radio-control-icon-right {
        color: #BFBFBF;
    }

    .mui-accordion-panel-content-inner .mui-form {
        padding-left: 0.32rem;
    }

    .demo1-form .mui-form-item-vertical {
        --mui-input-size-height-input: 0.46rem;
    }

    .demo-form-no-mark {
        --border-inner: none;

        .mui-form-item-label {
            font-weight: 400;
            font-size: 0.28rem;
            line-height: 0.42rem;
        }

        .mui-list-item-content-main {
            .mui-input-box {
                font-weight: 400;
                font-size: 0.28rem;
                color: var(--mui-color-title-text);
                line-height: 0.42rem;
            }

            .mui-text-area {
                font-weight: 400;
                font-size: 0.28rem;
                color: var(--mui-color-title-text);
                line-height: 0.42rem;
                margin: 0.1rem 0;
            }
        }

        .mui-list-item-content-prefix {
            padding-top: 0.11rem !important;
            padding-bottom: 0.11rem !important;
        }
    }

    .space-vertical {
        .mui-form-item-child-inner {
            display: flex;
            flex-direction: column;
        }

        .mui-form-item-label {
            margin-top: 0.12rem;
            margin-bottom: 0 !important;
        }

        .mui-checkbox {
            background-color: var(--mui-color-background);
            padding: 0.21rem 0;
        }

        .mui-checkbox-checked {
            background-color: #F6F6F6;
        }

        .mui-checkbox-disabled {
            background-color: var(--mui-color-background);
        }

        .mui-list-item-content-main {
            padding-top: 0 !important;
            padding-bottom: 0 !important;
        }
    }

    .space-vertical-no-bg {
        .mui-checkbox-checked {
            background-color: unset;
        }

        .mui-list-item-content-prefix {
            padding-top: 0.1rem !important;
            padding-bottom: 0.1rem !important;
        }
    }

    .demo-form-header-h .mui-list-header {
        font-size: 0.28rem;
    }


    .demo4-form .mui-radio-content {
        width: 1.22rem;
    }

    .demo5-form {
        .mui-form-list-operation {
            .mui-list-item-content-main {
                display: flex;
                justify-content: center;
                align-items: center;
                box-sizing: border-box;
                height: 0.72rem;
                padding-top: 0.14rem;
                padding-bottom: 0.14rem;
            }
        }

        .demo5-add-span {
            color: #555;
            line-height: 0.4rem;
            font-size: 0.26rem;
            margin-left: 0.02rem;
        }

        .demo5-add-span-wrapper {
            display: flex;
            justify-content: center;
            align-items: center;
        }

        .mui-list-header {
            --padding-right: 0;
        }

    }
}
```

