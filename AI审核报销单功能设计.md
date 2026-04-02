# 市政设计院AI审核报销单系统 - 核心功能设计

## 系统概述

本系统通过AI技术实现报销单的智能识别、自动审核和异常检测，提升审核效率，降低人工审核成本，确保报销合规性。

---

## 一、OCR票据识别模块

### 1.1 支持的发票类型

| 发票类型 | 优先级 | 技术方案 | 备注 |
|---------|--------|----------|------|
| **增值税专用发票** | P0 | 专用OCR模型+国税接口验证 | 核心票据类型 |
| **增值税普通发票** | P0 | 专用OCR模型+国税接口验证 | 核心票据类型 |
| **电子普通发票** | P0 | PDF解析+OCR识别 | 支持PDF/图片格式 |
| **火车票** | P0 | 专用OCR模型 | 含行程信息识别 |
| **机票行程单** | P0 | 专用OCR模型 | 含航班信息识别 |
| **出租车票** | P1 | 通用OCR+模板匹配 | 各地格式差异大 |
| **定额发票** | P1 | 通用OCR+规则校验 | 需真伪验证 |
| **客运汽车票** | P1 | 通用OCR+模板匹配 | 地区差异大 |
| **过路费发票** | P1 | 专用OCR模型 | ETC/人工收费 |
| **停车费发票** | P2 | 通用OCR | 小额高频 |
| **餐饮发票** | P2 | 通用OCR+内容识别 | 需识别明细 |
| **住宿发票** | P1 | 专用OCR模型 | 需识别入住离店日期 |
| **加油票** | P2 | 通用OCR | 需识别油品数量 |
| **通用机打发票** | P2 | 通用OCR+模板匹配 | 格式多样 |
| **财政票据** | P2 | 专用OCR模型 | 非税收入 |
| **医疗票据** | P3 | 专用OCR模型 | 含明细项目 |
| **国外发票** | P3 | 通用OCR+多语言支持 | 英文/日文等 |

### 1.2 识别字段清单

#### 通用字段（所有发票类型）
```
┌─────────────────────────────────────────────────────────────┐
│  基础信息字段                                                │
├─────────────────────────────────────────────────────────────┤
│  • 发票代码 (InvoiceCode)        - 10/12位数字              │
│  • 发票号码 (InvoiceNumber)      - 8位数字                  │
│  • 开票日期 (InvoiceDate)        - YYYY-MM-DD格式           │
│  • 发票金额 (Amount)             - 含税/不含税金额          │
│  • 销售方名称 (SellerName)       - 全称                     │
│  • 销售方税号 (SellerTaxNo)      - 15/18/20位             │
│  • 购买方名称 (BuyerName)        - 全称                     │
│  • 购买方税号 (BuyerTaxNo)       - 15/18/20位             │
│  • 校验码 (CheckCode)            - 20位（普通发票）         │
│  • 发票状态 (Status)             - 正常/作废/红冲           │
└─────────────────────────────────────────────────────────────┘
```

#### 特殊字段（按发票类型）

**增值税专用发票额外字段：**
- 不含税金额、税率、税额
- 货物或应税劳务明细（名称、规格、数量、单价、金额、税率、税额）
- 收款人、复核人、开票人

**火车票额外字段：**
- 乘车人姓名、身份证号（脱敏）
- 出发站、到达站
- 车次、座位类型、座位号
- 出发日期时间
- 票价、服务费

**机票行程单额外字段：**
- 乘客姓名
- 航班号、舱位等级
- 出发/到达机场、日期时间
- 票价、燃油附加费、机场建设费
- 销售单位

**住宿发票额外字段：**
- 入住日期、离店日期
- 房间数量、天数
- 单价、总金额
- 酒店地址、电话

### 1.3 识别准确率要求

| 字段类型 | 准确率要求 | 目标值 | 优化措施 |
|---------|-----------|--------|----------|
| 发票代码/号码 | ≥99.5% | 99.8% | 多模型投票+校验规则 |
| 金额字段 | ≥99.5% | 99.9% | 数字专用模型+交叉验证 |
| 日期字段 | ≥99.0% | 99.5% | 格式校验+逻辑验证 |
| 税号字段 | ≥99.0% | 99.5% | 校验位验证 |
| 名称字段 | ≥95.0% | 97.0% | 模糊匹配+知识库 |
| 明细项目 | ≥90.0% | 93.0% | 表格结构识别 |

### 1.4 技术架构

```
┌────────────────────────────────────────────────────────────────┐
│                    OCR票据识别模块架构                          │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐     │
│  │   图像预处理  │───▶│   版面分析    │───▶│   文字检测    │     │
│  │  (去噪/纠偏)  │    │ (区域分割)   │    │  (CTPN/DB)   │     │
│  └──────────────┘    └──────────────┘    └──────┬───────┘     │
│                                                  │             │
│  ┌──────────────┐    ┌──────────────┐           │             │
│  │   结果输出    │◀───│   后处理校验  │◀──────────┘             │
│  │ (结构化数据)  │    │ (规则/接口)  │                         │
│  └──────────────┘    └──────────────┘                         │
│                                ▲                               │
│  ┌──────────────┐              │                               │
│  │   文字识别    │──────────────┘                               │
│  │ (CRNN/TrOCR) │                                              │
│  └──────────────┘                                              │
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    专项识别模型                          │  │
│  │  • 增值税发票专用模型  • 火车票专用模型  • 机票专用模型   │  │
│  │  • 定额发票模型        • 通用票据模型    • 手写体模型    │  │
│  └─────────────────────────────────────────────────────────┘  │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 1.5 图像预处理流程

```python
# 预处理步骤
1. 图像去噪: 高斯滤波/中值滤波
2. 图像增强: 对比度增强/二值化
3. 倾斜校正: Hough变换/投影法
4. 区域裁剪: 去除边框/提取有效区域
5. 分辨率调整: 标准化为300DPI等效
6. 色彩空间转换: RGB→灰度/二值
```

### 1.6 手写票据处理方案

| 问题类型 | 处理策略 | 技术方案 |
|---------|---------|----------|
| 手写金额 | 专用识别模型 | 手写数字CNN模型 |
| 手写日期 | 格式约束+识别 | 日期格式正则+OCR |
| 签名识别 | 仅检测不识别 | 签名区域检测 |
| 潦草字迹 | 人工复核标记 | 置信度阈值<0.8触发 |
| 涂改痕迹 | 异常标记 | 图像分析检测 |

### 1.7 特殊票据处理

```
┌─────────────────────────────────────────────────────────────┐
│  特殊场景处理                                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 模糊/低质量图像                                          │
│     ├── 超分辨率重建 (SRGAN)                                │
│     ├── 多帧图像融合                                        │
│     └── 低置信度标记人工复核                                │
│                                                             │
│  2. 折叠/破损票据                                            │
│     ├── 破损区域检测                                        │
│     ├── 关键信息区域保护                                    │
│     └── 部分识别+人工补录                                   │
│                                                             │
│  3. 印章遮挡                                                 │
│     ├── 印章区域检测与分割                                  │
│     ├── 文字修复 (Inpainting)                               │
│     └── 多视角拍摄建议                                      │
│                                                             │
│  4. 多联次票据                                               │
│     ├── 联次类型识别（存根联/发票联/抵扣联）                │
│     └── 有效联次判断                                        │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 二、规则引擎设计

### 2.1 规则引擎架构

```
┌────────────────────────────────────────────────────────────────┐
│                      规则引擎架构                               │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    规则管理层                            │  │
│  │  • 规则配置界面  • 规则版本管理  • 规则发布审批         │  │
│  └─────────────────────────────────────────────────────────┘  │
│                              │                                 │
│                              ▼                                 │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    规则执行引擎                          │  │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐              │  │
│  │  │ 规则解析器 │  │ 条件评估器 │  │ 动作执行器 │              │  │
│  │  └──────────┘  └──────────┘  └──────────┘              │  │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐              │  │
│  │  │ 规则缓存 │  │ 并行执行 │  │ 结果聚合 │              │  │
│  │  └──────────┘  └──────────┘  └──────────┘              │  │
│  └─────────────────────────────────────────────────────────┘  │
│                              │                                 │
│                              ▼                                 │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    规则库                                │  │
│  │  • 报销标准规则  • 预算控制规则  • 合规性规则           │  │
│  │  • 流程规则      • 自定义规则    • 部门特殊规则         │  │
│  └─────────────────────────────────────────────────────────┘  │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 2.2 报销标准规则

#### 2.2.1 差旅费标准规则

```yaml
# 差旅费标准配置
差旅费标准:
  交通工具:
    飞机:
      职级限制:
        普通员工: 经济舱
        部门经理: 经济舱
        院领导: 商务舱
      提前预订: 建议提前7天
      折扣限制: 全价票需说明原因
      
    火车:
      职级限制:
        普通员工: 二等座/硬卧
        部门经理: 一等座/软卧
        院领导: 一等座/软卧/商务座
      高铁优选: 优先选择高铁
      
    市内交通:
      出租车: 需说明原因
      网约车: 优先使用
      地铁公交: 鼓励使用
      自驾: 按里程报销油费
      
  住宿费标准:
    一线城市:
      普通员工: 400元/晚
      部门经理: 500元/晚
      院领导: 800元/晚
    二线城市:
      普通员工: 300元/晚
      部门经理: 400元/晚
      院领导: 600元/晚
    其他城市:
      普通员工: 250元/晚
      部门经理: 350元/晚
      院领导: 500元/晚
    淡旺季调整: 可上浮20%
    同性同住: 标准可上浮30%
    
  伙食补助:
    标准: 100元/天
    计算方式: 按自然天数
    包干使用: 不需发票
    
  公杂费:
    标准: 80元/天
    包含: 市内交通、通讯等
```

#### 2.2.2 业务招待费标准

```yaml
# 招待费标准配置
业务招待费:
  用餐标准:
    一般接待: 150元/人
    重要接待: 300元/人
    外事接待: 500元/人
    
  陪餐人数:
    一般接待: 不超过3人
    重要接待: 按1:1比例
    
  审批要求:
    单笔>1000元: 部门经理审批
    单笔>3000元: 分管领导审批
    单笔>5000元: 院长审批
    
  禁止事项:
    - 高档会所消费
    - 烟酒费用
    - 与业务无关人员
    - 节假日期间（特殊情况需说明）
```

#### 2.2.3 会议培训费标准

```yaml
# 会议培训费标准
会议培训费:
  场地费:
    内部会议: 优先使用院内场地
    外部场地: 需提前申请
    
  资料费:
    标准: 50元/人
    需附: 资料清单
    
  专家费:
    院外专家: 按职称标准
    院士: 5000元/半天
    教授: 3000元/半天
    其他: 1500元/半天
```

### 2.3 项目预算控制规则

```
┌─────────────────────────────────────────────────────────────┐
│  项目预算控制规则                                            │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 预算层级控制                                            │
│     ├── 项目总预算控制                                      │
│     ├── 年度预算控制                                        │
│     ├── 季度预算控制                                        │
│     └── 月度预算控制                                        │
│                                                             │
│  2. 费用科目控制                                            │
│     ├── 设备费: 不超过总预算30%                            │
│     ├── 材料费: 不超过总预算25%                            │
│     ├── 差旅费: 不超过总预算15%                            │
│     ├── 会议费: 不超过总预算10%                            │
│     ├── 劳务费: 不超过总预算15%                            │
│     └── 其他费用: 不超过总预算5%                           │
│                                                             │
│  3. 预警机制                                                │
│     ├── 80%预算使用: 黄色预警                              │
│     ├── 90%预算使用: 橙色预警                              │
│     ├── 95%预算使用: 红色预警                              │
│     └── 超预算: 禁止报销，需走预算调整流程                 │
│                                                             │
│  4. 跨项目报销控制                                          │
│     ├── 同一发票不得跨项目报销                            │
│     └── 关联项目需说明分摊比例                            │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 2.4 发票合规性规则

```yaml
# 发票合规性规则
发票合规性:
  真伪验证:
    增值税发票: 国税总局接口验证
    定额发票: 地方税务局验证
    验证频率: 实时验证
    缓存时间: 24小时
    
  重复报销检测:
    检测范围: 全库历史数据
    检测字段: 发票代码+发票号码
    特殊情况: 分割报销需标记
    
  连号发票检测:
    检测逻辑: 同一单位连号发票
    预警阈值: 单次报销>5张连号
    风险提示: 可能存在虚开发票
    
  发票状态检查:
    - 作废发票禁止报销
    - 红冲发票需对应原发票
    - 过期发票（>180天）需说明
    
  抬头一致性:
    要求: 发票抬头必须与单位全称一致
    容错: 允许简写但需审核确认
    
  税号一致性:
    要求: 购买方税号必须正确
    验证: 校验位算法验证
    
  开票日期检查:
    要求: 开票日期在合理范围内
    限制: 不得早于项目开始日期
    限制: 不得晚于报销日期30天
```

### 2.5 审批流程规则

```
┌─────────────────────────────────────────────────────────────┐
│  审批流程规则                                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  标准审批流程:                                              │
│                                                             │
│  ┌─────┐    ┌─────┐    ┌─────┐    ┌─────┐    ┌─────┐      │
│  │提交 │───▶│AI初审│───▶│部门 │───▶│财务 │───▶│出纳 │      │
│  │报销 │    │     │    │审核 │    │复核 │    │付款 │      │
│  └─────┘    └─────┘    └─────┘    └─────┘    └─────┘      │
│                │                                          │
│                ▼ (异常时)                                  │
│              ┌─────┐                                       │
│              │人工 │                                       │
│              │复核 │                                       │
│              └─────┘                                       │
│                                                             │
│  审批权限矩阵:                                              │
│  ┌─────────────┬────────┬────────┬────────┬────────┐      │
│  │ 报销金额    │ 部门   │ 分管   │ 财务   │ 院长   │      │
│  ├─────────────┼────────┼────────┼────────┼────────┤      │
│  │ < 1000元    │ ✓      │ -      │ -      │ -      │      │
│  │ 1000-5000元 │ ✓      │ ✓      │ -      │ -      │      │
│  │ 5000-2万元  │ ✓      │ ✓      │ ✓      │ -      │      │
│  │ > 2万元     │ ✓      │ ✓      │ ✓      │ ✓      │      │
│  └─────────────┴────────┴────────┴────────┴────────┘      │
│                                                             │
│  特殊审批:                                                  │
│  • 超标准报销: 需书面说明+分管领导审批                     │
│  • 预算外报销: 需预算调整审批                              │
│  • 个人借款: 需院长审批                                    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 2.6 规则配置管理界面

```
┌─────────────────────────────────────────────────────────────┐
│  规则配置管理界面设计                                        │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 规则可视化编辑器                                        │
│     ├── 拖拽式规则组合                                      │
│     ├── 条件-动作可视化配置                                │
│     ├── 规则测试沙盒                                        │
│     └── 规则版本对比                                        │
│                                                             │
│  2. 规则模板库                                              │
│     ├── 内置标准规则模板                                    │
│     ├── 行业最佳实践模板                                    │
│     └── 自定义模板保存                                      │
│                                                             │
│  3. 规则生效管理                                            │
│     ├── 生效时间设置                                        │
│     ├── 适用范围设置（部门/项目/人员）                     │
│     ├── 优先级设置                                          │
│     └── 启用/停用控制                                       │
│                                                             │
│  4. 规则执行监控                                            │
│     ├── 规则触发统计                                        │
│     ├── 规则命中率分析                                      │
│     ├── 规则执行性能监控                                    │
│     └── 规则优化建议                                        │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 三、异常检测功能

### 3.1 异常检测系统架构

```
┌────────────────────────────────────────────────────────────────┐
│                    异常检测系统架构                             │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    数据采集层                            │  │
│  │  • 报销单数据  • 发票数据  • 人员数据  • 项目数据       │  │
│  └─────────────────────────────────────────────────────────┘  │
│                              │                                 │
│                              ▼                                 │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    特征工程层                            │  │
│  │  • 数值特征    • 类别特征    • 时间特征    • 文本特征   │  │
│  │  • 统计特征    • 聚合特征    • 交叉特征                  │  │
│  └─────────────────────────────────────────────────────────┘  │
│                              │                                 │
│                              ▼                                 │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    检测引擎层                            │  │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐              │  │
│  │  │ 规则检测 │  │ 统计检测 │  │ 机器学习 │              │  │
│  │  └──────────┘  └──────────┘  └──────────┘              │  │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐              │  │
│  │  │ 图分析   │  │ 时序分析 │  │ 异常检测 │              │  │
│  │  └──────────┘  └──────────┘  └──────────┘              │  │
│  └─────────────────────────────────────────────────────────┘  │
│                              │                                 │
│                              ▼                                 │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    结果输出层                            │  │
│  │  • 异常分级  • 原因说明  • 处理建议  • 人工复核标记     │  │
│  └─────────────────────────────────────────────────────────┘  │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 3.2 重复报销检测

```python
# 重复报销检测算法
class DuplicateDetection:
    """
    多维度重复报销检测
    """
    
    def exact_match_detection(self, invoice):
        """精确匹配检测"""
        # 发票代码+号码完全匹配
        query = {
            "invoice_code": invoice.code,
            "invoice_number": invoice.number,
            "status": {"$ne": "rejected"}
        }
        return self.db.query(query)
    
    def fuzzy_match_detection(self, invoice):
        """模糊匹配检测"""
        # OCR错误导致的近似匹配
        candidates = self.db.similarity_search(
            amount=invoice.amount,
            date_range=(invoice.date - 7, invoice.date + 7),
            seller=invoice.seller_name
        )
        # 编辑距离计算
        for cand in candidates:
            if edit_distance(invoice.code + invoice.number, 
                           cand.code + cand.number) < 3:
                return cand
        return None
    
    def split_invoice_detection(self, invoice):
        """拆分报销检测"""
        # 检测同一发票拆分多次报销
        # 通过金额、日期、销售方关联
        related = self.db.find_related(
            amount_sum=invoice.original_amount,
            seller=invoice.seller_name,
            date=invoice.date
        )
        if len(related) > 1:
            total = sum(r.amount for r in related)
            if abs(total - invoice.original_amount) < 0.01:
                return related
        return None
```

### 3.3 异常金额检测

```python
# 异常金额检测模型
class AmountAnomalyDetector:
    """
    基于统计和机器学习的金额异常检测
    """
    
    def statistical_detection(self, expense):
        """统计方法检测"""
        # 获取历史同类型报销数据
        historical = self.get_historical_data(
            expense_type=expense.type,
            department=expense.department,
            time_window="1_year"
        )
        
        # 计算统计指标
        mean = np.mean(historical.amounts)
        std = np.std(historical.amounts)
        
        # Z-score异常检测
        z_score = (expense.amount - mean) / std
        
        if abs(z_score) > 3:
            return {
                "level": "high",
                "score": z_score,
                "reason": f"金额超出历史均值{abs(z_score):.1f}个标准差"
            }
        elif abs(z_score) > 2:
            return {
                "level": "medium", 
                "score": z_score,
                "reason": f"金额超出历史均值{abs(z_score):.1f}个标准差"
            }
        return None
    
    def ml_detection(self, expense):
        """机器学习方法检测"""
        # 特征提取
        features = self.extract_features(expense)
        
        # Isolation Forest异常检测
        anomaly_score = self.isolation_forest.predict(features)
        
        # Autoencoder重建误差
        reconstruction_error = self.autoencoder.reconstruction_error(features)
        
        # 综合评分
        combined_score = 0.6 * anomaly_score + 0.4 * reconstruction_error
        
        return {
            "score": combined_score,
            "level": "high" if combined_score > 0.8 else "medium" if combined_score > 0.5 else "low"
        }
```

### 3.4 时间异常检测

```
┌─────────────────────────────────────────────────────────────┐
│  时间异常检测规则                                            │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 周末/节假日报销检测                                     │
│     ├── 标记周末发生的业务费用                              │
│     ├── 标记法定节假日发生的费用                            │
│     └── 特殊情况：值班、紧急项目需说明                      │
│                                                             │
│  2. 时间逻辑异常                                            │
│     ├── 出差结束日期早于开始日期                            │
│     ├── 发票日期晚于报销日期                                │
│     ├── 发票日期早于项目立项日期                            │
│     └── 住宿离店日期早于入住日期                            │
│                                                             │
│  3. 时间集中度异常                                          │
│     ├── 同一人员短时间内大量报销                            │
│     ├── 月末/年末集中报销                                   │
│     └── 同一项目短期内频繁支出                              │
│                                                             │
│  4. 跨期报销检测                                            │
│     ├── 发票超过180天未报销                                 │
│     ├── 跨年度报销                                          │
│     └── 预算年度末期突击报销                                │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 3.5 频率异常检测

```python
# 频率异常检测
class FrequencyAnomalyDetector:
    """
    报销频率异常检测
    """
    
    def personal_frequency_detection(self, user_id, time_window=30):
        """个人报销频率检测"""
        # 获取个人历史报销频率
        history = self.get_user_expense_history(user_id, days=180)
        
        # 计算平均频率
        avg_frequency = len(history) / 180 * time_window
        
        # 当前周期频率
        current = self.get_user_expense_history(user_id, days=time_window)
        current_frequency = len(current)
        
        # 频率异常判断
        if current_frequency > avg_frequency * 3:
            return {
                "type": "frequency_anomaly",
                "level": "high",
                "message": f"近{time_window}天报销{current_frequency}次，"
                          f"超出个人平均频率{avg_frequency:.1f}次的3倍"
            }
        return None
    
    def category_frequency_detection(self, expense):
        """同类费用频率检测"""
        # 检测同一类别费用异常频繁
        recent = self.get_recent_expenses(
            user=expense.user_id,
            category=expense.category,
            days=30
        )
        
        # 同类别超过阈值
        if len(recent) > 10:
            return {
                "type": "category_frequency_anomaly",
                "level": "medium",
                "message": f"近30天{expense.category}类报销{len(recent)}次"
            }
        return None
```

### 3.6 关联性异常检测

```
┌─────────────────────────────────────────────────────────────┐
│  关联性异常检测（图分析方法）                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 同一供应商多笔报销                                      │
│     ├── 检测同一销售方短期内多笔交易                        │
│     ├── 分析交易合理性                                      │
│     └── 识别潜在利益输送                                    │
│                                                             │
│  2. 人员关联检测                                            │
│     ├── 关联人员（亲属）报销检测                            │
│     ├── 同一审批人多笔异常报销                              │
│     └── 小团体报销模式                                      │
│                                                             │
│  3. 项目关联检测                                            │
│     ├── 关联项目间异常资金流动                            │
│     ├── 项目间重复报销                                    │
│     └── 项目预算异常转移                                  │
│                                                             │
│  4. 时空关联检测                                            │
│     ├── 同一地点多笔异常报销                              │
│     ├── 短时间内多地报销                                  │
│     └── 行程逻辑矛盾                                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 3.7 机器学习模型设计

```python
# 异常检测ML模型架构
class ExpenseAnomalyDetectionModel:
    """
    报销异常检测综合模型
    """
    
    def __init__(self):
        # 多模型集成
        self.models = {
            'isolation_forest': IsolationForest(contamination=0.05),
            'one_class_svm': OneClassSVM(nu=0.05),
            'autoencoder': self.build_autoencoder(),
            'xgboost': XGBClassifier(),
            'lstm': self.build_lstm_model()
        }
    
    def feature_engineering(self, expense):
        """特征工程"""
        features = {}
        
        # 基础特征
        features['amount'] = expense.amount
        features['amount_log'] = np.log1p(expense.amount)
        
        # 时间特征
        features['day_of_week'] = expense.date.weekday()
        features['is_weekend'] = expense.date.weekday() >= 5
        features['is_month_end'] = expense.date.day > 25
        features['hour'] = expense.submit_time.hour
        
        # 用户历史统计特征
        user_stats = self.get_user_statistics(expense.user_id)
        features['user_avg_amount'] = user_stats['avg_amount']
        features['user_expense_count'] = user_stats['total_count']
        features['user_amount_std'] = user_stats['amount_std']
        
        # 类别特征
        features['category_encoded'] = self.category_encoder.transform(
            [expense.category]
        )[0]
        
        # 交叉特征
        features['amount_per_day'] = expense.amount / expense.trip_days if hasattr(expense, 'trip_days') else 0
        
        return features
    
    def build_autoencoder(self):
        """构建自编码器"""
        model = Sequential([
            Dense(64, activation='relu', input_shape=(self.n_features,)),
            Dense(32, activation='relu'),
            Dense(16, activation='relu'),
            Dense(32, activation='relu'),
            Dense(64, activation='relu'),
            Dense(self.n_features, activation='linear')
        ])
        model.compile(optimizer='adam', loss='mse')
        return model
    
    def build_lstm_model(self):
        """构建LSTM时序模型"""
        model = Sequential([
            LSTM(64, return_sequences=True, input_shape=(10, self.n_features)),
            LSTM(32),
            Dense(16, activation='relu'),
            Dense(1, activation='sigmoid')
        ])
        model.compile(optimizer='adam', loss='binary_crossentropy')
        return model
    
    def predict(self, expense):
        """综合预测"""
        features = self.feature_engineering(expense)
        
        # 各模型预测
        scores = {}
        scores['if'] = self.models['isolation_forest'].predict([features])[0]
        scores['svm'] = self.models['one_class_svm'].predict([features])[0]
        scores['ae'] = self.autoencoder_score(features)
        
        # 加权融合
        final_score = (
            0.3 * scores['if'] + 
            0.3 * scores['svm'] + 
            0.4 * scores['ae']
        )
        
        return {
            'anomaly_score': final_score,
            'is_anomaly': final_score > 0.7,
            'confidence': abs(final_score - 0.5) * 2,
            'model_scores': scores
        }
```

---

## 四、智能辅助功能

### 4.1 自动费用分类

```python
# 费用自动分类器
class ExpenseClassifier:
    """
    基于规则和NLP的费用自动分类
    """
    
    # 费用类别定义
    CATEGORIES = {
        '差旅交通': ['飞机', '火车', '出租车', '地铁', '公交', '加油', '停车'],
        '住宿费用': ['酒店', '宾馆', '住宿', '旅店'],
        '餐饮费用': ['餐饮', '餐费', '饭店', '餐厅', '食堂'],
        '业务招待': ['招待', '宴请', '礼品'],
        '办公用品': ['办公', '文具', '耗材'],
        '通讯费用': ['话费', '流量', '宽带'],
        '会议培训': ['会议', '培训', '会务'],
        '设备材料': ['设备', '材料', '仪器'],
        '其他费用': []
    }
    
    def classify_by_rules(self, invoice):
        """基于规则的分类"""
        # 发票类型映射
        type_mapping = {
            '火车票': '差旅交通',
            '机票行程单': '差旅交通',
            '住宿发票': '住宿费用',
            '餐饮发票': '餐饮费用'
        }
        
        if invoice.type in type_mapping:
            return type_mapping[invoice.type]
        
        # 销售方名称关键词匹配
        seller = invoice.seller_name
        for category, keywords in self.CATEGORIES.items():
            for keyword in keywords:
                if keyword in seller:
                    return category
        
        return '其他费用'
    
    def classify_by_nlp(self, invoice):
        """基于NLP的分类"""
        # 合并文本信息
        text = f"{invoice.seller_name} {invoice.item_name} {invoice.remarks}"
        
        # 文本预处理
        text = self.preprocess(text)
        
        # BERT分类
        inputs = self.tokenizer(text, return_tensors='pt', truncation=True)
        outputs = self.bert_model(**inputs)
        predictions = torch.softmax(outputs.logits, dim=-1)
        
        predicted_class = torch.argmax(predictions).item()
        confidence = predictions[0][predicted_class].item()
        
        return {
            'category': self.CATEGORIES[predicted_class],
            'confidence': confidence
        }
```

### 4.2 智能项目归属建议

```python
# 项目归属推荐系统
class ProjectRecommendation:
    """
    基于多维度特征的项目归属推荐
    """
    
    def recommend_project(self, expense, user_id):
        """推荐项目归属"""
        scores = {}
        
        # 1. 基于用户当前项目
        user_active_projects = self.get_user_active_projects(user_id)
        for project in user_active_projects:
            scores[project.id] = scores.get(project.id, 0) + 0.3
        
        # 2. 基于历史报销模式
        similar_expenses = self.find_similar_historical_expenses(expense)
        for hist in similar_expenses:
            scores[hist.project_id] = scores.get(hist.project_id, 0) + 0.2
        
        # 3. 基于时间匹配
        time_matching_projects = self.find_projects_by_time(
            expense.date, expense.location
        )
        for project in time_matching_projects:
            scores[project.id] = scores.get(project.id, 0) + 0.25
        
        # 4. 基于地点匹配
        location_matching_projects = self.find_projects_by_location(
            expense.location
        )
        for project in location_matching_projects:
            scores[project.id] = scores.get(project.id, 0) + 0.15
        
        # 5. 基于人员匹配
        if expense.attendees:
            for attendee in expense.attendees:
                attendee_projects = self.get_user_projects(attendee)
                for project in attendee_projects:
                    scores[project.id] = scores.get(project.id, 0) + 0.1
        
        # 排序并返回Top3
        sorted_projects = sorted(scores.items(), key=lambda x: x[1], reverse=True)
        return [
            {
                'project_id': pid,
                'project_name': self.get_project_name(pid),
                'confidence': min(score, 1.0)
            }
            for pid, score in sorted_projects[:3]
        ]
```

### 4.3 缺失票据提醒

```
┌─────────────────────────────────────────────────────────────┐
│  缺失票据智能提醒                                            │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 差旅报销缺失检测                                        │
│     ├── 出差申请单缺失                                      │
│     ├── 往返交通票据缺失                                    │
│     ├── 住宿发票缺失                                        │
│     └── 出差报告缺失                                        │
│                                                             │
│  2. 招待费缺失检测                                          │
│     ├── 招待审批单缺失                                      │
│     ├── 招待清单缺失                                        │
│     └── 招待对象信息缺失                                    │
│                                                             │
│  3. 会议费缺失检测                                          │
│     ├── 会议通知/议程缺失                                   │
│     ├── 参会人员签到表缺失                                  │
│     └── 会议照片缺失                                        │
│                                                             │
│  4. 提醒方式                                                │
│     ├── 提交时即时提醒                                      │
│     ├── 邮件/消息推送                                       │
│     └── 待办事项列表                                        │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 4.4 报销单自动填充

```python
# 报销单自动填充
class AutoFillService:
    """
    基于OCR和上下文的报销单自动填充
    """
    
    def auto_fill(self, invoice, user_id):
        """自动填充报销单"""
        filled_data = {}
        
        # 1. 从OCR结果填充
        filled_data['amount'] = invoice.amount
        filled_data['invoice_date'] = invoice.date
        filled_data['seller_name'] = invoice.seller_name
        filled_data['invoice_code'] = invoice.code
        filled_data['invoice_number'] = invoice.number
        
        # 2. 智能推断填充
        # 费用类型
        filled_data['expense_type'] = self.classifier.classify(invoice)
        
        # 项目归属
        project_recommendations = self.project_recommendation.recommend(
            invoice, user_id
        )
        filled_data['project_id'] = project_recommendations[0]['project_id']
        filled_data['project_confidence'] = project_recommendations[0]['confidence']
        
        # 3. 从用户历史填充
        user_profile = self.get_user_profile(user_id)
        filled_data['department'] = user_profile.department
        filled_data['bank_account'] = user_profile.bank_account
        
        # 4. 从发票内容推断
        if invoice.type == '火车票':
            filled_data['trip_from'] = invoice.departure_station
            filled_data['trip_to'] = invoice.arrival_station
            filled_data['trip_date'] = invoice.date
        
        if invoice.type == '住宿发票':
            filled_data['check_in'] = invoice.check_in_date
            filled_data['check_out'] = invoice.check_out_date
            filled_data['nights'] = (invoice.check_out_date - invoice.check_in_date).days
        
        return filled_data
```

### 4.5 审核意见自动生成

```python
# 审核意见自动生成
class AuditCommentGenerator:
    """
    基于NLP的审核意见自动生成
    """
    
    def generate_comment(self, audit_result):
        """生成审核意见"""
        comments = []
        
        # 1. 异常结果意见
        for anomaly in audit_result.anomalies:
            if anomaly.level == 'high':
                comments.append(f"【高风险】{anomaly.description}")
            elif anomaly.level == 'medium':
                comments.append(f"【注意】{anomaly.description}")
        
        # 2. 规则校验意见
        for violation in audit_result.rule_violations:
            comments.append(f"【规则不符】{violation.rule_name}: {violation.message}")
        
        # 3. 建议意见
        if audit_result.suggestions:
            for suggestion in audit_result.suggestions:
                comments.append(f"【建议】{suggestion}")
        
        # 4. 汇总意见
        if not comments:
            return "AI审核通过，未发现异常。"
        
        # 生成结构化意见
        summary = self.generate_summary(comments)
        
        return {
            'summary': summary,
            'details': comments,
            'risk_level': audit_result.risk_level,
            'recommendation': audit_result.recommendation
        }
    
    def generate_summary(self, comments):
        """生成意见摘要"""
        high_risk_count = sum(1 for c in comments if '高风险' in c)
        medium_risk_count = sum(1 for c in comments if '注意' in c)
        violation_count = sum(1 for c in comments if '规则不符' in c)
        
        summary_parts = []
        if high_risk_count > 0:
            summary_parts.append(f"发现{high_risk_count}项高风险异常")
        if medium_risk_count > 0:
            summary_parts.append(f"发现{medium_risk_count}项中风险异常")
        if violation_count > 0:
            summary_parts.append(f"存在{violation_count}项规则不符")
        
        return "；".join(summary_parts) + "。请人工复核确认。"
```

---

## 五、人机协同工作流

### 5.1 AI初审流程

```
┌────────────────────────────────────────────────────────────────┐
│                      AI初审流程                                 │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  ┌─────────┐    ┌─────────┐    ┌─────────┐    ┌─────────┐    │
│  │报销单   │───▶│OCR识别 │───▶│规则校验 │───▶│异常检测 │    │
│  │提交     │    │         │    │         │    │         │    │
│  └─────────┘    └─────────┘    └─────────┘    └────┬────┘    │
│                                                     │         │
│                              ┌──────────────────────┘         │
│                              ▼                                 │
│                    ┌─────────────────┐                         │
│                    │   综合评分计算   │                         │
│                    │                 │                         │
│                    │  风险分 = 0.3×规则 + 0.4×异常 + 0.3×其他  │
│                    └────────┬────────┘                         │
│                             │                                  │
│              ┌──────────────┼──────────────┐                   │
│              ▼              ▼              ▼                   │
│        ┌─────────┐    ┌─────────┐    ┌─────────┐              │
│        │低风险   │    │中风险   │    │高风险   │              │
│        │<0.3    │    │0.3-0.7  │    │>0.7    │              │
│        └────┬────┘    └────┬────┘    └────┬────┘              │
│             │              │              │                    │
│             ▼              ▼              ▼                    │
│        ┌─────────┐    ┌─────────┐    ┌─────────┐              │
│        │自动通过 │    │人工复核 │    │人工审核 │              │
│        │         │    │（快速） │    │（详细） │              │
│        └─────────┘    └─────────┘    └─────────┘              │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

### 5.2 人工复核机制

```
┌─────────────────────────────────────────────────────────────┐
│  人工复核机制设计                                            │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 复核触发条件                                            │
│     ├── AI置信度<0.8                                        │
│     ├── 检测到高风险异常                                    │
│     ├── 规则校验不通过                                      │
│     ├── 金额超过阈值                                        │
│     └── 用户申诉                                            │
│                                                             │
│  2. 复核优先级                                              │
│     ├── P0: 高风险异常，2小时内处理                        │
│     ├── P1: 中风险异常，24小时内处理                       │
│     └── P2: 低风险异常，3个工作日内处理                    │
│                                                             │
│  3. 复核界面设计                                            │
│     ├── AI审核结果展示（异常标记、置信度）                 │
│     ├── 原始票据图片展示                                    │
│     ├── OCR识别结果对比                                     │
│     ├── 历史报销记录关联                                    │
│     ├── 一键通过/拒绝/打回                                  │
│     └── 意见填写和模板选择                                  │
│                                                             │
│  4. 复核质量监控                                            │
│     ├── 复核准确率统计                                      │
│     ├── 复核时效统计                                        │
│     ├── 复核一致性检查                                      │
│     └── 定期抽检                                            │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 5.3 争议处理流程

```
┌─────────────────────────────────────────────────────────────┐
│  争议处理流程                                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  报销人申诉                                                 │
│       │                                                     │
│       ▼                                                     │
│  ┌─────────────┐                                            │
│  │ 申诉提交    │─── 填写申诉理由、补充材料                 │
│  └──────┬──────┘                                            │
│         │                                                   │
│         ▼                                                   │
│  ┌─────────────┐    ┌─────────────┐                        │
│  │ 申诉审核    │───▶│ 申诉分类    │                        │
│  │ (AI+人工)   │    │             │                        │
│  └─────────────┘    │ • 材料补充类│                        │
│                     │ • 规则理解类│                        │
│                     │ • 系统误判类│                        │
│                     │ • 特殊情况类│                        │
│                     └──────┬────┘                        │
│                            │                               │
│              ┌─────────────┼─────────────┐                 │
│              ▼             ▼             ▼                 │
│        ┌─────────┐   ┌─────────┐   ┌─────────┐            │
│        │自动处理 │   │人工审核 │   │升级审批 │            │
│        │(简单)  │   │(标准)  │   │(复杂)  │            │
│        └────┬────┘   └────┬────┘   └────┬────┘            │
│             │             │             │                  │
│             ▼             ▼             ▼                  │
│        ┌─────────┐   ┌─────────┐   ┌─────────┐            │
│        │结果通知 │   │结果通知 │   │结果通知 │            │
│        │(同意/  │   │(同意/  │   │(同意/  │            │
│        │ 拒绝)  │   │ 拒绝)  │   │ 拒绝)  │            │
│        └─────────┘   └─────────┘   └─────────┘            │
│                                                             │
│  升级审批：财务经理→分管领导→院长（根据金额）             │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 5.4 学习和反馈机制

```python
# 学习反馈机制
class LearningFeedbackSystem:
    """
    AI模型学习和反馈机制
    """
    
    def collect_feedback(self, expense_id, feedback):
        """收集人工反馈"""
        feedback_record = {
            'expense_id': expense_id,
            'ai_prediction': feedback.ai_prediction,
            'human_decision': feedback.human_decision,
            'corrections': feedback.corrections,
            'timestamp': datetime.now()
        }
        
        # 存储反馈数据
        self.feedback_db.save(feedback_record)
        
        # 更新实时学习队列
        self.learning_queue.add(feedback_record)
    
    def online_learning(self):
        """在线学习更新"""
        # 获取近期反馈数据
        recent_feedback = self.learning_queue.get_batch(size=100)
        
        # 分析反馈模式
        error_analysis = self.analyze_errors(recent_feedback)
        
        # 针对性模型调整
        if error_analysis['ocr_errors'] > 0.1:
            # OCR模型微调
            self.fine_tune_ocr_model(recent_feedback)
        
        if error_analysis['classification_errors'] > 0.05:
            # 分类模型微调
            self.fine_tune_classifier(recent_feedback)
        
        if error_analysis['anomaly_errors'] > 0.1:
            # 异常检测模型调整阈值
            self.adjust_anomaly_thresholds(recent_feedback)
    
    def periodic_retraining(self):
        """定期重训练"""
        # 每月全量数据重训练
        training_data = self.feedback_db.get_all()
        
        # 模型重训练
        new_ocr_model = self.train_ocr_model(training_data)
        new_classifier = self.train_classifier(training_data)
        new_anomaly_detector = self.train_anomaly_detector(training_data)
        
        # A/B测试
        self.deploy_ab_test({
            'ocr': new_ocr_model,
            'classifier': new_classifier,
            'anomaly': new_anomaly_detector
        })
    
    def analyze_feedback_patterns(self):
        """分析反馈模式，优化规则"""
        # 统计高频问题
        common_issues = self.feedback_db.get_common_issues()
        
        # 生成优化建议
        suggestions = []
        for issue in common_issues:
            if issue.type == 'false_positive':
                suggestions.append({
                    'type': 'rule_adjustment',
                    'message': f'规则"{issue.rule}"误报率过高，建议调整阈值'
                })
            elif issue.type == 'missed_anomaly':
                suggestions.append({
                    'type': 'model_enhancement',
                    'message': f'新增异常类型"{issue.anomaly_type}"检测'
                })
        
        return suggestions
```

---

## 六、AI模型训练和优化

### 6.1 训练数据来源

```
┌─────────────────────────────────────────────────────────────┐
│  训练数据来源                                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 历史报销数据                                            │
│     ├── 已审核通过的报销单（正样本）                        │
│     ├── 被拒绝的报销单（负样本）                            │
│     └── 标注的异常报销单                                    │
│     预估数据量: 10万+条历史记录                             │
│                                                             │
│  2. 票据图像数据                                            │
│     ├── 扫描/拍摄的票据图片                                 │
│     ├── 不同质量等级的票据（清晰/模糊/破损）               │
│     └── 不同类型票据样本                                    │
│     预估数据量: 50万+张票据图片                             │
│                                                             │
│  3. 外部公开数据集                                          │
│     ├── 增值税发票数据集                                    │
│     ├── 票据识别竞赛数据集                                  │
│     └── 学术研究机构公开数据                                │
│                                                             │
│  4. 合成数据                                                │
│     ├── 票据模板生成                                        │
│     ├── 数据增强（旋转、缩放、模糊）                        │
│     └── 对抗样本生成                                        │
│                                                             │
│  5. 人工标注数据                                            │
│     ├── 专业标注团队标注                                    │
│     ├── 众包标注                                            │
│     └── 审核员反馈数据                                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 6.2 数据标注规范

```yaml
# 数据标注规范
标注规范:
  OCR标注:
    字段级别: 文本框+文字内容
    质量等级: 清晰/一般/模糊/无法识别
    票据类型: 增值税专票/普票/火车票/机票等
    
  异常标注:
    异常类型: 
      - 重复报销
      - 虚假发票
      - 金额异常
      - 时间异常
      - 关联异常
    异常等级: 高/中/低
    置信度: 0-1
    
  分类标注:
    费用类别: 差旅/招待/办公/会议等
    项目归属: 具体项目ID
    标注一致性: 多人交叉验证
```

### 6.3 模型更新机制

```
┌─────────────────────────────────────────────────────────────┐
│  模型更新机制                                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 更新触发条件                                            │
│     ├── 定时更新：每月一次全量更新                          │
│     ├── 反馈驱动：积累1000条反馈后更新                      │
│     ├── 性能下降：准确率下降>2%时触发                       │
│     └── 新需求：新增票据类型或规则时                        │
│                                                             │
│  2. 更新流程                                                │
│     ┌─────────┐    ┌─────────┐    ┌─────────┐              │
│     │数据收集 │───▶│模型训练 │───▶│效果验证 │              │
│     └─────────┘    └─────────┘    └────┬────┘              │
│                                         │                   │
│                    ┌────────────────────┘                   │
│                    ▼                                        │
│              ┌─────────┐    ┌─────────┐    ┌─────────┐     │
│              │A/B测试  │───▶│灰度发布 │───▶│全量发布 │     │
│              └─────────┘    └─────────┘    └─────────┘     │
│                                                             │
│  3. 版本管理                                                │
│     ├── 模型版本号：主版本.次版本.修订号                    │
│     ├── 版本记录：训练数据、参数、效果                      │
│     └── 回滚机制：新版本效果不佳可快速回滚                  │
│                                                             │
│  4. 监控告警                                                │
│     ├── 模型性能监控                                        │
│     ├── 预测分布监控                                        │
│     └── 异常告警                                            │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### 6.4 效果评估指标

| 模块 | 评估指标 | 目标值 | 说明 |
|-----|---------|--------|------|
| **OCR识别** | 字段准确率 | ≥99% | 关键字段识别正确率 |
| | 召回率 | ≥98% | 字段检出率 |
| | F1-Score | ≥0.985 | 综合评估 |
| | 处理速度 | ≤2秒/张 | 单张票据处理时间 |
| **费用分类** | 分类准确率 | ≥95% | 自动分类正确率 |
| | Top-3准确率 | ≥98% | 前三推荐包含正确类别 |
| **异常检测** | 精确率 | ≥85% | 检测出的异常中真正异常的比例 |
| | 召回率 | ≥90% | 真正异常被检测出的比例 |
| | F1-Score | ≥0.87 | 综合评估 |
| | 误报率 | ≤5% | 正常报销被误判为异常的比例 |
| **规则校验** | 准确率 | ≥99.5% | 规则执行正确率 |
| | 覆盖率 | 100% | 所有规则都被执行 |
| **整体系统** | 自动通过率 | ≥70% | 无需人工审核直接通过的比例 |
| | 人工复核准确率 | ≥95% | AI辅助后人工审核准确率 |
| | 平均处理时间 | ≤5分钟 | 单张报销单平均处理时间 |
| | 用户满意度 | ≥4.5/5 | 报销人满意度评分 |

### 6.5 持续优化策略

```
┌─────────────────────────────────────────────────────────────┐
│  持续优化策略                                                │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  1. 数据驱动优化                                            │
│     ├── 定期分析错误案例                                    │
│     ├── 针对性补充训练数据                                  │
│     └── 数据质量持续改进                                    │
│                                                             │
│  2. 模型优化                                                │
│     ├── 跟踪最新研究成果                                    │
│     ├── 尝试新的模型架构                                    │
│     └── 模型压缩和加速                                      │
│                                                             │
│  3. 规则优化                                                │
│     ├── 基于反馈调整规则阈值                                │
│     ├── 新增规则覆盖新场景                                  │
│     └── 废弃无效规则                                        │
│                                                             │
│  4. 用户体验优化                                            │
│     ├── 界面交互改进                                        │
│     ├── 审核流程简化                                        │
│     └── 智能提示优化                                        │
│                                                             │
│  5. 性能优化                                                │
│     ├── 识别速度提升                                        │
│     ├── 并发处理能力提升                                    │
│     └── 资源利用率优化                                      │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 七、技术实现建议

### 7.1 推荐技术栈

| 模块 | 推荐技术 | 备选方案 |
|-----|---------|---------|
| OCR识别 | PaddleOCR + 自研模型 | Tesseract + 商业API |
| 深度学习框架 | PyTorch | TensorFlow |
| 规则引擎 | Drools | Easy Rules |
| 机器学习 | scikit-learn + XGBoost | LightGBM |
| NLP处理 | BERT-Chinese | ERNIE |
| 图数据库 | Neo4j | JanusGraph |
| 向量检索 | Milvus | Faiss |
| 模型服务 | Triton Inference Server | TorchServe |

### 7.2 部署架构建议

```
┌────────────────────────────────────────────────────────────────┐
│                    AI服务部署架构                               │
├────────────────────────────────────────────────────────────────┤
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    负载均衡层                            │  │
│  │                    (Nginx/HAProxy)                       │  │
│  └─────────────────────────────────────────────────────────┘  │
│                              │                                 │
│              ┌───────────────┼───────────────┐                 │
│              ▼               ▼               ▼                 │
│  ┌─────────────────┐ ┌─────────────┐ ┌─────────────────┐      │
│  │  OCR服务集群    │ │ 规则引擎集群 │ │ 异常检测集群    │      │
│  │  (GPU服务器)    │ │ (CPU服务器)  │ │ (GPU/CPU混合)   │      │
│  │                 │ │             │ │                 │      │
│  │ • 票据识别服务  │ │ • 规则执行  │ │ • 异常检测服务  │      │
│  │ • 文字识别服务  │ │ • 规则管理  │ │ • 模型推理服务  │      │
│  │ • 图像预处理    │ │             │ │                 │      │
│  └─────────────────┘ └─────────────┘ └─────────────────┘      │
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    数据存储层                            │  │
│  │  • MySQL/PostgreSQL (业务数据)                          │  │
│  │  • MongoDB (非结构化数据)                               │  │
│  │  • Redis (缓存)                                         │  │
│  │  • MinIO/OSS (文件存储)                                 │  │
│  │  • Elasticsearch (检索)                                 │  │
│  └─────────────────────────────────────────────────────────┘  │
│                                                                │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │                    模型管理                              │  │
│  │  • MLflow / Kubeflow                                    │  │
│  │  • 模型版本控制                                         │  │
│  │  • A/B测试支持                                          │  │
│  └─────────────────────────────────────────────────────────┘  │
│                                                                │
└────────────────────────────────────────────────────────────────┘
```

---

## 八、总结

本设计文档详细阐述了市政设计院AI审核报销单系统的核心功能模块，包括：

1. **OCR票据识别模块**：支持多种发票类型，采用多模型融合策略，准确率目标≥99%
2. **规则引擎设计**：灵活的规则配置体系，覆盖报销标准、预算控制、合规性校验
3. **异常检测功能**：多维度异常检测，结合规则和机器学习，精准识别风险
4. **智能辅助功能**：自动分类、项目推荐、缺失提醒、智能填充、意见生成
5. **人机协同工作流**：AI初审+人工复核+争议处理+持续学习
6. **模型训练优化**：完整的数据 pipeline、版本管理、效果评估体系

该系统设计充分考虑了市政设计院的业务特点，兼顾审核效率与风险控制，为后续系统开发提供了详细的技术指导。

---

*文档版本: v1.0*
*编制日期: 2024年*
