#!/usr/bin/env python3

import json
import os
import sys
import time
import warnings
from pathlib import Path

os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
os.environ.setdefault("PADDLE_PDX_MODEL_SOURCE", "bos")

try:
    from requests import RequestsDependencyWarning

    warnings.filterwarnings("ignore", category=RequestsDependencyWarning)
except Exception:
    pass

warnings.filterwarnings("ignore")

from paddleocr import PaddleOCR, __version__ as paddleocr_version


_OCR_INSTANCES = {}


def read_payload():
    raw = sys.stdin.read()
    if not raw.strip():
        raise ValueError("OCR runner did not receive any JSON payload from stdin.")
    return json.loads(raw)


def get_ocr_instance(lang, ocr_version):
    cache_key = (lang, ocr_version)
    if cache_key not in _OCR_INSTANCES:
        _OCR_INSTANCES[cache_key] = PaddleOCR(
            lang=lang,
            ocr_version=ocr_version,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
        )
    return _OCR_INSTANCES[cache_key]


def to_box(value):
    if hasattr(value, "tolist"):
        value = value.tolist()
    if not value:
        return []
    return [[int(point[0]), int(point[1])] for point in value]


def collect_lines(page, page_index, review_threshold):
    texts = [str(text).strip() for text in page.get("rec_texts", [])]
    scores = [float(score) for score in page.get("rec_scores", [])]
    polys = page.get("rec_polys") or page.get("dt_polys") or []

    lines = []
    for index, text in enumerate(texts):
        if not text:
            continue
        confidence = scores[index] if index < len(scores) else 0.0
        lines.append(
            {
                "pageIndex": page_index,
                "lineIndex": len(lines),
                "text": text,
                "confidence": round(confidence, 4),
                "lowConfidence": confidence < review_threshold,
                "box": to_box(polys[index]) if index < len(polys) else [],
            }
        )
    return lines


def run_ocr(file_path, lang, ocr_version, review_threshold):
    start = time.perf_counter()
    predictor = get_ocr_instance(lang, ocr_version)
    pages = predictor.predict(str(file_path))

    lines = []
    for page_index, page in enumerate(pages):
        lines.extend(collect_lines(page, page_index, review_threshold))

    confidences = [line["confidence"] for line in lines]
    average_confidence = round(sum(confidences) / len(confidences), 4) if confidences else 0.0
    review_reasons = []

    if not lines:
        review_reasons.append("未识别到有效文本")
    if average_confidence and average_confidence < review_threshold:
        review_reasons.append(f"OCR 平均置信度 {average_confidence:.2f} 低于阈值 {review_threshold:.2f}")

    low_confidence_count = sum(1 for line in lines if line["lowConfidence"])
    if low_confidence_count:
        review_reasons.append(f"存在 {low_confidence_count} 行低置信度文本")

    elapsed_ms = int((time.perf_counter() - start) * 1000)
    return {
        "provider": "paddleocr",
        "providerVersion": paddleocr_version,
        "ocrVersion": ocr_version,
        "lang": lang,
        "pageCount": len(pages),
        "lineCount": len(lines),
        "confidence": average_confidence,
        "fullText": "\n".join(line["text"] for line in lines),
        "lines": lines,
        "requiresReview": bool(review_reasons),
        "reviewReasons": review_reasons,
        "processingTimeMs": elapsed_ms,
    }


def main():
    payload = read_payload()
    file_path = Path(payload.get("filePath", "")).expanduser().resolve()
    if not file_path.exists():
        raise FileNotFoundError(f"OCR input file does not exist: {file_path}")

    lang = payload.get("lang") or os.environ.get("OCR_LANG", "ch")
    ocr_version = payload.get("ocrVersion") or os.environ.get("OCR_VERSION", "PP-OCRv4")
    review_threshold = float(payload.get("reviewThreshold") or os.environ.get("OCR_REVIEW_THRESHOLD", "0.8"))

    result = run_ocr(file_path, lang, ocr_version, review_threshold)
    result["inputPath"] = str(file_path)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        error = {
            "provider": "paddleocr",
            "error": str(exc),
            "type": exc.__class__.__name__,
        }
        print(json.dumps(error, ensure_ascii=False))
        sys.exit(1)
