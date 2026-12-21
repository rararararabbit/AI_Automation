---
tags:
  - TinperM
  - form组件
---
# Form 表单

## 控制只看必填项、控制收起展开

BIP特殊场景示例

```tsx
import React, { useState } from 'react'
import { Form, Input, Radio, Switch, DateTimePicker, Accordion, Icon } from '@tinper/m'
import '@tinper/m-icons/lib/iconfont/iconfont.js'
import './demo6.less'

export default () => {
    const [checked, setChecked] = useState(false)
    const [more, setMore] = useState(true)

    const selectData = [
        { value: 1, text: '物料' },
        { value: 2, text: '设备' },
        { value: 3, text: '服务' },
        { value: 4, text: '外包' },
    ]

    const selectData1 = [
        { value: 1, text: '销售部' },
        { value: 2, text: '技术部' },
        { value: 3, text: '采购部' },
        { value: 4, text: '生产部' },
        { value: 5, text: '质管部' }
    ]

    const handleOk = (date: Date) => {
        console.log(`dateTimePicker ok: ${date}`)
    }
    const handleClose = () => {
        console.log(`dateTimePicker close`)
    }

    const handleChange = (checked: boolean) => {
        setChecked(checked)
    }

    const handleClick = () => {
        setMore(!more)
    }

    const title = (
        <span>
            标题
            <span className='sub-title'>副标题说明文案</span>
        </span>
    )
    return (
        <>
            <div className="demo6-form">
                <div className="form-required-switch">
                    <span>只看必填项</span>
                    <Switch onChange={handleChange} />
                </div>
                <Accordion defaultActiveKey={['1']} className="demo6-accordion">
                    <Accordion.Panel key='1' title={title}>
                        <Form
                            layout='horizontal'
                            className="demo6-form-1"
                            initialValues={{
                                a: '李三四'
                            }}
                        >
                            <Form.Item label='申请人' name='a' required>
                                <Input placeholder='请输入' />
                            </Form.Item>
                            <Form.Item label='申请类型' name='b' required>
                                <Radio.Control mandatorySelection dataSource={selectData} label='单选框' mode='list' showCloseButton title="申请类型" placeholder='请选择'>
                                </Radio.Control>
                            </Form.Item>
                            <Form.Item label='申请日期' name='c' required>
                                <DateTimePicker
                                    placeholder="请选择日期时间"
                                    defaultValue="2023-08-10"
                                    onOk={handleOk}
                                    onDismiss={handleClose}
                                />
                            </Form.Item>
                            <Form.Item label='申请部门' name='d' required>
                                <Radio.Control mandatorySelection dataSource={selectData1} label='单选框' mode='list' showCloseButton title="申请部门" placeholder='请选择'>
                                </Radio.Control>
                            </Form.Item>
                            <Form.Item label='开票时间' name='e' hidden={checked}>
                                <DateTimePicker
                                    use12Hours
                                    placeholder="请选择日期时间"
                                    defaultValue="2021-08-10 12:00:00"
                                    mode="second"
                                />
                            </Form.Item>
                            <Form.Item label='开票供应商' name='f' hidden={checked}>
                                <Input placeholder='请输入' />
                            </Form.Item>
                        </Form>
                    </Accordion.Panel>
                </Accordion>
            </div>

            <h3>控制收起展开</h3>
            <div className="demo7-form">
                <Form
                    layout='horizontal'
                    className="demo6-form-1"
                    initialValues={{
                        aa: '李三四'
                    }}
                >
                    <Form.Item label='申请人' name='aa'>
                        <Input placeholder='请输入' />
                    </Form.Item>
                    <Form.Item label='申请类型' name='bb'>
                        <Radio.Control mandatorySelection dataSource={selectData} label='单选框' mode='list' showCloseButton title="申请类型" placeholder='请选择'>
                        </Radio.Control>
                    </Form.Item>
                    <Form.Item label='申请日期' name='cc'>
                        <DateTimePicker
                            placeholder="请选择日期时间"
                            onOk={handleOk}
                            defaultValue="2023-08-10"
                            onDismiss={handleClose}
                        />
                    </Form.Item>
                    <Form.Item label='申请部门' name='dd' hidden={!more}>
                        <Radio.Control mandatorySelection dataSource={selectData1} label='单选框' mode='list' showCloseButton title="申请部门" placeholder='请选择'>
                        </Radio.Control>
                    </Form.Item>
                    <Form.Item label='开票时间' name='ee' hidden={!more}>
                        <DateTimePicker
                            use12Hours
                            placeholder="请选择日期时间"
                            mode="second"
                            defaultValue="2021-08-10 12:00:00"
                        />
                    </Form.Item>
                </Form>
                <div onClick={handleClick} className='more'>
                    <span>{more ? '收起更多' : '查看更多'}</span>
                    {more ? <Icon type='arcchevron-up' /> : <Icon type='arcchevron-down' />}
                </div>
            </div>
        </>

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

