# 单据附件组件

项目原有 `image-uploader` 是图片上传器，正式编辑页可把图片保存到本地记录；本组件补齐原页的单据附件卡片和选择方式入口，不替换原有图片存储契约。

引用 `assets/css/attachments.css`，在 `MobileUI`、`app.js` 后加载 `assets/js/components/attachments.js`。复用 `templates/partials/attachments.html`；模板原生启动会自动挂载 `data-ui="attachments"`，动态插入时调用 `MobileUI.mount(container)`。CSS、图标及行为均独立于流式详情，可在其他移动页面复用。

组件复用 `mt-card / mt-button / mt-list / MobileUI.actionSheet`。375px 下附件标题区 47px，添加入口区 46px；颜色、字体、间距和圆角使用既有移动 Token，继续按项目 rem 规则适配，无新增断点。加号是原页采集的 PNG，来源见 `attachments-source.json`。

添加菜单保持原页“拍摄图片、选择图片、iCloud 文件、取消”；使用浏览器原生文件选择器，拍摄项声明 `accept="image/*" capture="environment"`。实际相机与 iCloud 能力取决于设备，桌面浏览器会显示自身文件选择器。

选择的文件保留在当前页面内存中，显示文件名称并支持本地下载与移除；刷新后清空，不自动上传或写入业务记录。业务层可监听冒泡的 `attachment-change`，从 `event.detail.files` 获取 `File[]`，自行接入已有上传接口。已选择列表复用标准列表，未对照线上已上传文件状态做像素验收。

根节点设置 `data-readonly` 可禁止增删。挂载后通过 `element.mobileAttachments.getFiles()` 获取当前文件，`setReadOnly(boolean)` 切换只读，`clear()` 清除当前选择；移除和清空会释放对应对象 URL。文件名通过 `textContent` 渲染。

当前已用于实验室流式详情模板；正式只读生成页继续按原需求输出，不因组件新增而自动获得上传权限。
