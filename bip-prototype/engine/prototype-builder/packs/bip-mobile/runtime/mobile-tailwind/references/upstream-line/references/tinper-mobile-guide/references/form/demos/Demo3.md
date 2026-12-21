---
tags:
  - TinperM
  - form组件
---
# Form 表单

## 自定义控件、表单方法调用

表单自定义控件、表单方法调用示例

```tsx
import React, { useState } from 'react'
import type { FC } from 'react'
import { Form, Input, Button, Picker, Icon, Checkbox, FormInstance } from '@tinper/m'
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import './demo.less'

interface MobileValue {
  preValue: string | number
  realValue: string
}

export default () => {
  const onFinish = (values: any) => {
    console.log(values)
  }

  const checkMobile = (_: any, value: MobileValue) => {
    if (value.realValue) {
      return Promise.resolve()
    }
    return Promise.reject(new Error('手机号不能为空!'))
  }

  return (
    <div className="form-demo">
      <Form
        fieldid="form-demo-9"
        className="demo-form-header-h"
        layout='vertical'
        onFinish={onFinish}
        initialValues={{
          mobile: { preValue: '86', realValue: '' },
        }}
        footer={
          <Button block type='submit' mode='primary' size='large'>
            提交
          </Button>
        }
      >
        <Form.Header>自定义控件</Form.Header>
        <Form.Item
          label='姓名'
          name='name'
          rules={[{ required: true, message: '姓名不能为空!' }]}
        >
          <Input placeholder='请输入姓名' style={{ "--mui-input-size-height-input": "0.46rem" }} />
        </Form.Item>
        <Form.Item
          label='手机号'
          name='mobile'
          rules={[{ required: true }, { validator: checkMobile }]}
        >
          <MobileField />
        </Form.Item>
      </Form>

      <RefDemo />
    </div>
  )
}

const columns = [['86', '01', '02', '03']]

interface MobileFieldProps {
  value?: MobileValue
  onChange?: (value: MobileValue) => void
}

const MobileField: FC<MobileFieldProps> = ({
  value = { preValue: '86', realValue: '' },
  onChange,
}) => {
  const [visible, setVisible] = useState(false)

  const triggerValue = (changedValue: Partial<MobileValue>) => {
    onChange?.({ ...value, ...changedValue })
  }

  const onRealValueChange = (value: string) => {
    triggerValue({ realValue: value })
  }

  const onPreValueChange = (value) => {
    const v = value[0]
    if (v === null) return
    triggerValue({ preValue: v })
  }
  return (
    <>
      <div style={{ display: 'inline-flex', alignItems: 'center' }}>
        <div onClick={() => setVisible(true)} style={{ display: 'inline-flex' }}>
          <div>+{value.preValue}</div>
          <Icon type='arcchevron-down' />
        </div>
        <Input
          placeholder='请输入手机号'
          value={value.realValue}
          onChange={onRealValueChange}
          style={{ "--mui-input-size-height-input": "0.46rem" }}
        />
      </div>
      <Picker
        columns={columns}
        visible={visible}
        onClose={() => {
          setVisible(false)
        }}
        value={[value.preValue]}
        onConfirm={onPreValueChange}
      />
    </>
  )
}

class RefDemo extends React.Component {
  formRef = React.createRef<FormInstance>()

  componentDidMount() {
    this.formRef.current?.setFieldsValue({ a: 'TinperM', b: ['2'] })
  }

  render() {
    return (
      <Form
        fieldid="form-demo-10"
        className="demo-form-header-h"
        ref={this.formRef}
        layout='horizontal'
        footer={
          <Button
            block
            mode='primary'
            onClick={() => {
              this.formRef.current?.resetFields()
            }}
            size='large'
          >
            重置
          </Button>
        }
      >
        <Form.Header>表单方法调用（Class component）</Form.Header>
        <Form.Item
          name='a'
          label='字段A'
          rules={[{ required: true, message: '字段A不能为空' }]}
        >
          <Input placeholder='请输入字段A' />
        </Form.Item>
        <Form.Item name='b' label='字段B' required className="space-vertical space-vertical-no-bg">
          <Checkbox.Group>
            <Checkbox value='1'>选项1</Checkbox>
            <Checkbox value='2'>选项2</Checkbox>
            <Checkbox value='3'>选项3</Checkbox>
          </Checkbox.Group>
        </Form.Item>
      </Form>
    )
  }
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

