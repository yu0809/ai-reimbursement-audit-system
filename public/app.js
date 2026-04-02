const root = document.getElementById('app');

const state = {
  token: localStorage.getItem('token'),
  bootstrap: null,
  route: location.hash.replace('#', '') || 'dashboard',
  flash: null,
  dashboard: null,
  expenses: [],
  selectedExpense: null,
  expenseDraft: null,
  invoices: [],
  approvals: [],
  selectedApprovalTask: null,
  selectedApprovalExpense: null,
  approvalForm: {
    comment: '同意',
    targetUserId: ''
  },
  reports: null,
  auditLogs: [],
  changes: [],
  invoiceDraft: {
    rawText: '',
    originalName: '',
    mimeType: '',
    contentBase64: '',
    invoice: {
      invoiceType: '增值税普通发票',
      invoiceDate: new Date().toISOString().slice(0, 10),
      totalAmount: 0,
      purchaserName: '市政设计院',
      purchaserTaxNo: '91310101MA1FAKE998'
    }
  }
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function setFlash(type, message) {
  state.flash = { type, message };
  render();
}

function clearFlash() {
  state.flash = null;
}

async function api(path, options = {}) {
  const headers = {
    'content-type': 'application/json',
    ...(options.headers ?? {})
  };
  if (state.token) {
    headers.authorization = `Bearer ${state.token}`;
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  if (response.status === 204) {
    return null;
  }
  const payload = await response.json();
  if (!response.ok || payload.code !== 0) {
    const error = new Error(payload.message || '请求失败');
    error.details = payload.details ?? null;
    throw error;
  }
  return payload.data;
}

async function loadBootstrap() {
  state.bootstrap = await api('/api/v1/meta/bootstrap');
}

async function loadDashboard() {
  state.dashboard = await api('/api/v1/dashboard/summary');
}

async function loadExpenses(selectedId = null) {
  state.expenses = await api('/api/v1/expenses');
  const targetId = selectedId ?? state.selectedExpense?.id ?? state.expenses[0]?.id ?? null;
  if (targetId) {
    await selectExpense(targetId, false);
  } else {
    state.selectedExpense = null;
    state.expenseDraft = buildEmptyExpense();
  }
}

async function selectExpense(expenseId, rerender = true) {
  state.selectedExpense = await api(`/api/v1/expenses/${expenseId}`);
  state.expenseDraft = mapExpenseToDraft(state.selectedExpense);
  if (rerender) {
    render();
  }
}

async function loadInvoices() {
  state.invoices = await api('/api/v1/invoices');
}

async function loadApprovals() {
  state.approvals = await api('/api/v1/approvals/todo');
  if (state.approvals.length) {
    const taskId = state.selectedApprovalTask?.id ?? state.approvals[0].id;
    await selectApprovalTask(taskId, false);
  } else {
    state.selectedApprovalTask = null;
    state.selectedApprovalExpense = null;
  }
}

async function selectApprovalTask(taskId, rerender = true) {
  const task = state.approvals.find((item) => item.id === Number(taskId));
  if (!task) {
    return;
  }
  state.selectedApprovalTask = task;
  state.selectedApprovalExpense = await api(`/api/v1/expenses/${task.expenseId}`);
  state.approvalForm.comment = '同意';
  state.approvalForm.targetUserId = '';
  if (rerender) {
    render();
  }
}

async function loadReports() {
  state.reports = await api('/api/v1/reports/overview');
}

async function loadAudit() {
  const [logs, changes] = await Promise.all([api('/api/v1/audit/logs'), api('/api/v1/audit/changes')]);
  state.auditLogs = logs;
  state.changes = changes;
}

function buildEmptyExpense() {
  const projectId = state.bootstrap?.projects?.[0]?.id ?? '';
  return {
    id: null,
    projectId,
    expenseDate: new Date().toISOString().slice(0, 10),
    expenseType: '差旅费',
    remark: '',
    items: [
      {
        category: '交通费',
        subCategory: '火车',
        amount: 0,
        invoiceId: '',
        expenseDate: new Date().toISOString().slice(0, 10),
        description: '',
        startPlace: '',
        endPlace: '',
        metadata: {
          transportType: '火车',
          seatClass: '二等座'
        }
      }
    ]
  };
}

function mapExpenseToDraft(expense) {
  return {
    id: expense.id,
    projectId: expense.projectId ?? '',
    expenseDate: expense.expenseDate,
    expenseType: expense.expenseType ?? '其他费用',
    remark: expense.remark ?? '',
    status: expense.status,
    items: (expense.items ?? []).map((item) => ({
      category: item.category,
      subCategory: item.subCategory ?? '',
      amount: item.amount,
      invoiceId: item.invoiceId ?? '',
      expenseDate: item.expenseDate ?? expense.expenseDate,
      description: item.description ?? '',
      startPlace: item.startPlace ?? '',
      endPlace: item.endPlace ?? '',
      metadata: item.metadata ?? {}
    }))
  };
}

function draftEditable() {
  return !state.selectedExpense || ['DRAFT', 'REJECTED', 'WITHDRAWN'].includes(state.selectedExpense.status);
}

async function ensureRouteData() {
  if (state.route === 'dashboard') {
    await loadDashboard();
  }
  if (state.route === 'expenses') {
    await Promise.all([loadInvoices(), loadExpenses()]);
  }
  if (state.route === 'invoices') {
    await loadInvoices();
  }
  if (state.route === 'approvals') {
    await loadApprovals();
  }
  if (state.route === 'reports') {
    await loadReports();
  }
  if (state.route === 'audit') {
    await loadAudit();
  }
}

async function initialize() {
  try {
    if (!state.token) {
      render();
      return;
    }
    await loadBootstrap();
    await ensureRouteData();
    render();
  } catch (error) {
    localStorage.removeItem('token');
    state.token = null;
    state.bootstrap = null;
    setFlash('error', error.message);
  }
}

function badge(status) {
  return `<span class="status-badge status-${status}">${status}</span>`;
}

function riskBadge(level) {
  if (!level) {
    return '';
  }
  return `<span class="risk-badge risk-${level}">${level}</span>`;
}

function formatCurrency(value) {
  return `¥${Number(value || 0).toFixed(2)}`;
}

function navItem(route, label, icon) {
  return `<button data-nav="${route}" class="${state.route === route ? 'active' : ''}"><span>${icon}</span><span>${label}</span></button>`;
}

function renderFlash() {
  if (!state.flash) {
    return '';
  }
  return `<div class="flash ${state.flash.type}">${escapeHtml(state.flash.message)}</div>`;
}

function renderLogin() {
  const demos = [
    ['admin', 'Admin@123', '系统管理员'],
    ['zhangsan', 'Admin@123', '普通员工'],
    ['chenfinance', 'Admin@123', '财务审核'],
    ['sunleader', 'Admin@123', '分管领导']
  ];

  root.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <section class="login-hero">
          <div class="chip-row">
            <span class="chip">OCR 票据识别</span>
            <span class="chip">AI 规则审核</span>
            <span class="chip">审计留痕</span>
          </div>
          <h1>市政设计院<br />AI 审核报销单系统</h1>
          <p>按目录中的设计文档落地的可运行版本，覆盖报销单、发票池、AI 审核、审批流和审计日志。</p>
          <div class="panel" style="margin-top:24px;background:rgba(255,255,255,0.12);border-color:rgba(255,255,255,0.18);color:#fff;">
            <h3>已实现能力</h3>
            <div class="list-stack">
              <div class="list-card" style="background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.12);box-shadow:none;">
                报销标准校验：差旅费、住宿费、业务招待费、专家咨询费、预算阈值、重复发票、抬头税号一致性。
              </div>
              <div class="list-card" style="background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.12);box-shadow:none;">
                审批流规则：项目负责人、部门负责人、财务、分管领导、院领导按金额与风险自动编排。
              </div>
            </div>
          </div>
        </section>
        <section class="login-form">
          <div>
            <h2>登录系统</h2>
            <p class="muted">默认演示账号已写入数据库，密码统一为 <strong>Admin@123</strong>。</p>
          </div>
          ${renderFlash()}
          <form id="login-form" class="list-stack">
            <div class="field">
              <label>用户名</label>
              <input name="username" value="admin" autocomplete="username" />
            </div>
            <div class="field">
              <label>密码</label>
              <input name="password" type="password" value="Admin@123" autocomplete="current-password" />
            </div>
            <button class="btn primary" type="submit">登录并进入工作台</button>
          </form>
          <div>
            <h3>演示账号</h3>
            <div class="demo-list">
              ${demos
                .map(
                  ([username, password, role]) => `
                    <div class="demo-item">
                      <div>
                        <strong>${username}</strong>
                        <div class="helper">${role}</div>
                      </div>
                      <button class="btn secondary small" data-fill-login="${username}|${password}">填入</button>
                    </div>
                  `
                )
                .join('')}
            </div>
          </div>
        </section>
      </div>
    </div>
  `;
}

function renderDashboard() {
  const dashboard = state.dashboard ?? {
    stats: { draft: 0, approving: 0, approved: 0, rejected: 0, totalAmount: 0, todoCount: 0 },
    recentExpenses: [],
    todoTasks: [],
    notifications: [],
    budgetAlerts: []
  };
  return `
    <div class="grid-metrics">
      <div class="metric-card">
        <div class="label">待提交</div>
        <div class="value">${dashboard.stats.draft}</div>
        <div class="helper">草稿报销单</div>
      </div>
      <div class="metric-card">
        <div class="label">审批中</div>
        <div class="value">${dashboard.stats.approving}</div>
        <div class="helper">当前流转单据</div>
      </div>
      <div class="metric-card">
        <div class="label">已通过</div>
        <div class="value">${dashboard.stats.approved}</div>
        <div class="helper">累计完成审批</div>
      </div>
      <div class="metric-card">
        <div class="label">待办任务</div>
        <div class="value">${dashboard.stats.todoCount}</div>
        <div class="helper">当前用户待处理</div>
      </div>
    </div>
    <div class="layout-two">
      <section class="panel">
        <div class="panel-header">
          <h3>最近报销</h3>
          <button class="btn secondary small" data-nav="expenses">进入报销管理</button>
        </div>
        <div class="list-stack">
          ${
            dashboard.recentExpenses.length
              ? dashboard.recentExpenses
                  .map(
                    (item) => `
                      <div class="list-card">
                        <div class="headline">
                          <strong>${escapeHtml(item.expenseNo)}</strong>
                          ${badge(item.status)}
                        </div>
                        <div>${escapeHtml(item.expenseType)} · ${formatCurrency(item.totalAmount)} ${riskBadge(item.aiRiskLevel)}</div>
                        <div class="helper">${escapeHtml(item.projectName ?? '未关联项目')} · ${escapeHtml(item.userName)}</div>
                      </div>
                    `
                  )
                  .join('')
              : '<div class="empty-state">暂无报销记录</div>'
          }
        </div>
      </section>
      <section class="panel">
        <div class="panel-header">
          <h3>待办与通知</h3>
          <button class="btn secondary small" data-nav="approvals">进入审批中心</button>
        </div>
        <div class="list-stack">
          ${
            dashboard.todoTasks.length
              ? dashboard.todoTasks
                  .map(
                    (task) => `
                      <div class="list-card">
                        <div class="headline">
                          <strong>${escapeHtml(task.expenseNo)}</strong>
                          ${riskBadge(task.aiRiskLevel)}
                        </div>
                        <div>${escapeHtml(task.nodeName)} · ${formatCurrency(task.totalAmount)}</div>
                        <div class="helper">${escapeHtml(task.projectName ?? '未关联项目')} · 申请人 ${escapeHtml(task.applicantName)}</div>
                      </div>
                    `
                  )
                  .join('')
              : dashboard.notifications
                  .map(
                    (notice) => `
                      <div class="list-card">
                        <strong>${escapeHtml(notice.title)}</strong>
                        <div class="helper">${escapeHtml(notice.content)}</div>
                      </div>
                    `
                  )
                  .join('') || '<div class="empty-state">当前没有待办事项</div>'
          }
        </div>
      </section>
    </div>
    <section class="panel">
      <div class="panel-header">
        <h3>预算预警</h3>
        <button class="btn secondary small" data-nav="reports">查看统计报表</button>
      </div>
      <div class="bar-list">
        ${
          dashboard.budgetAlerts.length
            ? dashboard.budgetAlerts
                .map(
                  (project) => `
                    <div class="bar-row">
                      <div class="meta">
                        <span>${escapeHtml(project.name)}</span>
                        <span>${formatCurrency(project.usedBudget)} / ${formatCurrency(project.totalBudget)} · ${project.warningLevel}</span>
                      </div>
                      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(project.usageRatio * 100, 100)}%"></div></div>
                    </div>
                  `
                )
                .join('')
            : '<div class="empty-state">当前没有预算预警</div>'
        }
      </div>
    </section>
  `;
}

function renderInvoiceOptions(selectedValue) {
  return `
    <option value="">不关联发票</option>
    ${state.invoices
      .map(
        (invoice) => `
          <option value="${invoice.id}" ${String(selectedValue) === String(invoice.id) ? 'selected' : ''}>
            ${escapeHtml(invoice.invoiceNumber)} · ${escapeHtml(invoice.invoiceType)} · ${formatCurrency(invoice.totalAmount)}
          </option>
        `
      )
      .join('')}
  `;
}

function renderMetadataFields(item, index, disabled) {
  const m = item.metadata ?? {};
  const readonly = disabled ? 'disabled' : '';
  if (item.category === '交通费') {
    return `
      <div class="field"><label>交通工具</label><select name="item.${index}.metadata.transportType" ${readonly}><option ${m.transportType === '火车' ? 'selected' : ''}>火车</option><option ${m.transportType === '高铁' ? 'selected' : ''}>高铁</option><option ${m.transportType === '飞机' ? 'selected' : ''}>飞机</option></select></div>
      <div class="field"><label>座席/舱位</label><input name="item.${index}.metadata.seatClass" value="${escapeHtml(m.seatClass ?? '')}" ${readonly} /></div>
      <div class="field"><label>出发地</label><input name="item.${index}.startPlace" value="${escapeHtml(item.startPlace ?? '')}" ${readonly} /></div>
      <div class="field"><label>目的地</label><input name="item.${index}.endPlace" value="${escapeHtml(item.endPlace ?? '')}" ${readonly} /></div>
    `;
  }
  if (item.category === '住宿费') {
    return `
      <div class="field"><label>城市等级</label><select name="item.${index}.metadata.cityClass" ${readonly}><option ${m.cityClass === '一线城市' ? 'selected' : ''}>一线城市</option><option ${m.cityClass === '二线城市' ? 'selected' : ''}>二线城市</option><option ${m.cityClass === '其他城市' || !m.cityClass ? 'selected' : ''}>其他城市</option></select></div>
      <div class="field"><label>住宿晚数</label><input type="number" min="1" name="item.${index}.metadata.nights" value="${escapeHtml(m.nights ?? 1)}" ${readonly} /></div>
      <div class="field"><label>旺季上浮</label><select name="item.${index}.metadata.peakSeason" ${readonly}><option value="false" ${String(m.peakSeason) !== 'true' ? 'selected' : ''}>否</option><option value="true" ${String(m.peakSeason) === 'true' ? 'selected' : ''}>是</option></select></div>
      <div class="field"><label>同性同住</label><select name="item.${index}.metadata.sharedRoom" ${readonly}><option value="false" ${String(m.sharedRoom) !== 'true' ? 'selected' : ''}>否</option><option value="true" ${String(m.sharedRoom) === 'true' ? 'selected' : ''}>是</option></select></div>
    `;
  }
  if (item.category === '业务招待费') {
    return `
      <div class="field"><label>接待等级</label><select name="item.${index}.metadata.receptionLevel" ${readonly}><option ${m.receptionLevel === '一般接待' || !m.receptionLevel ? 'selected' : ''}>一般接待</option><option ${m.receptionLevel === '重要接待' ? 'selected' : ''}>重要接待</option><option ${m.receptionLevel === '外事接待' ? 'selected' : ''}>外事接待</option></select></div>
      <div class="field"><label>接待人数</label><input type="number" min="1" name="item.${index}.metadata.attendeeCount" value="${escapeHtml(m.attendeeCount ?? 1)}" ${readonly} /></div>
      <div class="field"><label>陪餐人数</label><input type="number" min="0" name="item.${index}.metadata.internalCompanions" value="${escapeHtml(m.internalCompanions ?? 0)}" ${readonly} /></div>
      <div class="field"><label>含烟酒</label><select name="item.${index}.metadata.hasAlcohol" ${readonly}><option value="false" ${String(m.hasAlcohol) !== 'true' ? 'selected' : ''}>否</option><option value="true" ${String(m.hasAlcohol) === 'true' ? 'selected' : ''}>是</option></select></div>
    `;
  }
  if (item.category === '专家咨询费') {
    return `
      <div class="field"><label>专家职称</label><select name="item.${index}.metadata.expertLevel" ${readonly}><option ${m.expertLevel === '院士' ? 'selected' : ''}>院士</option><option ${m.expertLevel === '教授' ? 'selected' : ''}>教授</option><option ${m.expertLevel === '其他' || !m.expertLevel ? 'selected' : ''}>其他</option></select></div>
      <div class="field"><label>半天数量</label><input type="number" min="1" name="item.${index}.metadata.halfDays" value="${escapeHtml(m.halfDays ?? 1)}" ${readonly} /></div>
    `;
  }
  if (item.category === '伙食补助' || item.category === '公杂费') {
    return `<div class="field"><label>天数</label><input type="number" min="1" name="item.${index}.metadata.days" value="${escapeHtml(m.days ?? 1)}" ${readonly} /></div>`;
  }
  return '';
}

function renderExpenses() {
  const draft = state.expenseDraft ?? buildEmptyExpense();
  const editable = draftEditable();
  return `
    <div class="expense-layout">
      <section class="panel">
        <div class="panel-header">
          <h3>报销单列表</h3>
          <div class="actions-row">
            <button class="btn secondary small" data-action="refresh-expenses">刷新</button>
            <button class="btn primary small" data-action="new-expense">新建</button>
          </div>
        </div>
        <div class="list-stack">
          ${
            state.expenses.length
              ? state.expenses
                  .map(
                    (expense) => `
                      <button class="list-card ${state.selectedExpense?.id === expense.id ? 'selected' : ''}" data-action="select-expense" data-id="${expense.id}" style="text-align:left;">
                        <div class="headline">
                          <strong>${escapeHtml(expense.expenseNo)}</strong>
                          ${badge(expense.status)}
                        </div>
                        <div>${escapeHtml(expense.expenseType)} · ${formatCurrency(expense.totalAmount)} ${riskBadge(expense.aiRiskLevel)}</div>
                        <div class="helper">${escapeHtml(expense.projectName ?? '未关联项目')} · ${escapeHtml(expense.userName)}</div>
                      </button>
                    `
                  )
                  .join('')
              : '<div class="empty-state">当前没有报销单，点击右上角“新建”。</div>'
          }
        </div>
      </section>
      <section class="panel">
        <div class="panel-header">
          <h3>${draft.id ? `编辑 ${escapeHtml(state.selectedExpense?.expenseNo ?? '')}` : '新建报销单'}</h3>
          <div class="actions-row">
            <button class="btn secondary small" data-action="save-expense">保存草稿</button>
            <button class="btn secondary small" data-action="run-ai-review" ${draft.id ? '' : 'disabled'}>AI 预审</button>
            <button class="btn success small" data-action="submit-expense" ${editable ? '' : 'disabled'}>提交报销</button>
            <button class="btn ghost small" data-action="withdraw-expense" ${state.selectedExpense && ['APPROVING', 'PENDING_APPROVAL'].includes(state.selectedExpense.status) ? '' : 'disabled'}>撤回</button>
            <button class="btn danger small" data-action="delete-expense" ${editable && draft.id ? '' : 'disabled'}>删除</button>
          </div>
        </div>
        ${state.selectedExpense?.aiReview ? renderAiReview(state.selectedExpense.aiReview) : ''}
        <div class="form-grid">
          <div class="field">
            <label>报销类型</label>
            <select name="expense.expenseType" ${editable ? '' : 'disabled'}>
              ${state.bootstrap.dictionaries.expenseCategories
                .map((item) => `<option ${draft.expenseType === item ? 'selected' : ''}>${item}</option>`)
                .join('')}
            </select>
          </div>
          <div class="field">
            <label>所属项目</label>
            <select name="expense.projectId" ${editable ? '' : 'disabled'}>
              <option value="">未指定项目</option>
              ${state.bootstrap.projects
                .map(
                  (project) => `<option value="${project.id}" ${String(draft.projectId) === String(project.id) ? 'selected' : ''}>${escapeHtml(project.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label>报销日期</label>
            <input type="date" name="expense.expenseDate" value="${escapeHtml(draft.expenseDate)}" ${editable ? '' : 'disabled'} />
          </div>
          <div class="field-wide">
            <label>报销事由</label>
            <textarea name="expense.remark" ${editable ? '' : 'disabled'}>${escapeHtml(draft.remark)}</textarea>
          </div>
        </div>
        <div class="panel-header" style="margin-top:18px;">
          <h3>费用明细</h3>
          <button class="btn secondary small" data-action="add-item" ${editable ? '' : 'disabled'}>添加明细</button>
        </div>
        ${
          draft.items
            .map(
              (item, index) => `
                <div class="item-card">
                  <div class="panel-header">
                    <h4>明细 ${index + 1}</h4>
                    <button class="btn danger small" data-action="remove-item" data-index="${index}" ${editable ? '' : 'disabled'}>删除</button>
                  </div>
                  <div class="form-grid">
                    <div class="field">
                      <label>费用类别</label>
                      <select name="item.${index}.category" ${editable ? '' : 'disabled'}>
                        ${state.bootstrap.dictionaries.expenseCategories
                          .map((value) => `<option ${item.category === value ? 'selected' : ''}>${value}</option>`)
                          .join('')}
                      </select>
                    </div>
                    <div class="field">
                      <label>子类别</label>
                      <input name="item.${index}.subCategory" value="${escapeHtml(item.subCategory ?? '')}" ${editable ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>金额</label>
                      <input type="number" min="0" step="0.01" name="item.${index}.amount" value="${escapeHtml(item.amount ?? 0)}" ${editable ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>费用日期</label>
                      <input type="date" name="item.${index}.expenseDate" value="${escapeHtml(item.expenseDate ?? draft.expenseDate)}" ${editable ? '' : 'disabled'} />
                    </div>
                    <div class="field">
                      <label>关联发票</label>
                      <select name="item.${index}.invoiceId" ${editable ? '' : 'disabled'}>
                        ${renderInvoiceOptions(item.invoiceId)}
                      </select>
                    </div>
                    <div class="field-wide">
                      <label>费用说明</label>
                      <textarea name="item.${index}.description" ${editable ? '' : 'disabled'}>${escapeHtml(item.description ?? '')}</textarea>
                    </div>
                    ${renderMetadataFields(item, index, !editable)}
                  </div>
                </div>
              `
            )
            .join('')
        }
        ${state.selectedExpense ? renderExpenseAudit(state.selectedExpense) : ''}
      </section>
    </div>
  `;
}

function renderAiReview(review) {
  const llm = review.llmAnalysis;
  return `
    <section class="section-card" style="margin-bottom:18px;">
      <div class="panel-header">
        <h3>AI 智能审核报告</h3>
        <div>
          <strong>${review.overallScore}/100</strong>
          ${riskBadge(review.riskLevel)}
        </div>
      </div>
      ${
        llm
          ? `
            <div class="list-card" style="margin-bottom:12px;">
              <strong>Kimi 语义分析</strong> ${badge(llm.status === 'success' ? '已启用' : llm.status === 'disabled' ? '未配置' : '已回退')}
              <div class="helper">${escapeHtml(llm.summary ?? '')}</div>
              <div class="helper">建议决策：${escapeHtml(llm.suggestedDecision ?? review.decision)} · 建议风险：${escapeHtml(llm.suggestedRiskLevel ?? review.riskLevel)}${llm.confidence != null ? ` · 置信度 ${(Number(llm.confidence) * 100).toFixed(1)}%` : ''}</div>
            </div>
          `
          : ''
      }
      <div class="chip-row">
        ${review.suggestions.map((tip) => `<span class="chip">${escapeHtml(tip)}</span>`).join('')}
      </div>
      <div class="list-stack" style="margin-top:12px;">
        ${
          review.issues.length
            ? review.issues
                .map(
                  (issue) => `
                    <div class="list-card">
                      <strong>${escapeHtml(issue.code)}</strong> ${riskBadge(issue.level)}
                      <div class="helper">${escapeHtml(issue.message)}</div>
                    </div>
                  `
                )
                .join('')
            : '<div class="list-card">未发现明显风险，建议正常流转审批。</div>'
        }
      </div>
      ${
        llm?.keyRisks?.length
          ? `
            <div class="list-stack" style="margin-top:12px;">
              ${llm.keyRisks
                .map(
                  (risk) => `
                    <div class="list-card">
                      <strong>${escapeHtml(risk.title)}</strong> ${riskBadge(risk.level)}
                      <div class="helper">${escapeHtml(risk.detail)}</div>
                      <div>${escapeHtml(risk.recommendation ?? '')}</div>
                    </div>
                  `
                )
                .join('')}
            </div>
          `
          : ''
      }
    </section>
  `;
}

function renderExpenseAudit(expense) {
  return `
    <section class="split" style="margin-top:18px;">
      <div class="section-card">
        <h3>审批记录</h3>
        <div class="timeline">
          ${
            expense.workflowHistory.length
              ? expense.workflowHistory
                  .map(
                    (item) => `
                      <div class="timeline-item">
                        <strong>${escapeHtml(item.nodeName)} · ${escapeHtml(item.action)}</strong>
                        <div class="helper">${escapeHtml(item.assigneeName ?? '系统')} · ${escapeHtml(item.actionTime)}</div>
                        <div>${escapeHtml(item.comment ?? '')}</div>
                      </div>
                    `
                  )
                  .join('')
              : '<div class="empty-state">尚未进入审批流程</div>'
          }
        </div>
      </div>
      <div class="section-card">
        <h3>报销概览</h3>
        <table class="table">
          <tr><th>单号</th><td>${escapeHtml(expense.expenseNo ?? '新建中')}</td></tr>
          <tr><th>状态</th><td>${badge(expense.status ?? 'DRAFT')}</td></tr>
          <tr><th>总金额</th><td>${formatCurrency(expense.totalAmount ?? 0)}</td></tr>
          <tr><th>当前节点</th><td>${escapeHtml(expense.currentTask?.nodeName ?? '未提交')}</td></tr>
        </table>
      </div>
    </section>
  `;
}

function renderInvoices() {
  return `
    <div class="split">
      <section class="panel">
        <div class="panel-header">
          <h3>发票上传与模拟 OCR</h3>
          <div class="actions-row">
            <button class="btn secondary small" data-action="parse-ocr">解析 OCR 文本</button>
            <button class="btn primary small" data-action="save-invoice">上传入池</button>
          </div>
        </div>
        <div class="form-grid">
          <div class="field-wide">
            <label>OCR 文本</label>
            <textarea name="invoice.rawText">${escapeHtml(state.invoiceDraft.rawText)}</textarea>
          </div>
          <div class="field-wide">
            <label>附件文件</label>
            <input type="file" data-file="invoice" />
            <div class="file-note">${state.invoiceDraft.originalName ? `已选择：${escapeHtml(state.invoiceDraft.originalName)}` : '可选，图片/PDF 会以 base64 送入后端，并调用 PaddleOCR 做真实识别。'}</div>
          </div>
          <div class="field"><label>发票代码</label><input name="invoice.invoiceCode" value="${escapeHtml(state.invoiceDraft.invoice.invoiceCode ?? '')}" /></div>
          <div class="field"><label>发票号码</label><input name="invoice.invoiceNumber" value="${escapeHtml(state.invoiceDraft.invoice.invoiceNumber ?? '')}" /></div>
          <div class="field"><label>发票类型</label><select name="invoice.invoiceType">${state.bootstrap.dictionaries.invoiceTypes
            .map((item) => `<option ${state.invoiceDraft.invoice.invoiceType === item ? 'selected' : ''}>${item}</option>`)
            .join('')}</select></div>
          <div class="field"><label>开票日期</label><input type="date" name="invoice.invoiceDate" value="${escapeHtml(state.invoiceDraft.invoice.invoiceDate ?? '')}" /></div>
          <div class="field"><label>价税合计</label><input type="number" step="0.01" name="invoice.totalAmount" value="${escapeHtml(state.invoiceDraft.invoice.totalAmount ?? 0)}" /></div>
          <div class="field"><label>税额</label><input type="number" step="0.01" name="invoice.taxAmount" value="${escapeHtml(state.invoiceDraft.invoice.taxAmount ?? 0)}" /></div>
          <div class="field"><label>销方名称</label><input name="invoice.sellerName" value="${escapeHtml(state.invoiceDraft.invoice.sellerName ?? '')}" /></div>
          <div class="field"><label>销方税号</label><input name="invoice.sellerTaxNo" value="${escapeHtml(state.invoiceDraft.invoice.sellerTaxNo ?? '')}" /></div>
          <div class="field"><label>购方名称</label><input name="invoice.purchaserName" value="${escapeHtml(state.invoiceDraft.invoice.purchaserName ?? '')}" /></div>
          <div class="field"><label>购方税号</label><input name="invoice.purchaserTaxNo" value="${escapeHtml(state.invoiceDraft.invoice.purchaserTaxNo ?? '')}" /></div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-header">
          <h3>发票池</h3>
          <button class="btn secondary small" data-action="refresh-invoices">刷新</button>
        </div>
        <div class="list-stack">
          ${
            state.invoices.length
              ? state.invoices
                  .map(
                    (invoice) => `
                      <div class="list-card">
                        <div class="headline">
                          <strong>${escapeHtml(invoice.invoiceNumber)}</strong>
                          ${riskBadge(invoice.verifyStatus === 2 ? 'LOW' : 'HIGH')}
                        </div>
                        <div>${escapeHtml(invoice.invoiceType)} · ${formatCurrency(invoice.totalAmount)}</div>
                        <div class="helper">${escapeHtml(invoice.sellerName)} · ${escapeHtml(invoice.invoiceDate)}</div>
                        <div class="actions-row" style="margin-top:10px;">
                          <button class="btn secondary small" data-action="verify-invoice" data-id="${invoice.id}">重新验真</button>
                        </div>
                      </div>
                    `
                  )
                  .join('')
              : '<div class="empty-state">尚无发票，请先上传。</div>'
          }
        </div>
      </section>
    </div>
  `;
}

function renderApprovals() {
  const selectedExpense = state.selectedApprovalExpense;
  const task = state.selectedApprovalTask;
  return `
    <div class="split">
      <section class="panel">
        <div class="panel-header">
          <h3>待审批列表</h3>
          <button class="btn secondary small" data-action="refresh-approvals">刷新</button>
        </div>
        <div class="list-stack">
          ${
            state.approvals.length
              ? state.approvals
                  .map(
                    (item) => `
                      <button class="list-card ${task?.id === item.id ? 'selected' : ''}" data-action="select-approval" data-id="${item.id}" style="text-align:left;">
                        <div class="headline">
                          <strong>${escapeHtml(item.expenseNo)}</strong>
                          ${riskBadge(item.aiRiskLevel)}
                        </div>
                        <div>${escapeHtml(item.nodeName)} · ${formatCurrency(item.totalAmount)}</div>
                        <div class="helper">${escapeHtml(item.projectName ?? '未关联项目')} · 申请人 ${escapeHtml(item.applicantName)}</div>
                      </button>
                    `
                  )
                  .join('')
              : '<div class="empty-state">当前没有待审批任务</div>'
          }
        </div>
      </section>
      <section class="panel">
        ${
          selectedExpense
            ? `
              <div class="panel-header">
                <h3>审批详情</h3>
                <div>${badge(selectedExpense.status)} ${riskBadge(selectedExpense.aiRiskLevel)}</div>
              </div>
              ${selectedExpense.aiReview ? renderAiReview(selectedExpense.aiReview) : ''}
              <table class="table">
                <tr><th>报销单号</th><td>${escapeHtml(selectedExpense.expenseNo)}</td></tr>
                <tr><th>申请人</th><td>${escapeHtml(selectedExpense.userName)}</td></tr>
                <tr><th>项目</th><td>${escapeHtml(selectedExpense.projectName ?? '未关联项目')}</td></tr>
                <tr><th>金额</th><td>${formatCurrency(selectedExpense.totalAmount)}</td></tr>
                <tr><th>备注</th><td>${escapeHtml(selectedExpense.remark ?? '')}</td></tr>
              </table>
              <div class="panel-header" style="margin-top:18px;">
                <h3>审批操作</h3>
              </div>
              <div class="form-grid">
                <div class="field-wide">
                  <label>审批意见</label>
                  <textarea name="approval.comment">${escapeHtml(state.approvalForm.comment)}</textarea>
                </div>
                <div class="field">
                  <label>转交审批人</label>
                  <select name="approval.targetUserId">
                    <option value="">请选择</option>
                    ${state.bootstrap.users
                      .map((user) => `<option value="${user.id}" ${String(state.approvalForm.targetUserId) === String(user.id) ? 'selected' : ''}>${escapeHtml(user.realName)} · ${escapeHtml(user.deptName ?? '')}</option>`)
                      .join('')}
                  </select>
                </div>
              </div>
              <div class="actions-row" style="margin-top:14px;">
                <button class="btn success" data-action="approve-task">通过</button>
                <button class="btn danger" data-action="reject-task">驳回</button>
                <button class="btn secondary" data-action="transfer-task">转交</button>
              </div>
              <div style="margin-top:18px;">${renderExpenseAudit(selectedExpense)}</div>
            `
            : '<div class="empty-state">请选择左侧任务查看审批详情</div>'
        }
      </section>
    </div>
  `;
}

function renderReports() {
  const data = state.reports;
  if (!data) {
    return '<div class="empty-state">报表加载中...</div>';
  }
  const categoryMax = Math.max(...data.categoryDistribution.map((item) => item.amount), 1);
  const trendMax = Math.max(...data.monthlyTrend.map((item) => item.amount), 1);
  return `
    <div class="grid-metrics">
      <div class="metric-card"><div class="label">报销总额</div><div class="value">${formatCurrency(data.kpis.totalAmount)}</div></div>
      <div class="metric-card"><div class="label">报销笔数</div><div class="value">${data.kpis.expenseCount}</div></div>
      <div class="metric-card"><div class="label">平均金额</div><div class="value">${formatCurrency(data.kpis.averageAmount)}</div></div>
      <div class="metric-card"><div class="label">审批时效</div><div class="value">${data.kpis.approvalLeadTimeDays}天</div></div>
    </div>
    <div class="layout-two">
      <section class="panel">
        <h3>费用类型分布</h3>
        <div class="bar-list">
          ${data.categoryDistribution
            .map(
              (item) => `
                <div class="bar-row">
                  <div class="meta"><span>${escapeHtml(item.category)}</span><span>${formatCurrency(item.amount)}</span></div>
                  <div class="bar-track"><div class="bar-fill" style="width:${(item.amount / categoryMax) * 100}%"></div></div>
                </div>
              `
            )
            .join('')}
        </div>
      </section>
      <section class="panel">
        <h3>月度趋势</h3>
        <div class="bar-list">
          ${data.monthlyTrend
            .map(
              (item) => `
                <div class="bar-row">
                  <div class="meta"><span>${escapeHtml(item.month)}</span><span>${formatCurrency(item.amount)}</span></div>
                  <div class="bar-track"><div class="bar-fill" style="width:${(item.amount / trendMax) * 100}%"></div></div>
                </div>
              `
            )
            .join('')}
        </div>
      </section>
    </div>
    <div class="layout-two">
      <section class="panel">
        <h3>部门费用排行</h3>
        <table class="table">
          <thead><tr><th>部门</th><th>金额</th><th>笔数</th><th>均额</th></tr></thead>
          <tbody>
            ${data.deptRanking
              .map(
                (item) => `
                  <tr>
                    <td>${escapeHtml(item.deptName)}</td>
                    <td>${formatCurrency(item.totalAmount)}</td>
                    <td>${item.count}</td>
                    <td>${formatCurrency(item.averageAmount)}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </section>
      <section class="panel">
        <h3>项目预算执行</h3>
        <div class="bar-list">
          ${data.projectBudgets
            .map(
              (project) => `
                <div class="bar-row">
                  <div class="meta"><span>${escapeHtml(project.name)}</span><span>${formatCurrency(project.usedBudget)} / ${formatCurrency(project.totalBudget)}</span></div>
                  <div class="bar-track"><div class="bar-fill" style="width:${Math.min(project.usageRatio * 100, 100)}%"></div></div>
                </div>
              `
            )
            .join('')}
        </div>
      </section>
    </div>
  `;
}

function renderAudit() {
  return `
    <div class="layout-two">
      <section class="panel">
        <h3>操作日志</h3>
        <table class="table">
          <thead><tr><th>时间</th><th>操作</th><th>用户</th><th>业务</th><th>结果</th></tr></thead>
          <tbody>
            ${state.auditLogs
              .map(
                (log) => `
                  <tr>
                    <td>${escapeHtml(log.operationTime)}</td>
                    <td>${escapeHtml(log.operationType)}</td>
                    <td>${escapeHtml(log.userName ?? '-')}</td>
                    <td>${escapeHtml(log.businessType ?? '-')} / ${escapeHtml(log.businessId ?? '-')}</td>
                    <td>${escapeHtml(log.result)}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </section>
      <section class="panel">
        <h3>数据变更历史</h3>
        <table class="table">
          <thead><tr><th>表</th><th>记录</th><th>动作</th><th>操作人</th><th>时间</th></tr></thead>
          <tbody>
            ${state.changes
              .map(
                (change) => `
                  <tr>
                    <td>${escapeHtml(change.tableName)}</td>
                    <td>${escapeHtml(change.recordId)}</td>
                    <td>${escapeHtml(change.changeType)}</td>
                    <td>${escapeHtml(change.changedByName ?? '-')}</td>
                    <td>${escapeHtml(change.changeTime)}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </section>
    </div>
  `;
}

function renderShell() {
  const user = state.bootstrap.currentUser;
  root.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <div class="brand">
          <small>Municipal Design Institute</small>
          <h1>AI 审核报销台</h1>
          <div class="muted">模块化单体架构，可继续拆为微服务。</div>
        </div>
        <nav class="nav">
          ${navItem('dashboard', '工作台', '▦')}
          ${navItem('expenses', '报销管理', '🧾')}
          ${navItem('invoices', '发票池', '▣')}
          ${navItem('approvals', '审批中心', '✓')}
          ${navItem('reports', '统计报表', '▤')}
          ${navItem('audit', '审计日志', '⌁')}
        </nav>
      </aside>
      <main class="main">
        <div class="topbar">
          <div class="page-title">
            <h2>${state.route === 'dashboard' ? '工作台' : state.route === 'expenses' ? '报销管理' : state.route === 'invoices' ? '发票池' : state.route === 'approvals' ? '审批中心' : state.route === 'reports' ? '统计报表' : '审计日志'}</h2>
            <p>当前登录用户：${escapeHtml(user.realName)} · ${escapeHtml(user.deptName ?? '')} · ${user.roles.join(' / ')}</p>
          </div>
          <div class="top-actions">
            <div class="user-chip">
              <span class="avatar">${escapeHtml(user.realName.slice(0, 1))}</span>
              <div>
                <div><strong>${escapeHtml(user.realName)}</strong></div>
                <div class="helper">${escapeHtml(user.position ?? '')}</div>
              </div>
            </div>
            <button class="btn secondary" data-action="logout">退出</button>
          </div>
        </div>
        ${renderFlash()}
        ${
          state.route === 'dashboard'
            ? renderDashboard()
            : state.route === 'expenses'
              ? renderExpenses()
              : state.route === 'invoices'
                ? renderInvoices()
                : state.route === 'approvals'
                  ? renderApprovals()
                  : state.route === 'reports'
                    ? renderReports()
                    : renderAudit()
        }
      </main>
    </div>
  `;
}

function render() {
  if (!state.token || !state.bootstrap) {
    renderLogin();
    return;
  }
  renderShell();
}

function setValueByPath(target, path, value) {
  let current = target;
  for (let i = 0; i < path.length - 1; i += 1) {
    const key = path[i];
    if (!(key in current)) {
      current[key] = {};
    }
    current = current[key];
  }
  current[path[path.length - 1]] = value;
}

function parseInputValue(target) {
  if (target.type === 'number') {
    return Number(target.value);
  }
  if (target.value === 'true') {
    return true;
  }
  if (target.value === 'false') {
    return false;
  }
  return target.value;
}

root.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !('name' in target) || !target.name) {
    return;
  }
  if (target.name.startsWith('expense.')) {
    const key = target.name.replace('expense.', '');
    state.expenseDraft[key] = parseInputValue(target);
    return;
  }
  if (target.name.startsWith('item.')) {
    const [, index, ...rest] = target.name.split('.');
    setValueByPath(state.expenseDraft.items[Number(index)], rest, parseInputValue(target));
    return;
  }
  if (target.name.startsWith('invoice.')) {
    const key = target.name.replace('invoice.', '');
    if (key === 'rawText') {
      state.invoiceDraft.rawText = target.value;
    } else {
      state.invoiceDraft.invoice[key] = parseInputValue(target);
    }
    return;
  }
  if (target.name.startsWith('approval.')) {
    const key = target.name.replace('approval.', '');
    state.approvalForm[key] = parseInputValue(target);
  }
});

root.addEventListener('change', async (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.dataset.file === 'invoice' && target.files?.length) {
    const file = target.files[0];
    state.invoiceDraft.originalName = file.name;
    state.invoiceDraft.mimeType = file.type;
    state.invoiceDraft.contentBase64 = await fileToBase64(file);
    render();
    return;
  }
  if (target instanceof HTMLSelectElement && target.name.startsWith('item.')) {
    render();
  }
});

root.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) {
    return;
  }
  if (form.id !== 'login-form') {
    return;
  }
  event.preventDefault();
  clearFlash();
  const body = {
    username: form.username.value,
    password: form.password.value
  };
  try {
    const result = await api('/api/v1/auth/login', { method: 'POST', body });
    state.token = result.token;
    localStorage.setItem('token', result.token);
    await loadBootstrap();
    await ensureRouteData();
    setFlash('success', '登录成功');
  } catch (error) {
    setFlash('error', error.message);
  }
});

root.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action], [data-nav], [data-fill-login]');
  if (!target) {
    return;
  }

  const nav = target.dataset.nav;
  if (nav) {
    location.hash = nav;
    return;
  }

  const fill = target.dataset.fillLogin;
  if (fill) {
    const [username, password] = fill.split('|');
    const form = root.querySelector('#login-form');
    form.username.value = username;
    form.password.value = password;
    return;
  }

  clearFlash();
  try {
    switch (target.dataset.action) {
      case 'logout':
        localStorage.removeItem('token');
        state.token = null;
        state.bootstrap = null;
        state.route = 'dashboard';
        render();
        return;
      case 'refresh-expenses':
        await Promise.all([loadInvoices(), loadExpenses(state.selectedExpense?.id)]);
        break;
      case 'new-expense':
        state.selectedExpense = null;
        state.expenseDraft = buildEmptyExpense();
        break;
      case 'select-expense':
        await selectExpense(Number(target.dataset.id));
        break;
      case 'add-item':
        state.expenseDraft.items.push({
          category: '交通费',
          subCategory: '',
          amount: 0,
          invoiceId: '',
          expenseDate: state.expenseDraft.expenseDate,
          description: '',
          startPlace: '',
          endPlace: '',
          metadata: {}
        });
        break;
      case 'remove-item':
        state.expenseDraft.items.splice(Number(target.dataset.index), 1);
        if (!state.expenseDraft.items.length) {
          state.expenseDraft.items.push(buildEmptyExpense().items[0]);
        }
        break;
      case 'save-expense':
        await saveExpense(false);
        break;
      case 'run-ai-review':
        if (state.selectedExpense?.id) {
          const reviewed = await api(`/api/v1/expenses/${state.selectedExpense.id}/ai-review`, { method: 'POST', body: {} });
          state.selectedExpense = reviewed;
          state.expenseDraft = mapExpenseToDraft(reviewed);
          await Promise.all([loadExpenses(reviewed.id), loadDashboard()]);
          const llmStatus = reviewed.aiReview?.llmAnalysis?.status;
          setFlash('success', llmStatus === 'success' ? 'Kimi AI 预审完成' : 'AI 预审已完成，当前为规则审核或回退结果');
        }
        break;
      case 'submit-expense':
        await saveExpense(true);
        break;
      case 'delete-expense':
        if (state.selectedExpense?.id && confirm('确认删除当前报销单？')) {
          await api(`/api/v1/expenses/${state.selectedExpense.id}`, { method: 'DELETE' });
          await loadExpenses();
          setFlash('success', '报销单已删除');
        }
        break;
      case 'withdraw-expense':
        if (state.selectedExpense?.id) {
          await api(`/api/v1/expenses/${state.selectedExpense.id}/withdraw`, { method: 'POST', body: {} });
          await loadExpenses(state.selectedExpense.id);
          setFlash('success', '报销单已撤回至草稿');
        }
        break;
      case 'parse-ocr':
        {
          const result = await api('/api/v1/invoices/ocr', {
            method: 'POST',
            body: state.invoiceDraft
          });
          state.invoiceDraft.invoice = { ...state.invoiceDraft.invoice, ...result.parsed };
          setFlash(
            'success',
            result.provider === 'paddleocr'
              ? `PaddleOCR 识别完成，平均置信度 ${(Number(result.confidence || 0) * 100).toFixed(1)}%`
              : 'OCR 文本解析完成'
          );
        }
        break;
      case 'save-invoice':
        await api('/api/v1/invoices/upload', {
          method: 'POST',
          body: state.invoiceDraft
        });
        state.invoiceDraft = {
          rawText: '',
          originalName: '',
          mimeType: '',
          contentBase64: '',
          invoice: {
            invoiceType: '增值税普通发票',
            invoiceDate: new Date().toISOString().slice(0, 10),
            totalAmount: 0,
            purchaserName: '市政设计院',
            purchaserTaxNo: '91310101MA1FAKE998'
          }
        };
        await loadInvoices();
        setFlash('success', '发票已进入发票池');
        break;
      case 'refresh-invoices':
        await loadInvoices();
        break;
      case 'verify-invoice':
        await api('/api/v1/invoices/verify', {
          method: 'POST',
          body: { invoiceId: Number(target.dataset.id) }
        });
        await loadInvoices();
        setFlash('success', '发票已重新验真');
        break;
      case 'refresh-approvals':
        await loadApprovals();
        break;
      case 'select-approval':
        await selectApprovalTask(Number(target.dataset.id));
        break;
      case 'approve-task':
        await handleApprovalAction('approve');
        break;
      case 'reject-task':
        await handleApprovalAction('reject');
        break;
      case 'transfer-task':
        await handleApprovalAction('transfer');
        break;
      default:
        break;
    }
    render();
  } catch (error) {
    if (error.details?.issues?.length) {
      setFlash('error', `${error.message}：${error.details.issues[0].message}`);
    } else {
      setFlash('error', error.message);
    }
  }
});

async function handleApprovalAction(action) {
  if (!state.selectedApprovalTask) {
    return;
  }
  if (action === 'transfer' && !state.approvalForm.targetUserId) {
    setFlash('error', '请先选择转交审批人');
    return;
  }
  await api(`/api/v1/approvals/${state.selectedApprovalTask.id}/${action}`, {
    method: 'POST',
    body:
      action === 'transfer'
        ? { comment: state.approvalForm.comment, targetUserId: state.approvalForm.targetUserId }
        : { comment: state.approvalForm.comment }
  });
  await Promise.all([loadApprovals(), loadDashboard()]);
  setFlash('success', action === 'approve' ? '审批通过' : action === 'reject' ? '审批已驳回' : '任务已转交');
}

async function saveExpense(submitAfterSave) {
  const payload = {
    projectId: state.expenseDraft.projectId || null,
    expenseDate: state.expenseDraft.expenseDate,
    expenseType: state.expenseDraft.expenseType,
    remark: state.expenseDraft.remark,
    items: state.expenseDraft.items.map((item) => ({
      category: item.category,
      subCategory: item.subCategory,
      amount: Number(item.amount),
      invoiceId: item.invoiceId || null,
      expenseDate: item.expenseDate,
      description: item.description,
      startPlace: item.startPlace,
      endPlace: item.endPlace,
      metadata: item.metadata
    }))
  };

  const saved = state.selectedExpense?.id
    ? await api(`/api/v1/expenses/${state.selectedExpense.id}`, { method: 'PUT', body: payload })
    : await api('/api/v1/expenses', { method: 'POST', body: payload });

  state.selectedExpense = saved;
  state.expenseDraft = mapExpenseToDraft(saved);
  await loadExpenses(saved.id);

  if (submitAfterSave) {
    const submitted = await api(`/api/v1/expenses/${saved.id}/submit`, { method: 'POST', body: {} });
    state.selectedExpense = submitted;
    state.expenseDraft = mapExpenseToDraft(submitted);
    await Promise.all([loadExpenses(submitted.id), loadDashboard()]);
    setFlash('success', submitted.aiReview?.llmAnalysis?.status === 'success' ? 'Kimi AI 审核完成，报销单已提交审批' : '报销单已提交审批');
  } else {
    setFlash('success', '草稿已保存');
  }
}

async function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result);
      resolve(value.includes(',') ? value.split(',')[1] : value);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

window.addEventListener('hashchange', async () => {
  state.route = location.hash.replace('#', '') || 'dashboard';
  if (state.token) {
    await ensureRouteData();
  }
  render();
});

initialize();
