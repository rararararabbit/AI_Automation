---
tags:
  - TinperM
  - form-item-wrapper组件
---
# FormItemWrapper 表单标题

## 自定义错误提示

```tsx
import React, { useState } from 'react'
import { FormItemWrapper, Input } from '@tinper/m';
import ExclamationMark from '@tinper/m-icons/lib/cjs/ExclamationMark'

const ErrorIcon = () => <div style={{width: '0.32rem', height: '0.32rem', background: 'var(--ynfm-color-bg-verification-formitemwrapper, #F50C001A)', borderRadius: '50%', overflow: 'hidden', display: 'flex',justifyContent: 'center', alignItems: 'center'}}>
  <ExclamationMark style={{width: '0.16rem', height: '0.16rem', color: 'var(--mui-color-danger)'}}  />
</div>

const phoneReg = /^1[3456789]\d{9}$/
export default function Demo (){
  // 姓名相关状态
  const [ nameValue, setNameValue ] = useState('')
  const [ nameFocus, setNameFocus ] = useState(false)
  const [ nameError, setNameError ] = useState(false)
  const [ nameHasInteracted, setNameHasInteracted ] = useState(false)
  
  // 手机号相关状态 - 保持原有逻辑
  const [ phoneError, setPhoneError ] = useState(true)

  const checkNameValidation = (value: string) => {
    setNameValue(value)
    if (!value || value.length < 6 || value.length > 13) {
      setNameError(true)
    } else {
      setNameError(false)
    }
  }

  const getNameErrorMessage = (value: string) => {
    if (!value) {
      return '姓名不能为空'
    } else if (value.length < 6) {
      return `姓名长度不得小于6个字符\n当前长度：${value.length}个字符\n还需要：${6 - value.length}个字符`
    } else if (value.length > 13) {
      return `姓名长度不得大于13个字符\n当前长度：${value.length}个字符\n还需要：${13 - value.length}个字符`
    }
    return ''
  }

  const checkPhonePattern = (value: string) => {
    if (phoneReg.test(value)) {
      setPhoneError(false)
    } else {
      setPhoneError(true)
    }
  }

  return (
    <>
      <h3>错误提示</h3>
      <FormItemWrapper
        label='姓名'
        required
        // 聚焦时：显示错误文本；失焦时：显示叹号图标
        // 刚进来没交互时不显示错误信息，等用户填错了再显示
        showIcon={nameError && nameHasInteracted && !nameFocus}
        rightIcon={<ErrorIcon />}
        error={nameError && nameHasInteracted && nameFocus}
        errorText={getNameErrorMessage(nameValue)}
      >
        <Input
          onFocus={() => setNameFocus(true)}
          onChange={checkNameValidation}
          onBlur={(v: string) => {
            checkNameValidation(v)
            setNameFocus(false)
            setNameHasInteracted(true)
          }}
          placeholder='请输入姓名（至少6个字符）'
          value={nameValue}
        />
      </FormItemWrapper>
      <FormItemWrapper label='手机号' error={phoneError} errorText='格式不正确' >
        <Input onChange={checkPhonePattern} onBlur={checkPhonePattern} placeholder='请输入' defaultValue='not-a-phone' />
      </FormItemWrapper>
    </>
  )
}
```

```css
.demo-radio-tag{
  .mui-radio-control-items{
    column-gap: 0.16rem;
    row-gap: 0.16rem;
    padding: unset;
  }
  .mui-radio-control-tag{
    margin: 0;
    width: 2.18rem;
    height: 0.56rem;
    border-radius: 0.08rem;
  }
}

```

