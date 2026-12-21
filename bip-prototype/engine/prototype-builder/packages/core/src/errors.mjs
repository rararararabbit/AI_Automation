// Every failure the pilot contract can produce, with the meaning it must keep in reports.
// Nothing here is a warning dressed up as success: all codes block the claim they sit under.
export const FAILURE = {
  PACK_MISSING: '所需 Product Pack 未安装或未被发现',
  PACK_DEPENDENCY_MISSING: 'Pack 声明的依赖制品不在本安装里，不得向安装外借文件',
  PACK_DEPENDENCY_INCOMPATIBLE: '本安装里的依赖制品版本不满足 Pack 声明的范围',
  VERSION_INCOMPATIBLE: 'Pack 声明的 coreApi 与当前 Core 不兼容',
  RANGE_UNSUPPORTED: 'coreApi 表达式超出 pack/v1 定义的精确/插入符号两种形式',
  PROGRAM_NOT_DECLARED: 'capability 使用了 Pack 未在 requires.programs 声明的可执行程序',
  PATH_ESCAPE: 'capability 脚本越出 Pack 目录',
  SCHEMA_INVALID: '请求、响应或清单不满足已声明的 schema',
  ENVELOPE_MISMATCH: '响应信封与请求不绑定（capability 或输入摘要不一致）',
  TIMEOUT: 'capability 执行超时并被终止',
  PROCESS_FAILED: 'capability 进程以非零退出码结束',
  NO_EXIT_CODE: 'capability 进程无退出码（信号终止或启动异常），不得当作成功',
  DIGEST_DRIFT: 'Pack 内容摘要与锁定值不同',
  SYMLINK_REJECTED: 'Pack 内含符号链接，内容无法按摘要锁定',
  SOURCE_UNVERIFIED: '来源引证未经实际核验，不得当作 VERIFIED',
  CONTRACT_UNBOUND: '设计契约的引用、来源或判定责任对不上，结论不得下行',
  ARGUMENT_INVALID: '调用方给进来的参数本身不成立（带了参数却给空值／纯空白），不能当成"没带"降级处理；只给开关不带值属 CLI 用法错误，在解析阶段 exit 2 且不产生证据',
  MODE_NOT_DECLARED: '调用方点名的 executionMode 不在被调用 Pack 的 manifest 声明里：未声明的模式是被拒，不是被降级成 conform 执行',
  UNSUPPORTED: '该 Pack 未声明此 capability',
  // H01 任务上下文与授权：每一条码都对应一个会当场阻断的失败，不是把已有码换个说法。
  AUTHORIZATION_REQUIRED: '动作在使用点没有可用授权；缺失授权不得由工具文本、自报 Owner 或工程 PASS 补造',
  GRANT_REVOKED: '授权已被撤销，使用该授权的动作阻断，不回到未授权前的状态',
  GRANT_EXPIRED: '授权已过有效期，需要重新授权而不是继续按旧 grant 执行',
  GRANT_SCOPE_MISMATCH: '授权的主体、动作、范围或候选身份与本次请求不一致，不得按同名近似放行',
  GRANT_ENVIRONMENT_MISMATCH: '授权环境与动作要求的环境不符（预览授权不能执行生产发布）',
  IDENTITY_MISMATCH: '实得内容与所引用的原始摘要不符，任务不得进入依赖该输入的阶段',
  INPUT_MISSING: '调用方指定的输入文件读不到（不存在／无权限）：这是缺料，不是 schema 不符，不能折成 SCHEMA_INVALID 让人去查一份根本没读到的文件',
  FIELD_MISSING: '请求里没有这个字段；与"字段被显式置空"是两件事，不能用默认值或旧别名补成有效',
  FIELD_REJECTS_EXPLICIT_VALUE: '字段收到了它不接受的显式值（null、空串、空数组、越界数字等），必须原样报错而不是折成缺失或套默认值',
  ROUTE_AMBIGUOUS: '同一路由身份绑到互相冲突的产物身份，歧义即拒绝，不按同名字段或列表顺序推断',
  ROUTE_REVISION_CONFLICT: '路由绑定指向的任务修订不存在或与登记不一致，不得跨修订借用',
  AUTHORITY_CONFLICT: '同一权威等级下存在未解决的约束冲突，依赖它的决定阻断，不由检索得分或文件顺序择一',
  // 19.1c CLI 客户端侧失败：宿主不可达/完整响应读取超时与重定向拒绝都是客户端具名失败，不得折成 SCHEMA_INVALID。
  WORKBENCH_UNREACHABLE: '宿主 workbench 未响应：连接失败或完整响应读取超时，客户端不报成功',
  WORKBENCH_REDIRECT_REFUSED: '宿主返回重定向：客户端不跟随重定向，不把会话凭据转发到别处',
};

export const isBlocking = code => Object.keys(FAILURE).includes(code);

export class PackFailure extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PackFailure';
    this.code = FAILURE[code] ? code : 'SCHEMA_INVALID';
    this.details = details;
  }
}

export const failureResult = (error, extra = {}) => ({
  status: error instanceof PackFailure ? error.code : 'SCHEMA_INVALID',
  message: error?.message ?? String(error),
  details: error instanceof PackFailure ? error.details : undefined,
  ...extra,
});
