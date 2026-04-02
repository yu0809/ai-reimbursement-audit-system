# 市政设计院 AI 审核报销单系统

基于当前目录中的设计文档落地的可运行版本，覆盖以下核心能力：

- 报销单草稿、编辑、删除、提交、撤回
- 发票池管理、真实 PaddleOCR 解析、验真结果存档
- AI 混合审核：规则引擎 + Kimi 语义分析，支持发票重复、验真失败、抬头/税号不符、住宿超标、交通舱位超标、业务招待费超标、专家费超标、预算预警
- 审批流自动编排：项目负责人、部门负责人、财务、分管领导、院领导
- 审批动作：通过、驳回、转交
- 审计日志、数据变更历史、通知、统计报表

## 技术实现

考虑到本机没有 Java/Maven，当前版本采用：

- 后端：原生 Node.js ESM + `node:http` + `node:sqlite`
- OCR：Python 3.12 + PaddleOCR + PaddlePaddle
- LLM：Kimi Chat Completions API（OpenAI 兼容接口）
- 前端：零依赖单页应用，静态资源由后端直接托管
- 数据存储：SQLite 单文件数据库，首次启动自动建库和灌入种子数据

实现方式是“模块化单体”，服务边界按设计文档拆分为：

- `auth`
- `expense`
- `invoice`
- `review`
- `workflow`
- `dashboard`
- `report`
- `audit`

后续可继续按文档拆为独立微服务。

## 文档映射

当前实现主要对齐以下设计文档：

- [市政设计院AI审核报销单系统_完整软件设计.md](/Users/jaysonyu/Desktop/报销单自动化审核程序/市政设计院AI审核报销单系统_完整软件设计.md)
- [AI_Reimbursement_System_Architecture.md](/Users/jaysonyu/Desktop/报销单自动化审核程序/AI_Reimbursement_System_Architecture.md)
- [AI_Reimbursement_System_DB_Schema.md](/Users/jaysonyu/Desktop/报销单自动化审核程序/AI_Reimbursement_System_DB_Schema.md)
- [AI审核报销单功能设计.md](/Users/jaysonyu/Desktop/报销单自动化审核程序/AI审核报销单功能设计.md)
- [AI审核报销单系统_UI设计文档.md](/Users/jaysonyu/Desktop/报销单自动化审核程序/AI审核报销单系统_UI设计文档.md)
- [AI审核报销单系统_合规与审计设计方案.md](/Users/jaysonyu/Desktop/报销单自动化审核程序/AI审核报销单系统_合规与审计设计方案.md)

## 目录结构

```text
public/                 前端静态页面
src/
  db/                   SQLite schema 与种子数据
  lib/                  HTTP、安全、通用工具
  rules/                审核标准与审批路由规则
  services/             各业务域服务
  scripts/reset.js      重置数据库脚本
  app.js                HTTP 请求处理
  server.js             启动入口
tests/                  集成测试
```

## 默认账号

密码统一为 `Admin@123`

- `admin`：系统管理员
- `zhangsan`：普通员工
- `wangpm`：项目负责人
- `lidept`：部门负责人
- `chenfinance`：财务审核
- `sunleader`：分管领导
- `zhoupresident`：院领导

## 启动方式

Node 侧仍然不需要 `npm install`。如果要启用真实 OCR，需要先准备 Python 环境：

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install --trusted-host pypi.org --trusted-host files.pythonhosted.org -r ocr/requirements.txt
```

首次执行真实 OCR 时，PaddleOCR 会自动把官方模型下载到项目内 `.cache/paddlex/`。建议部署阶段先预热一次，后续即可离线复用本地模型缓存。

服务启动：

```bash
export KIMI_API_KEY=你的_kimi_key
npm start
```

可选 AI 配置：

```bash
export KIMI_MODEL=kimi-k2.5
export KIMI_TIMEOUT_MS=30000
export LLM_ENABLED=true
```

说明：

- 税局验真仍保持本地 mock，不会调用外部税务接口
- Kimi 只参与语义补充分析和风险建议，规则引擎仍保留刚性校验
- Kimi API Key 不应写入仓库，建议通过环境变量注入

开发模式：

```bash
npm run dev
```

重置数据库：

```bash
npm run reset
```

运行测试：

```bash
npm test
```

## 核心 API

- `POST /api/v1/auth/login`
- `GET /api/v1/meta/bootstrap`
- `GET /api/v1/dashboard/summary`
- `GET|POST /api/v1/expenses`
- `GET|PUT|DELETE /api/v1/expenses/:id`
- `POST /api/v1/expenses/:id/ai-review`
- `POST /api/v1/expenses/:id/submit`
- `POST /api/v1/expenses/:id/withdraw`
- `GET /api/v1/invoices`
- `POST /api/v1/invoices/upload`
- `POST /api/v1/invoices/ocr`
- `POST /api/v1/invoices/verify`
- `GET /api/v1/approvals/todo`
- `POST /api/v1/approvals/:taskId/approve`
- `POST /api/v1/approvals/:taskId/reject`
- `POST /api/v1/approvals/:taskId/transfer`
- `GET /api/v1/reports/overview`
- `GET /api/v1/audit/logs`
- `GET /api/v1/audit/changes`

## 当前限制

当前版本已经可直接运行和演示完整流程，但仍有两类能力保留为适配点：

- 税局验真接口目前仍使用本地 mock 适配器
- 数据库暂用 SQLite，本地验证方便；生产可迁移至 MySQL 并保留现有服务边界

如果要继续向“正式生产版”推进，下一步建议优先做：

1. 接入真实税局发票查验服务
2. 将 SQLite 迁移为 MySQL，并补事务与索引
3. 增加组织、权限、流程配置后台
4. 将 Kimi 审核改造成异步任务队列与结果缓存
5. 接入对象存储、消息通知和外部财务/OA 系统
