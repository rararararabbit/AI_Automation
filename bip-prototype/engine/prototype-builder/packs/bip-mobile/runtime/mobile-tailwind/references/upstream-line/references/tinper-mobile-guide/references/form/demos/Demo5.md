---
tags:
  - TinperM
  - form组件
---
# Form 表单

## Form.Array 新增表单项、错误提示特殊场景

新增表单项示例

```tsx
import React, { useState } from 'react'
import { Form, Input, Button, Icon } from '@tinper/m'
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import './demo.less'

export default () => {
    const [requiredFocus, setRequiredFocus] = useState(true)
    const [requiredFocus1, setRequiredFocus1] = useState(true)

    const onFinish = (values: any) => {
        console.log(values)
    }

    return (
        <div className="form-demo">
            <h3>新增表单项</h3>
            <Form
                fieldid="form-demo-13"
                className="demo5-form"
                onFinish={onFinish}
                initialValues={{
                    contacts: [{}],
                }}
                footer={
                    <Button block type='submit' mode='primary' size='large'>
                        提交
                    </Button>
                }
                mode='card'
            >
                <Form.Item name={'name'} label='客户名称'>
                    <Input placeholder='请输入客户名称' style={{ "--mui-input-size-height-input": "0.46rem" }} />
                </Form.Item>

                <Form.Array
                    name='contacts'
                    onAdd={operation => operation.add({ name: '张三' })}
                    renderAdd={() => (
                        <span className="demo5-add-span-wrapper">
                            <Icon type='arcplus-circle' style={{ width: '0.36rem', height: '0.36rem' }} />
                            <span className="demo5-add-span">添加</span>
                        </span>
                    )}
                    renderHeader={({ index }, { remove }) => (
                        <>
                            <span>联系人{index + 1}</span>
                            <a onClick={() => remove(index)} style={{ float: 'right' }}>
                                删除
                            </a>
                        </>
                    )}
                >
                    {fields =>
                        fields.map(({ index }) => (
                            <>
                                <Form.Item
                                    name={[index, 'name']}
                                    label='姓名'
                                    rules={[{ required: true, message: '姓名不能为空' }]}
                                >
                                    <Input placeholder='请输入姓名' style={{ "--mui-input-size-height-input": "0.46rem" }} />
                                </Form.Item>
                                <Form.Item name={[index, 'address']} label='地址'>
                                    <Input placeholder='请输入地址' style={{ "--mui-input-size-height-input": "0.46rem" }} />
                                </Form.Item>
                            </>
                        ))
                    }
                </Form.Array>
            </Form>

            <h3>错误提示</h3>
            <Form
                layout='horizontal'
                footer={
                    <Button block type='submit' mode='primary' size='large'>
                        提交
                    </Button>
                }
            >
                <Form.Item
                    name='a'
                    label='字段A'
                    rules={[{ required: true, message: '字段A不能为空' }]}
                    showErrorIcon={requiredFocus}
                    showFeedbackError={!requiredFocus}
                >
                    <Input
                        placeholder='请输入字段A'
                        onFocus={() => setRequiredFocus(false)}
                        onBlur={() => setRequiredFocus(true)} />
                </Form.Item>
                <Form.Item
                    name='b'
                    label='字段B'
                    rules={[{ required: true, message: '字段B不能为空' }]}
                    showErrorIcon={requiredFocus1}
                    showFeedbackError={!requiredFocus1}
                >
                    <Input
                        placeholder='请输入字段B'
                        onFocus={() => setRequiredFocus1(false)}
                        onBlur={() => setRequiredFocus1(true)} />
                </Form.Item>
            </Form>
        </div>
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

