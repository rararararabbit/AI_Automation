#!/usr/bin/env python3
"""采购订单样例的审查答案脚本：refresh-review → 写 answers → apply-review。

真实使用时，答案内容必须由审查者逐句核对原文后填写；这里把样例的核对结论固定下来，
只演示「如何用回执模板生成受绑定的 answers 文件并执行回执给出的 nextCommand」。

用法：python3 author-review.py --work <工作目录> --engine <prototype-builder 目录> [--out review1]
"""
import argparse
import json
import pathlib
import subprocess
import sys

ap = argparse.ArgumentParser()
ap.add_argument('--work', required=True)
ap.add_argument('--engine', default=str(pathlib.Path(__file__).resolve().parents[2] / 'engine/prototype-builder'))
ap.add_argument('--out', default='review1')
args = ap.parse_args()

work = pathlib.Path(args.work).resolve()
engine = pathlib.Path(args.engine).resolve()
out = work / args.out
source = (work / 'requirements.md').read_text(encoding='utf-8')

LIST = '制作采购订单列表页，字段有订单编号、供应商、采购日期、订单状态、含税金额，要能查询、新增、编辑、复制、查看详情和高级查询。'
ACTIONS = '要能查询、新增、编辑、复制、查看详情和高级查询。'
STATUS = '订单状态包括开立、审核中、已审核。'
FIELDS = '字段有订单编号、供应商、采购日期、订单状态、含税金额'
REC_HEAD = '初始2条业务记录如下：'
REC1 = 'PO-DEMO-001，供应商模拟供应商甲，采购日期2026-01-05，订单状态开立，含税金额1130，备注演示用模拟记录，明细共1行：物料编码DEMO-101、物料名称模拟物料一、数量2、单价500、金额1000。'
REC2 = 'PO-DEMO-002，供应商模拟供应商乙，采购日期2026-01-06，订单状态已审核，含税金额678，备注演示用模拟记录，明细共1行：物料编码DEMO-102、物料名称模拟物料二、数量3、单价200、金额600。'
DETAIL_COLS = '物料明细（物料编码、物料名称、数量、单价、金额）'
QUOTES = [LIST, ACTIONS, STATUS, FIELDS, REC_HEAD, REC1, REC2, DETAIL_COLS, '订单编号', '供应商',
          '本次不生成业务流程图', '带工作台', '采购订单编辑页支持新增和编辑订单', '保存后跳转到详情页', '编辑支持增行、删行']
missing = [q for q in QUOTES if q not in source]
if missing:
    sys.exit('原文缺少以下引文，不能套用本样例答案：' + ' / '.join(missing))

refresh = subprocess.run(
    ['node', str(engine / 'scripts/requirement-plan.mjs'), 'refresh-review',
     '--packet', str(work / 'plan.json.packet.json'),
     '--plan', str(work / 'plan-revised.json'),
     '--out', str(out)], capture_output=True, text=True)
(out.parent / (args.out + '.refresh.out')).write_text(refresh.stdout + refresh.stderr, encoding='utf-8')
if refresh.returncode != 0:
    sys.exit('refresh-review 失败：\n' + (refresh.stdout + refresh.stderr)[-3000:])

continuation = json.loads((out / 'refresh-receipt.json').read_text(encoding='utf-8'))['continuation']
answers = json.loads(json.dumps(continuation['authoring']['template']))
answers['reviewer'] = 'agent:bip-prototype'
answers['reviewStatus'] = 'complete'

decisions = {
    'pending-1': dict(
        sourceQuote=LIST,
        deliveredBy=['page:PurchaseOrderList', 'page:PurchaseOrderDetail', 'page:PurchaseOrderEdit'],
        decision='逐句核对原文：列表五个字段与查询、高级查询、查看详情、新增、编辑、复制，订单状态三个选项，详情基本信息与物料明细，编辑页增行、删行与保存后跳转详情，带工作台，均由当前三页配置实现。原文未声明删除、必填、精度与自动计算，未作推定。'),
    'pending-2': dict(
        sourceQuote='供应商',
        deliveredBy=['field:PurchaseOrderList.supplier', 'field:PurchaseOrderDetail.supplier', 'field:PurchaseOrderEdit.supplier'],
        decision='供应商按原文作为普通文本字段展示；原文未声明参照档案、树或表格结构，不推定参照来源。'),
    'pending-3': dict(
        sourceQuote=LIST,
        deliveredBy=['action:PurchaseOrderList.search', 'action:PurchaseOrderList.advanced-search', 'action:PurchaseOrderList.browse',
                     'action:PurchaseOrderList.create', 'action:PurchaseOrderList.edit', 'action:PurchaseOrderList.copy'],
        decision='列表声明查询、高级查询、查看详情、新增、编辑、复制六个动作；原文未声明删除，未增加任何写操作。'),
    'pending-4': dict(
        sourceQuote=FIELDS,
        deliveredBy=['field:PurchaseOrderList.orderNo', 'field:PurchaseOrderList.supplier', 'field:PurchaseOrderList.orderDate',
                     'field:PurchaseOrderList.status', 'field:PurchaseOrderList.amount'],
        decision='列表五个字段按原文配置类型：订单编号为文本，采购日期为日期，订单状态使用原文三个选项，含税金额为金额，供应商为文本。原文未声明必填、默认值与精度，不推定；备注仅在详情句中声明，配置在详情页与编辑页。'),
    'pending-5': dict(
        sourceQuote='订单编号',
        deliveredBy=['field:PurchaseOrderList.orderNo', 'action:PurchaseOrderList.browse', 'page:PurchaseOrderDetail'],
        decision='订单编号作为业务编码展示，并链接到同一条记录的详情页；内部运行时 id 只用于同一记录路由与存储，不进入业务字段、表头或查询。'),
    'pending-6': dict(
        sourceQuote=REC_HEAD,
        deliveredBy=['field:PurchaseOrderList.orderNo', 'field:PurchaseOrderList.supplier', 'field:PurchaseOrderDetail.detail-detail.itemCode'],
        decision='原文显式声明初始2条业务记录，配置的两条记录及其物料明细与原文逐项一致，备注标注为演示用模拟记录；除此之外未生成任何业务行或候选。'),
}
for item in answers['decisions']:
    item.update(status='resolved', **decisions[item['id']])

answers['additionalFindings'] = [{
    'id': 'detail-amount-no-formula',
    'sourceQuote': DETAIL_COLS,
    'status': 'resolved',
    'deliveredBy': ['field:PurchaseOrderDetail.detail-detail.amount', 'field:PurchaseOrderEdit.detail-material.amount'],
    'resolution': {
        'decision': '原文未声明金额等于数量乘单价，也未声明任何合计规则；明细金额按原文字段展示，不推定公式与汇总。',
        'sourceQuote': DETAIL_COLS}}]
answers['businessFlowDiagram'] = {'choice': 'skip', 'sourceQuote': '本次不生成业务流程图'}
answers['shellScope'] = {'sourceQuote': '带工作台'}
answers['requirementCoverage'] = {'unimplemented': [], 'approximated': []}
answers['requirementAttestation'] = {
    'delivered': 'FULL',
    'reason': '原文全部条款均已由当前三页配置实现并逐句核对：列表五个字段与六个动作、订单状态三个选项、详情基本信息与物料明细、编辑页增行删行与保存后跳转详情、带工作台、初始两条演示记录；无未实现或近似条款。'}
answers['pageScopes'] = {
    'PurchaseOrderList': {
        'sourceQuotes': [STATUS, REC_HEAD, REC1, REC2],
        'actionScopes': [
            {'action': 'browse', 'surface': 'row', 'sourceQuote': ACTIONS},
            {'action': 'create', 'surface': 'toolbar', 'sourceQuote': ACTIONS},
            {'action': 'edit', 'surface': 'row', 'sourceQuote': ACTIONS},
            {'action': 'copy', 'surface': 'row', 'sourceQuote': ACTIONS}]},
    'PurchaseOrderDetail': {
        'actionScopes': [{'action': 'edit', 'surface': 'toolbar', 'sourceQuote': '采购订单编辑页支持新增和编辑订单'}]},
    'PurchaseOrderEdit': {
        'actionScopes': [
            {'action': 'save', 'surface': 'footer', 'sourceQuote': '保存后跳转到详情页'},
            {'action': 'add-row', 'surface': 'toolbar', 'sourceQuote': '编辑支持增行、删行'},
            {'action': 'delete-row', 'surface': 'toolbar', 'sourceQuote': '编辑支持增行、删行'}]}}

answers_file = pathlib.Path(continuation['authoring']['answersFile'])
answers_file.write_text(json.dumps(answers, ensure_ascii=False, indent=1), encoding='utf-8')

apply = subprocess.run(continuation['nextCommand'], capture_output=True, text=True)
(out.parent / (args.out + '.apply.out')).write_text(apply.stdout + apply.stderr, encoding='utf-8')
print('apply-review exit', apply.returncode)
print((apply.stdout + apply.stderr)[-3000:])
sys.exit(apply.returncode)
