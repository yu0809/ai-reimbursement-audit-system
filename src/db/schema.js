export const schemaSql = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sys_dept (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  leader_id INTEGER,
  phone TEXT,
  email TEXT,
  status INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sys_role (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  data_scope TEXT DEFAULT 'SELF',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sys_user (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  real_name TEXT NOT NULL,
  avatar TEXT,
  email TEXT,
  phone TEXT,
  dept_id INTEGER,
  position TEXT,
  employee_no TEXT UNIQUE,
  rank_level TEXT NOT NULL DEFAULT '普通员工',
  managed_dept_id INTEGER,
  status INTEGER NOT NULL DEFAULT 1,
  last_login_time TEXT,
  last_login_ip TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (dept_id) REFERENCES sys_dept(id)
);

CREATE TABLE IF NOT EXISTS sys_user_role (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES sys_user(id),
  FOREIGN KEY (role_id) REFERENCES sys_role(id)
);

CREATE TABLE IF NOT EXISTS project_info (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_no TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 1,
  manager_id INTEGER NOT NULL,
  dept_id INTEGER NOT NULL,
  start_date TEXT,
  end_date TEXT,
  total_budget REAL NOT NULL DEFAULT 0,
  used_budget REAL NOT NULL DEFAULT 0,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (manager_id) REFERENCES sys_user(id),
  FOREIGN KEY (dept_id) REFERENCES sys_dept(id)
);

CREATE TABLE IF NOT EXISTS project_member (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT,
  join_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(project_id, user_id),
  FOREIGN KEY (project_id) REFERENCES project_info(id),
  FOREIGN KEY (user_id) REFERENCES sys_user(id)
);

CREATE TABLE IF NOT EXISTS project_budget (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  year INTEGER NOT NULL,
  category TEXT NOT NULL,
  budget_amount REAL NOT NULL DEFAULT 0,
  used_amount REAL NOT NULL DEFAULT 0,
  warning_level TEXT DEFAULT 'SAFE',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(project_id, year, category),
  FOREIGN KEY (project_id) REFERENCES project_info(id)
);

CREATE TABLE IF NOT EXISTS file_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  file_url TEXT NOT NULL,
  storage_type TEXT NOT NULL DEFAULT 'LOCAL',
  bucket_name TEXT NOT NULL DEFAULT 'uploads',
  object_key TEXT NOT NULL,
  md5 TEXT,
  uploader_id INTEGER NOT NULL,
  upload_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  business_type TEXT,
  business_id INTEGER
);

CREATE TABLE IF NOT EXISTS invoice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_code TEXT,
  invoice_number TEXT NOT NULL,
  invoice_type TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  total_amount REAL NOT NULL DEFAULT 0,
  amount_without_tax REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  check_code TEXT,
  purchaser_name TEXT,
  purchaser_tax_no TEXT,
  seller_name TEXT,
  seller_tax_no TEXT,
  image_url TEXT,
  ocr_result TEXT,
  verify_status INTEGER NOT NULL DEFAULT 0,
  verify_time TEXT,
  verify_result TEXT,
  duplicate_check_status INTEGER NOT NULL DEFAULT 0,
  duplicate_expense_id INTEGER,
  upload_user_id INTEGER NOT NULL,
  file_record_id INTEGER,
  archived_at TEXT,
  upload_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(invoice_code, invoice_number),
  FOREIGN KEY (upload_user_id) REFERENCES sys_user(id),
  FOREIGN KEY (file_record_id) REFERENCES file_record(id)
);

CREATE TABLE IF NOT EXISTS expense (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_no TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL,
  dept_id INTEGER NOT NULL,
  project_id INTEGER,
  expense_date TEXT NOT NULL,
  total_amount REAL NOT NULL DEFAULT 0,
  invoice_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'CNY',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  expense_type TEXT,
  remark TEXT,
  submit_time TEXT,
  complete_time TEXT,
  workflow_instance_id INTEGER,
  ai_review_status INTEGER NOT NULL DEFAULT 0,
  ai_review_score INTEGER,
  ai_risk_level TEXT,
  ai_decision TEXT,
  budget_warning_level TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES sys_user(id),
  FOREIGN KEY (dept_id) REFERENCES sys_dept(id),
  FOREIGN KEY (project_id) REFERENCES project_info(id)
);

CREATE TABLE IF NOT EXISTS expense_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_id INTEGER NOT NULL,
  seq_no INTEGER NOT NULL,
  category TEXT NOT NULL,
  sub_category TEXT,
  amount REAL NOT NULL DEFAULT 0,
  invoice_id INTEGER,
  expense_date TEXT,
  description TEXT,
  start_place TEXT,
  end_place TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (expense_id) REFERENCES expense(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoice(id)
);

CREATE TABLE IF NOT EXISTS expense_attachment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_id INTEGER NOT NULL,
  file_record_id INTEGER NOT NULL,
  attachment_type TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (expense_id) REFERENCES expense(id) ON DELETE CASCADE,
  FOREIGN KEY (file_record_id) REFERENCES file_record(id)
);

CREATE TABLE IF NOT EXISTS ai_review_result (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_id INTEGER NOT NULL UNIQUE,
  invoice_id INTEGER,
  review_type TEXT NOT NULL DEFAULT 'RULE',
  status INTEGER NOT NULL DEFAULT 1,
  overall_score INTEGER,
  risk_level TEXT,
  ocr_text TEXT,
  ocr_confidence REAL,
  rule_check_result TEXT,
  ml_prediction TEXT,
  issues TEXT,
  suggestions TEXT,
  decision TEXT,
  processing_time_ms INTEGER,
  model_version TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (expense_id) REFERENCES expense(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoice(id)
);

CREATE TABLE IF NOT EXISTS workflow_instance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_key TEXT NOT NULL,
  business_key TEXT NOT NULL,
  business_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'RUNNING',
  start_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  end_time TEXT,
  start_user_id INTEGER NOT NULL,
  current_node_id TEXT,
  variables TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (start_user_id) REFERENCES sys_user(id)
);

CREATE TABLE IF NOT EXISTS workflow_task (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL,
  expense_id INTEGER NOT NULL,
  node_id TEXT NOT NULL,
  node_name TEXT NOT NULL,
  approval_level TEXT,
  assignee_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  action TEXT,
  comment TEXT,
  due_time TEXT,
  claim_time TEXT,
  complete_time TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (instance_id) REFERENCES workflow_instance(id) ON DELETE CASCADE,
  FOREIGN KEY (expense_id) REFERENCES expense(id) ON DELETE CASCADE,
  FOREIGN KEY (assignee_id) REFERENCES sys_user(id)
);

CREATE TABLE IF NOT EXISTS workflow_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instance_id INTEGER NOT NULL,
  task_id INTEGER,
  expense_id INTEGER NOT NULL,
  node_id TEXT NOT NULL,
  node_name TEXT NOT NULL,
  assignee_id INTEGER,
  action TEXT NOT NULL,
  comment TEXT,
  variables TEXT,
  action_time TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (instance_id) REFERENCES workflow_instance(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES workflow_task(id),
  FOREIGN KEY (expense_id) REFERENCES expense(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  business_type TEXT,
  business_id INTEGER,
  read_status INTEGER NOT NULL DEFAULT 0,
  read_time TEXT,
  send_channel TEXT DEFAULT 'SYSTEM',
  send_status INTEGER NOT NULL DEFAULT 2,
  send_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES sys_user(id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  log_id TEXT NOT NULL UNIQUE,
  operation_time TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  operation_desc TEXT NOT NULL,
  user_id INTEGER,
  user_name TEXT,
  user_dept TEXT,
  ip_address TEXT,
  user_agent TEXT,
  business_type TEXT,
  business_id INTEGER,
  operation_data TEXT,
  result TEXT NOT NULL,
  error_message TEXT,
  session_id TEXT
);

CREATE TABLE IF NOT EXISTS change_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  record_id INTEGER NOT NULL,
  change_time TEXT NOT NULL,
  change_type TEXT NOT NULL,
  changed_by INTEGER,
  changed_by_name TEXT,
  change_reason TEXT,
  field_changes TEXT,
  version_no INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_expense_user_status ON expense(user_id, status);
CREATE INDEX IF NOT EXISTS idx_expense_project_status ON expense(project_id, status);
CREATE INDEX IF NOT EXISTS idx_invoice_verify_status ON invoice(verify_status);
CREATE INDEX IF NOT EXISTS idx_task_assignee_status ON workflow_task(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_business ON audit_log(business_type, business_id);
`;
