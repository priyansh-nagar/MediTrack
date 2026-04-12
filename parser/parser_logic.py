"""
MediTrack PDF Parser
Uses pdfplumber for digital PDFs, falls back to pytesseract for scanned images.
"""

import re
import io
from datetime import date
from typing import Optional

try:
    import pdfplumber
    PDFPLUMBER_AVAILABLE = True
except ImportError:
    PDFPLUMBER_AVAILABLE = False

try:
    import pytesseract
    from PIL import Image
    TESSERACT_AVAILABLE = True
except ImportError:
    TESSERACT_AVAILABLE = False


# ─── Lab detection ───────────────────────────────────────────────────────────

def detect_lab_name(text: str) -> str:
    lower = text.lower()
    if "dr lal" in lower or "lalpathlab" in lower:
        return "Dr Lal PathLabs"
    if "srl" in lower:
        return "SRL Diagnostics"
    if "metropolis" in lower:
        return "Metropolis"
    if "thyrocare" in lower:
        return "Thyrocare"
    if "apollo" in lower:
        return "Apollo Diagnostics"
    if "max" in lower:
        return "Max Lab"
    if "fortis" in lower:
        return "Fortis Labs"
    return "Generic Lab"


# ─── Category detection ───────────────────────────────────────────────────────

def detect_category(test_name: str) -> str:
    name = test_name.lower()
    if any(k in name for k in ["hba1c", "glucose", "insulin", "glycated"]):
        return "diabetes"
    if any(k in name for k in ["tsh", "thyroid", " t3", " t4"]):
        return "thyroid"
    if any(k in name for k in ["hemoglobin", "wbc", "rbc", "platelet", "hematocrit", "mcv", "mch"]):
        return "cbc"
    if any(k in name for k in ["creatinine", "urea", "bun", "uric acid", "egfr"]):
        return "kidney"
    if any(k in name for k in ["sgot", "sgpt", "bilirubin", "alkaline", "alp", "alt", "ast", "albumin"]):
        return "liver"
    if any(k in name for k in ["cholesterol", "triglyceride", "ldl", "hdl", "vldl"]):
        return "liver"
    if any(k in name for k in ["vitamin", "ferritin", "iron", "calcium", "sodium", "potassium", "magnesium"]):
        return "vitamins"
    return "other"


# ─── Reference ranges (common Indian lab values) ─────────────────────────────

TEST_DEFINITIONS = [
    {"name": "Hemoglobin", "unit": "g/dL", "ref_min": 13.0, "ref_max": 17.0, "patterns": [r"hemoglobin[\s:]+(\d+\.?\d*)"]},
    {"name": "WBC", "unit": "10³/µL", "ref_min": 4.0, "ref_max": 11.0, "patterns": [r"wbc[\s:]+(\d+\.?\d*)", r"white blood cell[\s:]+(\d+\.?\d*)", r"total leucocyte[\s:]+(\d+\.?\d*)"]},
    {"name": "RBC", "unit": "10⁶/µL", "ref_min": 4.5, "ref_max": 5.5, "patterns": [r"rbc[\s:]+(\d+\.?\d*)", r"red blood cell[\s:]+(\d+\.?\d*)"]},
    {"name": "Platelets", "unit": "10³/µL", "ref_min": 150, "ref_max": 400, "patterns": [r"platelet[\s:]+(\d+\.?\d*)", r"\bplt[\s:]+(\d+\.?\d*)"]},
    {"name": "HbA1c", "unit": "%", "ref_min": 4.0, "ref_max": 5.6, "patterns": [r"hba1c[\s:]+(\d+\.?\d*)", r"glycated hemoglobin[\s:]+(\d+\.?\d*)"]},
    {"name": "Fasting Glucose", "unit": "mg/dL", "ref_min": 70, "ref_max": 99, "patterns": [r"fasting glucose[\s:]+(\d+\.?\d*)", r"blood glucose[\s:]+(\d+\.?\d*)", r"\bfbs[\s:]+(\d+\.?\d*)"]},
    {"name": "TSH", "unit": "mIU/L", "ref_min": 0.4, "ref_max": 4.0, "patterns": [r"\btsh[\s:]+(\d+\.?\d*)", r"thyroid stimulating[\s:]+(\d+\.?\d*)"]},
    {"name": "T3", "unit": "ng/dL", "ref_min": 60, "ref_max": 200, "patterns": [r"\bt3[\s:]+(\d+\.?\d*)", r"triiodothyronine[\s:]+(\d+\.?\d*)"]},
    {"name": "T4", "unit": "µg/dL", "ref_min": 4.5, "ref_max": 12.5, "patterns": [r"\bt4[\s:]+(\d+\.?\d*)", r"thyroxine[\s:]+(\d+\.?\d*)"]},
    {"name": "Creatinine", "unit": "mg/dL", "ref_min": 0.7, "ref_max": 1.3, "patterns": [r"creatinine[\s:]+(\d+\.?\d*)"]},
    {"name": "Urea", "unit": "mg/dL", "ref_min": 15, "ref_max": 40, "patterns": [r"\burea[\s:]+(\d+\.?\d*)", r"\bbun[\s:]+(\d+\.?\d*)"]},
    {"name": "SGOT", "unit": "U/L", "ref_min": 10, "ref_max": 40, "patterns": [r"sgot[\s:]+(\d+\.?\d*)", r"\bast[\s:]+(\d+\.?\d*)"]},
    {"name": "SGPT", "unit": "U/L", "ref_min": 7, "ref_max": 56, "patterns": [r"sgpt[\s:]+(\d+\.?\d*)", r"\balt[\s:]+(\d+\.?\d*)"]},
    {"name": "Bilirubin Total", "unit": "mg/dL", "ref_min": 0.2, "ref_max": 1.2, "patterns": [r"total bilirubin[\s:]+(\d+\.?\d*)", r"bilirubin[\s:]+(\d+\.?\d*)"]},
    {"name": "Total Cholesterol", "unit": "mg/dL", "ref_min": 0, "ref_max": 200, "patterns": [r"total cholesterol[\s:]+(\d+\.?\d*)", r"cholesterol[\s:]+(\d+\.?\d*)"]},
    {"name": "Triglycerides", "unit": "mg/dL", "ref_min": 0, "ref_max": 150, "patterns": [r"triglyceride[\s:]+(\d+\.?\d*)"]},
    {"name": "Vitamin D", "unit": "ng/mL", "ref_min": 30, "ref_max": 100, "patterns": [r"vitamin d[\s:]+(\d+\.?\d*)", r"25-hydroxyvitamin[\s:]+(\d+\.?\d*)"]},
    {"name": "Vitamin B12", "unit": "pg/mL", "ref_min": 200, "ref_max": 900, "patterns": [r"vitamin b12[\s:]+(\d+\.?\d*)", r"\bb12[\s:]+(\d+\.?\d*)", r"cobalamin[\s:]+(\d+\.?\d*)"]},
    {"name": "Ferritin", "unit": "ng/mL", "ref_min": 12, "ref_max": 300, "patterns": [r"ferritin[\s:]+(\d+\.?\d*)"]},
    {"name": "Calcium", "unit": "mg/dL", "ref_min": 8.5, "ref_max": 10.5, "patterns": [r"calcium[\s:]+(\d+\.?\d*)"]},
    {"name": "Sodium", "unit": "mEq/L", "ref_min": 136, "ref_max": 145, "patterns": [r"sodium[\s:]+(\d+\.?\d*)"]},
    {"name": "Potassium", "unit": "mEq/L", "ref_min": 3.5, "ref_max": 5.0, "patterns": [r"potassium[\s:]+(\d+\.?\d*)"]},
]


def parse_text_to_results(text: str, report_date: str) -> list[dict]:
    results = []
    text_lower = text.lower()

    for test_def in TEST_DEFINITIONS:
        for pattern in test_def["patterns"]:
            match = re.search(pattern, text_lower)
            if match:
                try:
                    value = float(match.group(1))
                    ref_min = test_def.get("ref_min")
                    ref_max = test_def.get("ref_max")
                    is_abnormal = (ref_min is not None and value < ref_min) or \
                                  (ref_max is not None and value > ref_max)
                    results.append({
                        "test_name": test_def["name"],
                        "test_category": detect_category(test_def["name"]),
                        "value": value,
                        "unit": test_def["unit"],
                        "reference_min": ref_min,
                        "reference_max": ref_max,
                        "is_abnormal": is_abnormal,
                        "report_date": report_date,
                    })
                    break
                except (ValueError, IndexError):
                    continue

    return results


def extract_text_pdfplumber(file_obj: io.BytesIO) -> str:
    if not PDFPLUMBER_AVAILABLE:
        return ""
    try:
        all_text = []
        with pdfplumber.open(file_obj) as pdf:
            for page in pdf.pages:
                text = page.extract_text()
                if text:
                    all_text.append(text)
        return "\n".join(all_text)
    except Exception:
        return ""


def extract_text_ocr(file_obj: io.BytesIO) -> str:
    if not TESSERACT_AVAILABLE or not PDFPLUMBER_AVAILABLE:
        return ""
    try:
        all_text = []
        with pdfplumber.open(file_obj) as pdf:
            for page in pdf.pages:
                img = page.to_image(resolution=200)
                pil_img = img.original
                text = pytesseract.image_to_string(pil_img, lang="eng")
                if text:
                    all_text.append(text)
        return "\n".join(all_text)
    except Exception:
        return ""


def parse_pdf(file_obj: io.BytesIO, report_date: Optional[str] = None) -> dict:
    today = date.today().isoformat()
    effective_date = report_date or today

    # Try pdfplumber first
    file_obj.seek(0)
    text = extract_text_pdfplumber(file_obj)

    # Fall back to OCR if text is too short or garbled
    if len(text.strip()) < 50:
        file_obj.seek(0)
        text = extract_text_ocr(file_obj)

    lab_name = detect_lab_name(text)
    results = parse_text_to_results(text, effective_date)

    return {
        "lab_name": lab_name,
        "results": results,
    }
