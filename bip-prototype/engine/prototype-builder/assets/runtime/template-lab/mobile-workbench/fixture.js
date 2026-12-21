// 示例配置集中维护各分类的应用、待办和指标。
window.mobileWorkbench = {demo:true, organization:"示例集团", workspaces: {
  销售: {
    title: '销售协同 · 敏捷履约', description: '集中跟进订单、发货与回款',
    apps: [['销售下单', 'icon-arcperson-Fill', 'blue', 'icon-arccheckmark-circle'], ['销售跟单', 'icon-arcperson-Fill', 'gold', 'wb-icon-checklist'],
      ['销售发货', 'wb-icon-app-truck', 'green'], ['销售看板', 'wb-icon-chart', 'purple'],
      ['销售出库', 'icon-arcperson-Fill', 'red', 'wb-icon-arrow-right'], ['销售退货', 'wb-icon-app-return', 'blue'],
      ['现存量查询', 'wb-icon-app-search-box', 'gold'], ['销售发票', 'wb-icon-app-receipt', 'green'],
      ['客户档案', 'arcpeople'], ['回款查询', 'arccalendar']],
    tasks: [['待审批订单', 18], ['待发货订单', 26], ['待出库发货单', 4]],
    analytics: [
      ['订单概览', [['销售额（近30天）', '2,186,420.90'], ['订单笔数（近30天）', '86']]],
      ['销售应收', [['应收金额', '1,684,000'], ['已收金额', '1,237,000', '73.46%'], ['未收金额', '447,000', '26.54%']]]
    ]
  },
  采购: {
    title: '销售业务一站式服务', description: '采购协同与供应链服务',
    theme: 'purchase',
    promo: '企业数字化入口　智慧协同办公平台',
    appsTitle: '应用分组',
    apps: [['请购', 'wb-icon-checklist', 'blue'], ['采购下单', 'wb-icon-checklist', 'gold'],
      ['采购跟单', 'wb-icon-app-receipt', 'green', 'wb-icon-arrow-right'], ['采购收货', 'wb-icon-app-box', 'purple', 'icon-arccheckmark-circle'],
      ['采购开票', 'wb-icon-app-receipt', 'red'], ['采购入库', 'wb-icon-app-return', 'blue'], ['现存量查询', 'wb-icon-app-search-box', 'gold']],
    tasksTitle: '业务代办与跟进',
    tasks: [['待下单', 0], ['订单待入库', 0]],
    analytics: []
  },
  财税: {
    theme: 'finance',
    appsTitle: '',
    apps: [['友费控', 'wb-icon-checklist', 'blue'], ['资金业务情况', 'arccalendar', 'gold', 'icon-arcclock'],
      ['银行交易明细', 'wb-icon-card', 'green', 'wb-icon-arrow-right'], ['资金日报', 'wb-icon-app-receipt', 'purple', 'icon-arcinfo'],
      ['财智分析', 'wb-icon-chart', 'red']],
    finance: {
      metrics: [
        ['本月已报销费用金额（万元）', '24,618.50', [['环比 +42.6%', 'rising'], ['全年 27,106.00']]],
        ['主营业务收入（万元）', '843,612.75', [['同比 +5.8%', 'rising'], ['环比 -0.5%', 'falling']]],
        ['纳税总额（元）', '8,426.50', [['环比 +41.2%', 'rising']]],
        ['工作量存量', '25,846', [['已挂起 24', 'pending'], ['已超期 58', 'rising']]]
      ],
      daily: [['当日权责', '2,540'], ['当日收款', '1,820'], ['当日签约', '2,960']]
    },
    tasks: [], analytics: []
  },
  卖家服务: {
    opportunities: [['办公设备年度询价', '2027-01-22'], ['通用物料补货询价', '2027-01-05'], ['包装耗材采购询价', '2027-01-17']],
    appsTitle: '',
    apps: [['注册申请', 'wb-icon-card', 'blue', 'icon-arcperson-Fill'], ['评价协同', 'wb-icon-checklist', 'gold', 'icon-arcperson-Fill'],
      ['客户公开商机', 'wb-icon-search', 'green'], ['报价管理', 'wb-icon-folder', 'purple'],
      ['销售合同', 'wb-icon-app-receipt', 'red', 'icon-arccheckmark-circle'], ['销售订单', 'wb-icon-checklist', 'blue'],
      ['受托加工工单', 'wb-icon-doc', 'gold', 'icon-arcperson-Fill'], ['订单发货', 'wb-icon-app-truck', 'green']],
    tasksTitle: '我的待办',
    tasks: [['待报价', 0], ['待确认订单', 168], ['谈判待报价', 0], ['对账待确认', 21]],
    analytics: []
  },
  员工服务: {
    title: '智慧办公 · 人才成长', description: '集中办理个人事项与办公协作',
    theme: 'employee',
    notices: [['工作通知', 302, 'wb-icon-notice'], ['预警通知', 0, 'icon-arcalert-circle']],
    inbox: [
      ['待办 46', [
        ['IT 办公设备盘点通知（11 月）', '任务发起时间：11-12　盘点即将开始', '11-12 17:00', true],
        ['销售订单 SO-202608-001', '发起人：销售运营组　待审核', '09-09 16:27'],
        ['销售订单 SO-202608-002', '发起人：销售运营组　待审核', '09-09 16:27', true]
      ]],
      ['已办', [['办公用品申领', '已处理　综合服务组', '11-10 10:35']]],
      ['我发起的', [['差旅申请', '审批中　华东区域走访', '11-18 09:10']]]
    ],
    appsTitle: '', appsRows: 1,
    apps: [['个人信息', 'wb-icon-card', 'blue', 'icon-arcperson-Fill'], ['我的证明', 'wb-icon-doc', 'gold', 'icon-arcedit'],
      ['我的合同', 'wb-icon-app-receipt', 'green', 'icon-arccheckmark-circle'], ['出差', 'wb-icon-briefcase', 'purple']],
    tasks: [], analytics: []
  }
}};
