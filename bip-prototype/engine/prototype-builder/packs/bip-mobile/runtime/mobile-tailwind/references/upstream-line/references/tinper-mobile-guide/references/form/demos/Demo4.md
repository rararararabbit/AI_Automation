---
tags:
  - TinperM
  - form组件
---
# Form 表单

## Form.Subscribe 动态说明文字

表单动态说明文字示例

```tsx
import React from 'react'
import { Form, Input, Button, Radio } from '@tinper/m'
import './demo.less'

export default function () {
  const [form] = Form.useForm()

  return (
    <div className="form-demo">
      <Form
        fieldid="form-demo-12"
        className="demo-form-header-h demo4-form"
        form={form}
        layout='horizontal'
        initialValues={{
          loginMethod: 'mobile',
          account: '1961234123',
        }}
        footer={
          <>
            <Form.Subscribe to={['loginMethod', 'account']}>
              {({ loginMethod, account }) => (
                <div
                  style={{
                    marginBottom: '0.26rem',
                    fontSize: '0.3rem',
                    lineHeight: '0.46rem',
                    overflow: 'hidden',
                    wordWrap: 'break-word',
                    textOverflow: 'ellipsis',
                    color: 'var(--mui-color-weak)',
                  }}
                >
                  你将使用 {loginMethod === 'mobile' ? '手机号' : '邮箱'}{' '}
                  {account} 登录
                </div>
              )}
            </Form.Subscribe>
            <Button block type='submit' mode='primary' size='large'>
              提交
            </Button>
          </>
        }
      >
        <Form.Header>动态说明文字</Form.Header>
        <Form.Item name='loginMethod' label='登录方式'>
          <Radio.Group>
            <Radio value='mobile'>手机号</Radio>
            <Radio value='email'>邮箱</Radio>
          </Radio.Group>
        </Form.Item>

        <Form.Subscribe to={['loginMethod']}>
          {({ loginMethod }) => (
            <>
              {loginMethod === 'mobile' && (
                <Form.Item name='account' label='手机号'>
                  <Input placeholder='请输入手机号' />
                </Form.Item>
              )}
              {loginMethod === 'email' && (
                <Form.Item name='account' label='邮箱'>
                  <Input placeholder='请输入邮箱' />
                </Form.Item>
              )}
            </>
          )}
        </Form.Subscribe>
      </Form>

      <UseWatch />

      <WarningOnlyDemo />
    </div>
  )
}

const WarningOnlyDemo = () => {
  const onFinish = (values: any) => {
    console.log(values)
  }

  return (
    <Form
      fieldid="form-demo-11"
      className="demo-form-header-h"
      onFinish={onFinish}
      footer={
        <Button block type='submit' mode='primary' size='large'>
          提交
        </Button>
      }
    >
      <Form.Header >非阻塞校验</Form.Header>
      <Form.Item
        name='email'
        label='邮箱'
        rules={[
          { required: true },
          { type: 'string', min: 6 },
          { type: 'email', warningOnly: true },
        ]}
      >
        <Input placeholder='请输入邮箱' style={{ "--mui-input-size-height-input": "0.46rem" }} />
      </Form.Item>
    </Form>
  )
}

type FieldType = { account?: string; loginMethod?: 'mobile' | 'email' }

const UseWatch =  () => {
  const [form] = Form.useForm<FieldType>()
  const account = Form.useWatch('account', form)
  const loginMethod = Form.useWatch('loginMethod', form)

  return (
    <Form
      form={form}
      className="demo-form-header-h demo4-form"
      layout='horizontal'
      initialValues={{ loginMethod: 'mobile', account: '123' }}
      footer={
        <>
          <div
            style={{
              marginBottom: '0.26rem',
              fontSize: '0.3rem',
              lineHeight: '0.46rem',
              color: 'var(--mui-color-weak)',
            }}
          >
            你将使用 {loginMethod === 'mobile' ? '手机号' : '邮箱'} {account}{' '}
            登录
          </div>
          <Button block type='submit' mode='primary' size='large'>
            提交
          </Button>
        </>
      }
    >
      <Form.Header>useWatch</Form.Header>
      <Form.Item name='loginMethod' label='登录方式'>
        <Radio.Group>
            <Radio value='mobile'>手机号</Radio>
            <Radio value='email'>邮箱</Radio>
        </Radio.Group>
      </Form.Item>

      <>
        {loginMethod === 'mobile' && (
          <Form.Item name='account' label='手机号'>
            <Input placeholder='请输入手机号' />
          </Form.Item>
        )}
        {loginMethod === 'email' && (
          <Form.Item name='account' label='邮箱'>
            <Input placeholder='请输入邮箱' />
          </Form.Item>
        )}
      </>
    </Form>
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

