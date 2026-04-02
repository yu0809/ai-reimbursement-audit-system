import { createHash, randomUUID } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { config } from '../config.js';
import { HttpError, ensure } from '../lib/http.js';
import { nowIso, roundCurrency, stringifyJson } from '../lib/utils.js';
import { one, run } from '../db/database.js';
import { getInvoiceById, listInvoices } from './reference-service.js';
import { writeAuditLog, writeChangeHistory } from './audit-service.js';
import { encryptField } from '../lib/field-crypto.js';
import { hasOcrDocument, runDocumentOcr } from './ocr-service.js';

function uniqueStrings(values) {
  return [...new Set(values.filter(Boolean).map((value) => String(value).trim()).filter(Boolean))];
}

function normalizeOcrText(rawText) {
  return String(rawText ?? '')
    .replace(/\r/g, '')
    .replace(/[：﹕]/g, ':')
    .replace(/\t/g, ' ')
    .replace(/[　]/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .trim();
}

function splitOcrLines(rawText) {
  return normalizeOcrText(rawText)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function normalizeDate(value) {
  if (!value) {
    return null;
  }
  const match = String(value).match(/(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})/);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function normalizeAmount(value) {
  if (value == null) {
    return null;
  }
  const matched = String(value).replace(/[,￥¥]/g, '').match(/-?\d+(?:\.\d{1,2})?/);
  return matched ? roundCurrency(Number(matched[0])) : null;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractLineValue(lines, labels, pattern = /(.+)/) {
  for (const line of lines) {
    for (const label of labels) {
      const regex = new RegExp(`${escapeRegExp(label)}\\s*:?\\s*${pattern.source}`, 'i');
      const match = line.match(regex);
      if (match?.[1]) {
        return match[1].trim();
      }
    }
  }
  return null;
}

function extractValue(rawText, patterns) {
  for (const pattern of patterns) {
    const match = rawText.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return null;
}

function detectInvoiceType(rawText) {
  const matchedType = [
    '增值税专用发票',
    '增值税普通发票',
    '电子普通发票',
    '火车票',
    '机票行程单',
    '住宿发票',
    '出租车票',
    '定额发票',
    '过路费发票',
    '停车费发票',
    '餐饮发票'
  ].find((candidate) => rawText.includes(candidate));
  return matchedType ?? '增值税普通发票';
}

function parseInvoiceText(rawText) {
  const normalizedText = normalizeOcrText(rawText);
  const lines = splitOcrLines(normalizedText);

  const invoiceNumber = extractLineValue(lines, ['发票号码', '票据号码', '号码'], /([A-Za-z0-9]{6,20})/) ??
    extractValue(normalizedText, [/(?:发票号码|票据号码|号码)\s*:?\s*([A-Za-z0-9]{6,20})/i]);
  const invoiceCode = extractLineValue(lines, ['发票代码', '票据代码', '代码'], /([A-Za-z0-9]{6,20})/) ??
    extractValue(normalizedText, [/(?:发票代码|票据代码|代码)\s*:?\s*([A-Za-z0-9]{6,20})/i]);
  const invoiceDate = normalizeDate(
    extractLineValue(lines, ['开票日期', '出票日期', '日期'], /(\d{4}[年\-/.]\d{1,2}[月\-/.]\d{1,2}日?)/) ??
      extractValue(normalizedText, [/(?:开票日期|出票日期|日期)\s*:?\s*(\d{4}[年\-/.]\d{1,2}[月\-/.]\d{1,2}日?)/])
  );
  const totalAmount = normalizeAmount(
    extractLineValue(lines, ['价税合计', '金额合计', '小写', '金额'], /([￥¥]?\s*-?\d+(?:\.\d{1,2})?)/) ??
      extractValue(normalizedText, [/(?:价税合计|金额合计|小写|金额)\s*:?\s*([￥¥]?\s*-?\d+(?:\.\d{1,2})?)/])
  );
  const taxAmount = normalizeAmount(
    extractLineValue(lines, ['税额'], /([￥¥]?\s*-?\d+(?:\.\d{1,2})?)/) ??
      extractValue(normalizedText, [/(?:税额)\s*:?\s*([￥¥]?\s*-?\d+(?:\.\d{1,2})?)/])
  );
  const sellerName = extractLineValue(lines, ['销售方名称', '销方名称']) ??
    extractValue(normalizedText, [/(?:销售方名称|销方名称)\s*:?\s*([^\n]+)/]);
  const purchaserName = extractLineValue(lines, ['购买方名称', '购方名称']) ??
    extractValue(normalizedText, [/(?:购买方名称|购方名称)\s*:?\s*([^\n]+)/]);
  const sellerTaxNo = extractLineValue(
    lines,
    ['销售方税号', '销方税号', '销售方纳税人识别号', '销方纳税人识别号'],
    /([A-Za-z0-9]{10,25})/
  ) ?? extractValue(normalizedText, [/(?:销售方税号|销方税号|销售方纳税人识别号|销方纳税人识别号)\s*:?\s*([A-Za-z0-9]{10,25})/i]);
  const purchaserTaxNo = extractLineValue(
    lines,
    ['购买方税号', '购方税号', '购买方纳税人识别号', '购方纳税人识别号'],
    /([A-Za-z0-9]{10,25})/
  ) ?? extractValue(normalizedText, [/(?:购买方税号|购方税号|购买方纳税人识别号|购方纳税人识别号)\s*:?\s*([A-Za-z0-9]{10,25})/i]);
  const checkCode = extractLineValue(lines, ['校验码'], /([A-Za-z0-9]{6,30})/) ??
    extractValue(normalizedText, [/(?:校验码)\s*:?\s*([A-Za-z0-9]{6,30})/i]);

  return {
    invoiceCode,
    invoiceNumber,
    invoiceType: detectInvoiceType(normalizedText),
    invoiceDate,
    totalAmount,
    amountWithoutTax: totalAmount != null && taxAmount != null ? roundCurrency(totalAmount - taxAmount) : null,
    taxAmount,
    checkCode,
    sellerName,
    sellerTaxNo,
    purchaserName,
    purchaserTaxNo,
    rawText: normalizedText
  };
}

function buildInlineLines(rawText) {
  return splitOcrLines(rawText).map((text, index) => ({
    pageIndex: 0,
    lineIndex: index,
    text,
    confidence: 1,
    lowConfidence: false,
    box: []
  }));
}

function buildFieldReviewReasons(parsed) {
  return [
    !parsed.invoiceNumber && '未识别出发票号码',
    !parsed.invoiceDate && '未识别出开票日期',
    parsed.totalAmount == null && '未识别出价税合计',
    !parsed.sellerName && '未识别出销售方名称'
  ];
}

function buildOcrAnalysis(payload, persistedFilePath = null) {
  const manualText = normalizeOcrText(payload.rawText);
  let documentResult = null;
  let degradationReason = null;

  if (persistedFilePath || hasOcrDocument(payload)) {
    try {
      documentResult = runDocumentOcr(payload, { persistedFilePath });
    } catch (error) {
      degradationReason = error.message;
      if (!manualText && !(payload.invoice || payload.invoiceNumber)) {
        throw error;
      }
    }
  }

  const combinedText = uniqueStrings([documentResult?.fullText, manualText]).join('\n');
  ensure(combinedText || payload.invoice || payload.invoiceNumber, 400, 'OCR_SOURCE_REQUIRED', '请提供 OCR 文本、票据文件或发票字段');

  const parsed = combinedText ? parseInvoiceText(combinedText) : {};
  const reviewReasons = uniqueStrings([
    ...(documentResult?.reviewReasons ?? []),
    ...buildFieldReviewReasons(parsed),
    degradationReason && `文件 OCR 执行失败，已回退到手工文本或手工录入: ${degradationReason}`
  ]);

  return {
    parsed,
    provider: documentResult?.provider ?? 'text-parser',
    providerVersion: documentResult?.providerVersion ?? null,
    source: documentResult && manualText ? 'file-document+manual-text' : documentResult ? 'file-document' : 'manual-text',
    fullText: combinedText,
    lines: documentResult?.lines ?? buildInlineLines(manualText),
    confidence: documentResult?.confidence ?? (manualText ? 1 : 0),
    pageCount: documentResult?.pageCount ?? (manualText ? 1 : 0),
    processingTimeMs: documentResult?.processingTimeMs ?? 0,
    requiresReview: Boolean(documentResult?.requiresReview || reviewReasons.length),
    reviewReasons
  };
}

function extractInvoiceOverrides(payload) {
  const source = payload.invoice ?? payload;
  const overrides = {};
  for (const key of [
    'invoiceCode',
    'invoiceNumber',
    'invoiceType',
    'invoiceDate',
    'totalAmount',
    'amountWithoutTax',
    'taxAmount',
    'checkCode',
    'purchaserName',
    'purchaserTaxNo',
    'sellerName',
    'sellerTaxNo'
  ]) {
    if (source[key] != null && source[key] !== '') {
      overrides[key] = source[key];
    }
  }
  return overrides;
}

function saveUploadedFile(actor, payload) {
  if (!payload.contentBase64) {
    return null;
  }
  const buffer = Buffer.from(payload.contentBase64, 'base64');
  const extension = extname(payload.originalName ?? '') || '.bin';
  const objectKey = `${Date.now()}-${randomUUID()}${extension}`;
  const filePath = join(config.uploadsDir, objectKey);
  writeFileSync(filePath, buffer);
  const md5 = createHash('md5').update(buffer).digest('hex');

  const insert = run(
    `
      INSERT INTO file_record (
        file_name, original_name, file_type, file_size, file_url, object_key, md5, uploader_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      objectKey,
      payload.originalName ?? objectKey,
      payload.mimeType ?? 'application/octet-stream',
      buffer.byteLength,
      `/uploads/${objectKey}`,
      objectKey,
      md5,
      actor.id
    ]
  );

  return {
    id: Number(insert.lastInsertRowid),
    filePath,
    fileUrl: `/uploads/${objectKey}`
  };
}

function cleanupUploadedFile(file) {
  if (!file) {
    return;
  }
  run('DELETE FROM file_record WHERE id = ?', [file.id]);
  if (existsSync(file.filePath)) {
    rmSync(file.filePath, { force: true });
  }
}

function performMockVerification(invoice) {
  const date = new Date(invoice.invoiceDate);
  const tooOld = Number.isNaN(date.valueOf()) || (Date.now() - date.valueOf()) / (1000 * 60 * 60 * 24) > 365;
  const basicValid =
    Boolean(invoice.invoiceNumber) &&
    Boolean(invoice.invoiceType) &&
    Boolean(invoice.invoiceDate) &&
    roundCurrency(invoice.totalAmount) > 0 &&
    Boolean(invoice.sellerName);

  if (!basicValid || tooOld) {
    return {
      verifyStatus: 4,
      verifyResult: {
        result: '验真失败',
        channel: 'mock',
        reason: tooOld ? '发票日期超过模拟查验窗口' : '核心要素缺失'
      }
    };
  }

  return {
    verifyStatus: 2,
    verifyResult: {
      result: '真票',
      channel: 'mock',
      checkedAt: nowIso()
    }
  };
}

function normalizeInvoice(payload) {
  ensure(payload.invoiceNumber, 400, 'INVOICE_NUMBER_REQUIRED', '发票号码不能为空');
  ensure(payload.invoiceType, 400, 'INVOICE_TYPE_REQUIRED', '发票类型不能为空');
  ensure(payload.invoiceDate, 400, 'INVOICE_DATE_REQUIRED', '开票日期不能为空');
  ensure(payload.totalAmount != null, 400, 'INVOICE_AMOUNT_REQUIRED', '发票金额不能为空');

  const totalAmount = roundCurrency(payload.totalAmount);
  const taxAmount = roundCurrency(payload.taxAmount ?? 0);
  const amountWithoutTax = payload.amountWithoutTax != null
    ? roundCurrency(payload.amountWithoutTax)
    : roundCurrency(Math.max(0, totalAmount - taxAmount));

  return {
    invoiceCode: payload.invoiceCode ?? null,
    invoiceNumber: payload.invoiceNumber,
    invoiceType: payload.invoiceType,
    invoiceDate: payload.invoiceDate,
    totalAmount,
    amountWithoutTax,
    taxAmount,
    checkCode: payload.checkCode ?? null,
    purchaserName: payload.purchaserName ?? config.organizationName,
    purchaserTaxNo: payload.purchaserTaxNo ?? config.organizationTaxNo,
    sellerName: payload.sellerName ?? '待补充销方名称',
    sellerTaxNo: payload.sellerTaxNo ?? null,
    rawText: payload.rawText ?? null
  };
}

export function ocrInvoice(payload) {
  ensure(payload.rawText || hasOcrDocument(payload), 400, 'OCR_SOURCE_REQUIRED', '请提供 OCR 文本或票据文件');
  const analysis = buildOcrAnalysis(payload);
  return {
    parsed: analysis.parsed,
    confidence: analysis.confidence,
    source: analysis.source,
    provider: analysis.provider,
    providerVersion: analysis.providerVersion,
    fullText: analysis.fullText,
    lines: analysis.lines,
    pageCount: analysis.pageCount,
    processingTimeMs: analysis.processingTimeMs,
    requiresReview: analysis.requiresReview,
    reviewReasons: analysis.reviewReasons
  };
}

export function createInvoice(payload, actor, context) {
  const file = saveUploadedFile(actor, payload);
  try {
    const analysis = buildOcrAnalysis(payload, file?.filePath ?? null);
    const candidate = {
      ...analysis.parsed,
      ...extractInvoiceOverrides(payload),
      rawText: analysis.fullText || payload.rawText || null
    };
    const normalized = normalizeInvoice(candidate);
    const verification = performMockVerification(normalized);

    const existing = one(
      `
        SELECT id
        FROM invoice
        WHERE COALESCE(invoice_code, '') = COALESCE(?, '') AND invoice_number = ?
      `,
      [normalized.invoiceCode, normalized.invoiceNumber]
    );
    ensure(!existing, 409, 'INVOICE_EXISTS', '发票已存在于发票池中');

    const insert = run(
      `
        INSERT INTO invoice (
          invoice_code, invoice_number, invoice_type, invoice_date, total_amount,
          amount_without_tax, tax_amount, check_code, purchaser_name, purchaser_tax_no,
          seller_name, seller_tax_no, image_url, ocr_result, verify_status, verify_time,
          verify_result, duplicate_check_status, upload_user_id, file_record_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        normalized.invoiceCode,
        normalized.invoiceNumber,
        normalized.invoiceType,
        normalized.invoiceDate,
        normalized.totalAmount,
        normalized.amountWithoutTax,
        normalized.taxAmount,
        normalized.checkCode,
        normalized.purchaserName,
        encryptField(normalized.purchaserTaxNo),
        normalized.sellerName,
        encryptField(normalized.sellerTaxNo),
        file?.fileUrl ?? null,
        stringifyJson({
          provider: analysis.provider,
          providerVersion: analysis.providerVersion,
          source: analysis.source,
          confidence: analysis.confidence,
          pageCount: analysis.pageCount,
          processingTimeMs: analysis.processingTimeMs,
          requiresReview: analysis.requiresReview,
          reviewReasons: analysis.reviewReasons,
          fullText: analysis.fullText,
          lines: analysis.lines,
          parsedAt: nowIso()
        }),
        verification.verifyStatus,
        nowIso(),
        stringifyJson(verification.verifyResult),
        1,
        actor.id,
        file?.id ?? null
      ]
    );

    const invoiceId = Number(insert.lastInsertRowid);
    const invoice = getInvoiceById(invoiceId, actor);

    writeChangeHistory({
      tableName: 'invoice',
      recordId: invoiceId,
      changeType: 'INSERT',
      actor,
      before: {},
      after: invoice,
      reason: '上传发票'
    });
    writeAuditLog({
      actor,
      context,
      operationType: 'INVOICE_UPLOAD',
      operationDesc: '上传并识别发票',
      businessType: 'INVOICE',
      businessId: invoiceId,
      operationData: invoice
    });

    return invoice;
  } catch (error) {
    cleanupUploadedFile(file);
    throw error;
  }
}

export function verifyInvoice(invoiceId, actor, context) {
  const invoice = getInvoiceById(invoiceId, actor);
  ensure(invoice, 404, 'INVOICE_NOT_FOUND', '发票不存在');
  const result = performMockVerification(invoice);
  run(
    `
      UPDATE invoice
      SET verify_status = ?, verify_time = ?, verify_result = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
    [result.verifyStatus, nowIso(), stringifyJson(result.verifyResult), invoiceId]
  );

  const updated = getInvoiceById(invoiceId, actor);
  writeChangeHistory({
    tableName: 'invoice',
    recordId: invoiceId,
    changeType: 'UPDATE',
    actor,
    before: invoice,
    after: updated,
    reason: '发票验真'
  });
  writeAuditLog({
    actor,
    context,
    operationType: 'INVOICE_VERIFY',
    operationDesc: '执行发票验真',
    businessType: 'INVOICE',
    businessId: invoiceId,
    operationData: updated
  });
  return updated;
}

export function getInvoice(invoiceId, actor) {
  const invoice = getInvoiceById(invoiceId, actor);
  if (!invoice) {
    throw new HttpError(404, 'INVOICE_NOT_FOUND', '发票不存在');
  }
  return invoice;
}

export function getInvoicePool(actor) {
  return listInvoices(actor);
}
