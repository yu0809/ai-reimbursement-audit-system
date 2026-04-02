# AI审核报销单系统 - 数据库设计文档

## 1. 数据库概览

### 1.1 数据库列表

| 数据库名称 | 类型 | 用途 |
|-----------|------|------|
| `reimbursement_db` | MySQL | 核心业务数据 |
| `reimbursement_log` | MongoDB | 审计日志、OCR结果 |
| `reimbursement_cache` | Redis | 缓存数据 |
| `reimbursement_search` | Elasticsearch | 全文搜索 |

### 1.2 数据表清单

| 表名 | 说明 | 预估数据量 |
|------|------|-----------|
| `sys_user` | 用户表 | 5,000 |
| `sys_dept` | 部门表 | 200 |
| `sys_role` | 角色表 | 50 |
| `sys_user_role` | 用户角色关联表 | 10,000 |
| `sys_dict` | 字典表 | 500 |
| `sys_config` | 系统配置表 | 100 |
| `sys_login_log` | 登录日志表 | 1,000,000/年 |
| `sys_operation_log` | 操作日志表 | 5,000,000/年 |
| `project_info` | 项目信息表 | 5,000 |
| `project_budget` | 项目预算表 | 10,000 |
| `expense` | 报销单主表 | 100,000/年 |
| `expense_item` | 报销明细表 | 500,000/年 |
| `expense_attachment` | 报销单附件表 | 200,000/年 |
| `invoice` | 发票表 | 300,000/年 |
| `invoice_item` | 发票明细表 | 1,000,000/年 |
| `ai_review_result` | AI审核结果表 | 300,000/年 |
| `workflow_definition` | 流程定义表 | 20 |
| `workflow_node` | 流程节点表 | 200 |
| `workflow_instance` | 流程实例表 | 100,000/年 |
| `workflow_task` | 审批任务表 | 300,000/年 |
| `workflow_history` | 审批历史表 | 500,000/年 |
| `notification` | 通知消息表 | 1,000,000/年 |
| `file_record` | 文件记录表 | 500,000/年 |

---

## 2. 核心表结构设计

### 2.1 用户权限模块

```sql
-- ==================== 用户表 ====================
CREATE TABLE `sys_user` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '用户ID',
    `username` VARCHAR(50) NOT NULL COMMENT '用户名',
    `password` VARCHAR(100) NOT NULL COMMENT '密码(BCrypt加密)',
    `real_name` VARCHAR(50) NOT NULL COMMENT '真实姓名',
    `avatar` VARCHAR(255) DEFAULT NULL COMMENT '头像URL',
    `email` VARCHAR(100) DEFAULT NULL COMMENT '邮箱',
    `phone` VARCHAR(20) DEFAULT NULL COMMENT '手机号',
    `dept_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '部门ID',
    `position` VARCHAR(50) DEFAULT NULL COMMENT '职位',
    `employee_no` VARCHAR(50) DEFAULT NULL COMMENT '工号',
    `status` TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 0-禁用, 1-启用',
    `last_login_time` DATETIME DEFAULT NULL COMMENT '最后登录时间',
    `last_login_ip` VARCHAR(50) DEFAULT NULL COMMENT '最后登录IP',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `create_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '创建人ID',
    `update_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '更新人ID',
    `deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '删除标记: 0-未删除, 1-已删除',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_username` (`username`),
    UNIQUE KEY `uk_employee_no` (`employee_no`),
    KEY `idx_dept_id` (`dept_id`),
    KEY `idx_status` (`status`),
    KEY `idx_deleted` (`deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户表';

-- ==================== 部门表 ====================
CREATE TABLE `sys_dept` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '部门ID',
    `parent_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '父部门ID, 0为顶级',
    `name` VARCHAR(100) NOT NULL COMMENT '部门名称',
    `code` VARCHAR(50) NOT NULL COMMENT '部门编码',
    `sort_order` INT NOT NULL DEFAULT 0 COMMENT '排序',
    `leader_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '负责人ID',
    `phone` VARCHAR(20) DEFAULT NULL COMMENT '联系电话',
    `email` VARCHAR(100) DEFAULT NULL COMMENT '邮箱',
    `status` TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 0-禁用, 1-启用',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_code` (`code`),
    KEY `idx_parent_id` (`parent_id`),
    KEY `idx_status` (`status`),
    KEY `idx_deleted` (`deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='部门表';

-- ==================== 角色表 ====================
CREATE TABLE `sys_role` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '角色ID',
    `name` VARCHAR(50) NOT NULL COMMENT '角色名称',
    `code` VARCHAR(50) NOT NULL COMMENT '角色编码',
    `description` VARCHAR(255) DEFAULT NULL COMMENT '角色描述',
    `data_scope` TINYINT NOT NULL DEFAULT 1 COMMENT '数据范围: 1-全部, 2-本部门, 3-本部门及下级, 4-仅本人',
    `status` TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 0-禁用, 1-启用',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_code` (`code`),
    KEY `idx_status` (`status`),
    KEY `idx_deleted` (`deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色表';

-- ==================== 用户角色关联表 ====================
CREATE TABLE `sys_user_role` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'ID',
    `user_id` BIGINT UNSIGNED NOT NULL COMMENT '用户ID',
    `role_id` BIGINT UNSIGNED NOT NULL COMMENT '角色ID',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_user_role` (`user_id`, `role_id`),
    KEY `idx_user_id` (`user_id`),
    KEY `idx_role_id` (`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户角色关联表';

-- ==================== 权限表 ====================
CREATE TABLE `sys_permission` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '权限ID',
    `parent_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '父权限ID',
    `name` VARCHAR(50) NOT NULL COMMENT '权限名称',
    `code` VARCHAR(100) NOT NULL COMMENT '权限编码',
    `type` TINYINT NOT NULL COMMENT '类型: 1-菜单, 2-按钮, 3-接口',
    `path` VARCHAR(255) DEFAULT NULL COMMENT '路由路径',
    `component` VARCHAR(255) DEFAULT NULL COMMENT '组件路径',
    `icon` VARCHAR(50) DEFAULT NULL COMMENT '图标',
    `sort_order` INT NOT NULL DEFAULT 0 COMMENT '排序',
    `status` TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 0-禁用, 1-启用',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_code` (`code`),
    KEY `idx_parent_id` (`parent_id`),
    KEY `idx_type` (`type`),
    KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='权限表';

-- ==================== 角色权限关联表 ====================
CREATE TABLE `sys_role_permission` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'ID',
    `role_id` BIGINT UNSIGNED NOT NULL COMMENT '角色ID',
    `permission_id` BIGINT UNSIGNED NOT NULL COMMENT '权限ID',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_role_permission` (`role_id`, `permission_id`),
    KEY `idx_role_id` (`role_id`),
    KEY `idx_permission_id` (`permission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色权限关联表';
```

### 2.2 项目管理模块

```sql
-- ==================== 项目信息表 ====================
CREATE TABLE `project_info` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '项目ID',
    `project_no` VARCHAR(50) NOT NULL COMMENT '项目编号',
    `name` VARCHAR(200) NOT NULL COMMENT '项目名称',
    `type` VARCHAR(50) NOT NULL COMMENT '项目类型',
    `status` TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 0-结束, 1-进行中, 2-暂停',
    `manager_id` BIGINT UNSIGNED NOT NULL COMMENT '项目经理ID',
    `dept_id` BIGINT UNSIGNED NOT NULL COMMENT '所属部门ID',
    `start_date` DATE DEFAULT NULL COMMENT '开始日期',
    `end_date` DATE DEFAULT NULL COMMENT '结束日期',
    `total_budget` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '总预算',
    `used_budget` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '已使用预算',
    `description` TEXT DEFAULT NULL COMMENT '项目描述',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `create_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '创建人ID',
    `deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_project_no` (`project_no`),
    KEY `idx_manager_id` (`manager_id`),
    KEY `idx_dept_id` (`dept_id`),
    KEY `idx_status` (`status`),
    KEY `idx_deleted` (`deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目信息表';

-- ==================== 项目成员表 ====================
CREATE TABLE `project_member` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'ID',
    `project_id` BIGINT UNSIGNED NOT NULL COMMENT '项目ID',
    `user_id` BIGINT UNSIGNED NOT NULL COMMENT '用户ID',
    `role` VARCHAR(50) DEFAULT NULL COMMENT '成员角色',
    `join_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '加入时间',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_project_user` (`project_id`, `user_id`),
    KEY `idx_project_id` (`project_id`),
    KEY `idx_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目成员表';

-- ==================== 项目预算表 ====================
CREATE TABLE `project_budget` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT 'ID',
    `project_id` BIGINT UNSIGNED NOT NULL COMMENT '项目ID',
    `year` INT NOT NULL COMMENT '年度',
    `category` VARCHAR(50) NOT NULL COMMENT '费用类别',
    `budget_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '预算金额',
    `used_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '已使用金额',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_project_year_category` (`project_id`, `year`, `category`),
    KEY `idx_project_id` (`project_id`),
    KEY `idx_year` (`year`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='项目预算表';
```

### 2.3 报销单模块

```sql
-- ==================== 报销单主表 ====================
CREATE TABLE `expense` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '报销单ID',
    `expense_no` VARCHAR(50) NOT NULL COMMENT '报销单号',
    `user_id` BIGINT UNSIGNED NOT NULL COMMENT '报销人ID',
    `dept_id` BIGINT UNSIGNED NOT NULL COMMENT '部门ID',
    `project_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '项目ID',
    `expense_date` DATE NOT NULL COMMENT '报销日期',
    `total_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '报销总金额',
    `invoice_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '发票总金额',
    `currency` VARCHAR(10) NOT NULL DEFAULT 'CNY' COMMENT '币种',
    `status` VARCHAR(20) NOT NULL DEFAULT 'DRAFT' COMMENT '状态: DRAFT-草稿, PENDING_APPROVAL-待审批, APPROVING-审批中, APPROVED-已通过, REJECTED-已驳回, COMPLETED-已完成',
    `expense_type` VARCHAR(50) DEFAULT NULL COMMENT '报销类型',
    `remark` TEXT DEFAULT NULL COMMENT '备注',
    `submit_time` DATETIME DEFAULT NULL COMMENT '提交时间',
    `complete_time` DATETIME DEFAULT NULL COMMENT '完成时间',
    `workflow_instance_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '流程实例ID',
    `ai_review_status` TINYINT DEFAULT 0 COMMENT 'AI审核状态: 0-未审核, 1-审核中, 2-通过, 3-不通过',
    `ai_review_score` INT DEFAULT NULL COMMENT 'AI审核评分',
    `ai_risk_level` VARCHAR(20) DEFAULT NULL COMMENT 'AI风险等级: LOW/MEDIUM/HIGH',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    `create_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '创建人ID',
    `update_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '更新人ID',
    `deleted` TINYINT NOT NULL DEFAULT 0 COMMENT '删除标记',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_expense_no` (`expense_no`),
    KEY `idx_user_id` (`user_id`),
    KEY `idx_dept_id` (`dept_id`),
    KEY `idx_project_id` (`project_id`),
    KEY `idx_status` (`status`),
    KEY `idx_expense_date` (`expense_date`),
    KEY `idx_submit_time` (`submit_time`),
    KEY `idx_status_submit_time` (`status`, `submit_time`),
    KEY `idx_deleted` (`deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='报销单主表';

-- ==================== 报销明细表 ====================
CREATE TABLE `expense_item` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '明细ID',
    `expense_id` BIGINT UNSIGNED NOT NULL COMMENT '报销单ID',
    `seq_no` INT NOT NULL COMMENT '序号',
    `category` VARCHAR(50) NOT NULL COMMENT '费用类别',
    `sub_category` VARCHAR(50) DEFAULT NULL COMMENT '费用子类',
    `amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '金额',
    `invoice_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '关联发票ID',
    `expense_date` DATE DEFAULT NULL COMMENT '费用发生日期',
    `description` VARCHAR(500) DEFAULT NULL COMMENT '费用说明',
    `start_place` VARCHAR(100) DEFAULT NULL COMMENT '出发地(交通费)',
    `end_place` VARCHAR(100) DEFAULT NULL COMMENT '目的地(交通费)',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `idx_expense_id` (`expense_id`),
    KEY `idx_category` (`category`),
    KEY `idx_invoice_id` (`invoice_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='报销明细表';

-- ==================== 报销单附件表 ====================
CREATE TABLE `expense_attachment` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '附件ID',
    `expense_id` BIGINT UNSIGNED NOT NULL COMMENT '报销单ID',
    `file_name` VARCHAR(255) NOT NULL COMMENT '文件名',
    `file_type` VARCHAR(50) NOT NULL COMMENT '文件类型',
    `file_size` BIGINT NOT NULL COMMENT '文件大小(字节)',
    `file_url` VARCHAR(500) NOT NULL COMMENT '文件URL',
    `attachment_type` VARCHAR(50) DEFAULT NULL COMMENT '附件类型',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    KEY `idx_expense_id` (`expense_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='报销单附件表';
```

### 2.4 发票模块

```sql
-- ==================== 发票表 ====================
CREATE TABLE `invoice` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '发票ID',
    `invoice_code` VARCHAR(20) DEFAULT NULL COMMENT '发票代码',
    `invoice_number` VARCHAR(20) NOT NULL COMMENT '发票号码',
    `invoice_type` VARCHAR(50) NOT NULL COMMENT '发票类型',
    `invoice_date` DATE NOT NULL COMMENT '开票日期',
    `total_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '价税合计金额',
    `amount_without_tax` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '不含税金额',
    `tax_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '税额',
    `check_code` VARCHAR(20) DEFAULT NULL COMMENT '校验码(后6位)',
    `purchaser_name` VARCHAR(200) DEFAULT NULL COMMENT '购方名称',
    `purchaser_tax_no` VARCHAR(50) DEFAULT NULL COMMENT '购方税号',
    `purchaser_address` VARCHAR(500) DEFAULT NULL COMMENT '购方地址电话',
    `purchaser_bank` VARCHAR(500) DEFAULT NULL COMMENT '购方开户行及账号',
    `seller_name` VARCHAR(200) DEFAULT NULL COMMENT '销方名称',
    `seller_tax_no` VARCHAR(50) DEFAULT NULL COMMENT '销方税号',
    `seller_address` VARCHAR(500) DEFAULT NULL COMMENT '销方地址电话',
    `seller_bank` VARCHAR(500) DEFAULT NULL COMMENT '销方开户行及账号',
    `image_url` VARCHAR(500) DEFAULT NULL COMMENT '发票图片URL',
    `ocr_result` JSON DEFAULT NULL COMMENT 'OCR识别结果JSON',
    `verify_status` TINYINT NOT NULL DEFAULT 0 COMMENT '验真状态: 0-未验真, 1-验真中, 2-真票, 3-假票, 4-验真失败',
    `verify_time` DATETIME DEFAULT NULL COMMENT '验真时间',
    `verify_result` JSON DEFAULT NULL COMMENT '验真结果JSON',
    `duplicate_check_status` TINYINT DEFAULT 0 COMMENT '重复检测状态: 0-未检测, 1-正常, 2-重复',
    `duplicate_expense_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '重复报销单ID',
    `upload_user_id` BIGINT UNSIGNED NOT NULL COMMENT '上传用户ID',
    `upload_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '上传时间',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_invoice_code_number` (`invoice_code`, `invoice_number`),
    KEY `idx_invoice_number` (`invoice_number`),
    KEY `idx_invoice_type` (`invoice_type`),
    KEY `idx_invoice_date` (`invoice_date`),
    KEY `idx_verify_status` (`verify_status`),
    KEY `idx_upload_user_id` (`upload_user_id`),
    KEY `idx_upload_time` (`upload_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发票表';

-- ==================== 发票明细表 ====================
CREATE TABLE `invoice_item` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '明细ID',
    `invoice_id` BIGINT UNSIGNED NOT NULL COMMENT '发票ID',
    `seq_no` INT NOT NULL COMMENT '序号',
    `goods_name` VARCHAR(500) NOT NULL COMMENT '货物或应税劳务名称',
    `specification` VARCHAR(200) DEFAULT NULL COMMENT '规格型号',
    `unit` VARCHAR(50) DEFAULT NULL COMMENT '单位',
    `quantity` DECIMAL(18, 4) DEFAULT NULL COMMENT '数量',
    `unit_price` DECIMAL(18, 4) DEFAULT NULL COMMENT '单价',
    `amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '金额',
    `tax_rate` DECIMAL(5, 2) DEFAULT NULL COMMENT '税率',
    `tax_amount` DECIMAL(18, 2) NOT NULL DEFAULT 0 COMMENT '税额',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    KEY `idx_invoice_id` (`invoice_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发票明细表';
```

### 2.5 AI审核模块

```sql
-- ==================== AI审核结果表 ====================
CREATE TABLE `ai_review_result` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '审核结果ID',
    `expense_id` BIGINT UNSIGNED NOT NULL COMMENT '报销单ID',
    `invoice_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '发票ID(单张发票审核)',
    `review_type` VARCHAR(50) NOT NULL COMMENT '审核类型: OCR/RULE/ML',
    `status` TINYINT NOT NULL DEFAULT 0 COMMENT '状态: 0-处理中, 1-完成, 2-失败',
    `overall_score` INT DEFAULT NULL COMMENT '综合评分(0-100)',
    `risk_level` VARCHAR(20) DEFAULT NULL COMMENT '风险等级: LOW/MEDIUM/HIGH/CRITICAL',
    `ocr_text` TEXT DEFAULT NULL COMMENT 'OCR识别文本',
    `ocr_confidence` DECIMAL(5, 2) DEFAULT NULL COMMENT 'OCR置信度',
    `rule_check_result` JSON DEFAULT NULL COMMENT '规则校验结果JSON',
    `ml_prediction` JSON DEFAULT NULL COMMENT '机器学习预测结果JSON',
    `issues` JSON DEFAULT NULL COMMENT '发现的问题列表JSON',
    `suggestions` JSON DEFAULT NULL COMMENT '改进建议JSON',
    `processing_time_ms` INT DEFAULT NULL COMMENT '处理耗时(毫秒)',
    `model_version` VARCHAR(50) DEFAULT NULL COMMENT '模型版本',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `idx_expense_id` (`expense_id`),
    KEY `idx_invoice_id` (`invoice_id`),
    KEY `idx_status` (`status`),
    KEY `idx_risk_level` (`risk_level`),
    KEY `idx_create_time` (`create_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='AI审核结果表';

-- ==================== 审核规则表 ====================
CREATE TABLE `ai_review_rule` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '规则ID',
    `rule_code` VARCHAR(50) NOT NULL COMMENT '规则编码',
    `rule_name` VARCHAR(100) NOT NULL COMMENT '规则名称',
    `rule_type` VARCHAR(50) NOT NULL COMMENT '规则类型: AMOUNT/DATE/INVOICE/PROJECT',
    `description` VARCHAR(500) DEFAULT NULL COMMENT '规则描述',
    `rule_expression` TEXT NOT NULL COMMENT '规则表达式(Drools语法)',
    `risk_level` VARCHAR(20) NOT NULL COMMENT '风险等级: LOW/MEDIUM/HIGH/CRITICAL',
    `score` INT NOT NULL DEFAULT 0 COMMENT '扣分分值',
    `enabled` TINYINT NOT NULL DEFAULT 1 COMMENT '是否启用: 0-禁用, 1-启用',
    `priority` INT NOT NULL DEFAULT 0 COMMENT '优先级',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_rule_code` (`rule_code`),
    KEY `idx_rule_type` (`rule_type`),
    KEY `idx_enabled` (`enabled`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='审核规则表';
```

### 2.6 审批流模块

```sql
-- ==================== 流程定义表 ====================
CREATE TABLE `workflow_definition` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '流程定义ID',
    `key` VARCHAR(50) NOT NULL COMMENT '流程标识',
    `name` VARCHAR(100) NOT NULL COMMENT '流程名称',
    `version` INT NOT NULL DEFAULT 1 COMMENT '版本号',
    `description` VARCHAR(500) DEFAULT NULL COMMENT '流程描述',
    `category` VARCHAR(50) DEFAULT NULL COMMENT '流程分类',
    `form_schema` JSON DEFAULT NULL COMMENT '表单Schema',
    `bpmn_xml` TEXT DEFAULT NULL COMMENT 'BPMN XML定义',
    `status` TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 0-禁用, 1-启用',
    `is_default` TINYINT NOT NULL DEFAULT 0 COMMENT '是否默认: 0-否, 1-是',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_key_version` (`key`, `version`),
    KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='流程定义表';

-- ==================== 流程节点表 ====================
CREATE TABLE `workflow_node` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '节点ID',
    `workflow_id` BIGINT UNSIGNED NOT NULL COMMENT '流程定义ID',
    `node_id` VARCHAR(50) NOT NULL COMMENT '节点标识',
    `node_name` VARCHAR(100) NOT NULL COMMENT '节点名称',
    `node_type` VARCHAR(50) NOT NULL COMMENT '节点类型: START/END/TASK/GATEWAY',
    `approver_type` VARCHAR(50) DEFAULT NULL COMMENT '审批人类型: USER/ROLE/DEPT_MANAGER/PROJECT_MANAGER/SELF',
    `approver_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '审批人ID(具体用户)',
    `approver_role_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '审批角色ID',
    `condition_expression` VARCHAR(500) DEFAULT NULL COMMENT '条件表达式',
    `sort_order` INT NOT NULL DEFAULT 0 COMMENT '排序',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    KEY `idx_workflow_id` (`workflow_id`),
    KEY `idx_node_id` (`node_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='流程节点表';

-- ==================== 流程实例表 ====================
CREATE TABLE `workflow_instance` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '实例ID',
    `workflow_id` BIGINT UNSIGNED NOT NULL COMMENT '流程定义ID',
    `business_key` VARCHAR(100) NOT NULL COMMENT '业务键(报销单号)',
    `business_type` VARCHAR(50) NOT NULL COMMENT '业务类型',
    `status` VARCHAR(20) NOT NULL DEFAULT 'RUNNING' COMMENT '状态: RUNNING/COMPLETED/TERMINATED/SUSPENDED',
    `start_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '开始时间',
    `end_time` DATETIME DEFAULT NULL COMMENT '结束时间',
    `start_user_id` BIGINT UNSIGNED NOT NULL COMMENT '发起人ID',
    `current_node_id` VARCHAR(50) DEFAULT NULL COMMENT '当前节点ID',
    `variables` JSON DEFAULT NULL COMMENT '流程变量JSON',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_business_key` (`business_key`),
    KEY `idx_workflow_id` (`workflow_id`),
    KEY `idx_status` (`status`),
    KEY `idx_start_user_id` (`start_user_id`),
    KEY `idx_start_time` (`start_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='流程实例表';

-- ==================== 审批任务表 ====================
CREATE TABLE `workflow_task` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '任务ID',
    `instance_id` BIGINT UNSIGNED NOT NULL COMMENT '流程实例ID',
    `node_id` VARCHAR(50) NOT NULL COMMENT '节点ID',
    `node_name` VARCHAR(100) NOT NULL COMMENT '节点名称',
    `assignee_id` BIGINT UNSIGNED NOT NULL COMMENT '被指派人ID',
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING' COMMENT '状态: PENDING/CLAIMED/COMPLETED/TRANSFERRED',
    `action` VARCHAR(20) DEFAULT NULL COMMENT '操作: APPROVE/REJECT/TRANSFER',
    `comment` TEXT DEFAULT NULL COMMENT '审批意见',
    `due_time` DATETIME DEFAULT NULL COMMENT '截止时间',
    `claim_time` DATETIME DEFAULT NULL COMMENT '认领时间',
    `complete_time` DATETIME DEFAULT NULL COMMENT '完成时间',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    `update_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
    PRIMARY KEY (`id`),
    KEY `idx_instance_id` (`instance_id`),
    KEY `idx_assignee_id` (`assignee_id`),
    KEY `idx_status` (`status`),
    KEY `idx_create_time` (`create_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='审批任务表';

-- ==================== 审批历史表 ====================
CREATE TABLE `workflow_history` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '历史ID',
    `instance_id` BIGINT UNSIGNED NOT NULL COMMENT '流程实例ID',
    `task_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '任务ID',
    `node_id` VARCHAR(50) NOT NULL COMMENT '节点ID',
    `node_name` VARCHAR(100) NOT NULL COMMENT '节点名称',
    `assignee_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '处理人ID',
    `action` VARCHAR(20) NOT NULL COMMENT '操作',
    `comment` TEXT DEFAULT NULL COMMENT '审批意见',
    `variables` JSON DEFAULT NULL COMMENT '变量快照',
    `action_time` DATETIME NOT NULL COMMENT '操作时间',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    KEY `idx_instance_id` (`instance_id`),
    KEY `idx_task_id` (`task_id`),
    KEY `idx_assignee_id` (`assignee_id`),
    KEY `idx_action_time` (`action_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='审批历史表';
```

### 2.7 通知模块

```sql
-- ==================== 通知消息表 ====================
CREATE TABLE `notification` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '通知ID',
    `user_id` BIGINT UNSIGNED NOT NULL COMMENT '接收用户ID',
    `type` VARCHAR(50) NOT NULL COMMENT '通知类型: TODO/SYSTEM/MESSAGE',
    `title` VARCHAR(200) NOT NULL COMMENT '标题',
    `content` TEXT NOT NULL COMMENT '内容',
    `business_type` VARCHAR(50) DEFAULT NULL COMMENT '业务类型',
    `business_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '业务ID',
    `read_status` TINYINT NOT NULL DEFAULT 0 COMMENT '阅读状态: 0-未读, 1-已读',
    `read_time` DATETIME DEFAULT NULL COMMENT '阅读时间',
    `send_channel` VARCHAR(50) DEFAULT NULL COMMENT '发送渠道: APP/EMAIL/SMS/WECHAT',
    `send_status` TINYINT NOT NULL DEFAULT 0 COMMENT '发送状态: 0-待发送, 1-发送中, 2-成功, 3-失败',
    `send_time` DATETIME DEFAULT NULL COMMENT '发送时间',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    KEY `idx_user_id` (`user_id`),
    KEY `idx_type` (`type`),
    KEY `idx_read_status` (`read_status`),
    KEY `idx_create_time` (`create_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='通知消息表';
```

### 2.8 文件模块

```sql
-- ==================== 文件记录表 ====================
CREATE TABLE `file_record` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '文件ID',
    `file_name` VARCHAR(255) NOT NULL COMMENT '文件名',
    `original_name` VARCHAR(255) NOT NULL COMMENT '原始文件名',
    `file_type` VARCHAR(50) NOT NULL COMMENT '文件类型',
    `file_size` BIGINT NOT NULL COMMENT '文件大小(字节)',
    `file_url` VARCHAR(500) NOT NULL COMMENT '文件URL',
    `storage_type` VARCHAR(50) NOT NULL DEFAULT 'MINIO' COMMENT '存储类型: MINIO/OSS',
    `bucket_name` VARCHAR(100) NOT NULL COMMENT '存储桶名',
    `object_key` VARCHAR(500) NOT NULL COMMENT '对象键',
    `md5` VARCHAR(32) DEFAULT NULL COMMENT '文件MD5',
    `uploader_id` BIGINT UNSIGNED NOT NULL COMMENT '上传人ID',
    `upload_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '上传时间',
    `business_type` VARCHAR(50) DEFAULT NULL COMMENT '业务类型',
    `business_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '业务ID',
    `create_time` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_md5` (`md5`),
    KEY `idx_uploader_id` (`uploader_id`),
    KEY `idx_business` (`business_type`, `business_id`),
    KEY `idx_upload_time` (`upload_time`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文件记录表';
```

---

## 3. 索引优化建议

### 3.1 核心查询场景索引

```sql
-- 报销单列表查询 (按用户+状态+时间)
CREATE INDEX idx_expense_user_status_time ON expense(user_id, status, submit_time);

-- 待审批列表查询 (按审批人+状态)
CREATE INDEX idx_task_assignee_status ON workflow_task(assignee_id, status, create_time);

-- 发票查询 (按代码+号码)
CREATE INDEX idx_invoice_code_number ON invoice(invoice_code, invoice_number);

-- 项目报销统计 (按项目+状态)
CREATE INDEX idx_expense_project_status ON expense(project_id, status);
```

### 3.2 分表策略

```sql
-- 按年分表示例 (报销单表)
-- expense_2024, expense_2025, expense_2026...

-- 分表路由规则
-- 应用层根据expense_date年份路由到对应表
-- 使用ShardingSphere实现自动分表
```

---

## 4. 数据字典

### 4.1 报销单状态

| 状态值 | 说明 | 可执行操作 |
|-------|------|-----------|
| DRAFT | 草稿 | 编辑、删除、提交 |
| PENDING_APPROVAL | 待审批 | 撤回 |
| APPROVING | 审批中 | - |
| APPROVED | 已通过 | - |
| REJECTED | 已驳回 | 重新编辑提交 |
| COMPLETED | 已完成 | - |

### 4.2 费用类别

| 类别代码 | 类别名称 |
|---------|---------|
| TRAVEL | 差旅费 |
| TRANSPORT | 交通费 |
| ACCOMMODATION | 住宿费 |
| MEAL | 餐饮费 |
| OFFICE | 办公费 |
| COMMUNICATION | 通讯费 |
| ENTERTAINMENT | 招待费 |
| TRAINING | 培训费 |
| OTHER | 其他 |

### 4.3 发票类型

| 类型代码 | 类型名称 |
|---------|---------|
| VAT_SPECIAL | 增值税专用发票 |
| VAT_NORMAL | 增值税普通发票 |
| VAT_ELECTRONIC | 增值税电子普通发票 |
| TOLL | 通行费发票 |
| TAXI | 出租车发票 |
| TRAIN | 火车票 |
| FLIGHT | 飞机票 |
| OTHER | 其他 |

---

**文档结束**
