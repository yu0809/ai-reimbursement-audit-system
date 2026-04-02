import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tempRoot = mkdtempSync(join(tmpdir(), 'reimburse-app-'));
process.env.REIMBURSE_DATA_DIR = tempRoot;
process.env.REIMBURSE_DB_PATH = join(tempRoot, 'runtime.db');
process.env.KIMI_API_KEY = '';

const { login } = await import('../src/services/auth-service.js');
const { getBootstrapData } = await import('../src/services/meta-service.js');
const { createExpense, runExpenseAiReview, submitExpense } = await import('../src/services/expense-service.js');
const { approveTask, listTodoTasks } = await import('../src/services/workflow-service.js');
const { ocrInvoice } = await import('../src/services/invoice-service.js');
const { getUserById, getUserByUsername } = await import('../src/services/reference-service.js');

const context = { ip: '127.0.0.1', userAgent: 'node:test' };

function actor(username) {
  const user = getUserByUsername(username);
  return getUserById(user.id);
}

test.after(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

test('登录并读取基础字典', () => {
  const result = login('admin', 'Admin@123', context);
  assert.ok(result.token);
  const bootstrap = getBootstrapData(actor('admin'));
  assert.equal(bootstrap.currentUser.username, 'admin');
  assert.ok(bootstrap.projects.length >= 1);
});

test('创建伙食补助单并提交进入审批流', async () => {
  const applicant = actor('zhangsan');
  const created = createExpense(
    {
      projectId: 1,
      expenseDate: '2026-03-25',
      expenseType: '差旅费',
      remark: '现场勘察伙食补助',
      items: [
        {
          category: '伙食补助',
          amount: 100,
          expenseDate: '2026-03-25',
          description: '现场勘察补助',
          metadata: { days: 1 }
        }
      ]
    },
    applicant,
    context
  );

  const submitted = await submitExpense(created.id, applicant, context);
  assert.equal(submitted.status, 'APPROVING');
  assert.equal(submitted.currentTask.nodeName, '项目负责人审核');
});

test('项目负责人审批后流转到部门负责人', async () => {
  const applicant = actor('zhangsan');
  const created = createExpense(
    {
      projectId: 1,
      expenseDate: '2026-03-25',
      expenseType: '差旅费',
      remark: '审批推进测试',
      items: [
        {
          category: '伙食补助',
          amount: 100,
          expenseDate: '2026-03-25',
          description: '测试审批推进',
          metadata: { days: 1 }
        }
      ]
    },
    applicant,
    context
  );
  await submitExpense(created.id, applicant, context);

  const pm = actor('wangpm');
  const todoTask = listTodoTasks(pm).find((item) => item.expenseId === created.id);
  assert.ok(todoTask);

  const approved = approveTask(todoTask.id, pm, '项目属实，同意', context);
  assert.equal(approved.currentTask.nodeName, '部门负责人审批');
});

test('重复发票会被 AI 审核阻断提交', async () => {
  const applicant = actor('zhangsan');
  const created = createExpense(
    {
      projectId: 1,
      expenseDate: '2026-03-25',
      expenseType: '差旅费',
      remark: '重复发票测试',
      items: [
        {
          category: '交通费',
          amount: 860,
          invoiceId: 1,
          expenseDate: '2026-03-05',
          description: '重复使用已存在发票',
          metadata: { transportType: '火车', seatClass: '二等座' }
        }
      ]
    },
    applicant,
    context
  );

  await assert.rejects(() => submitExpense(created.id, applicant, context), {
    code: 'AI_REVIEW_REJECTED'
  });
});

test('OCR 文本解析可提取关键发票字段', () => {
  const result = ocrInvoice({
    rawText: `
      增值税普通发票
      发票代码: 144032001234
      发票号码: 58203419
      开票日期: 2026-03-25
      价税合计: 860.00
      销售方名称: 上海高铁服务有限公司
      销售方税号: 91310000MA12345678
      购买方名称: 市政设计院
      购买方税号: 91310101MA1FAKE998
    `
  });

  assert.equal(result.provider, 'text-parser');
  assert.equal(result.parsed.invoiceNumber, '58203419');
  assert.equal(result.parsed.invoiceCode, '144032001234');
  assert.equal(result.parsed.invoiceDate, '2026-03-25');
  assert.equal(result.parsed.totalAmount, 860);
  assert.equal(result.parsed.sellerName, '上海高铁服务有限公司');
});

test('未配置 Kimi 时 AI 预审回退到规则审核', async () => {
  const applicant = actor('zhangsan');
  const created = createExpense(
    {
      projectId: 1,
      expenseDate: '2026-03-25',
      expenseType: '差旅费',
      remark: 'AI 预审回退测试',
      items: [
        {
          category: '伙食补助',
          amount: 100,
          expenseDate: '2026-03-25',
          description: 'AI 回退验证',
          metadata: { days: 1 }
        }
      ]
    },
    applicant,
    context
  );

  const reviewed = await runExpenseAiReview(created.id, applicant, context);
  assert.equal(reviewed.aiReview.reviewType, 'RULE');
  assert.equal(reviewed.aiReview.llmAnalysis.status, 'disabled');
});
