"""
MediTrack PDF Parser
Uses pdfplumber for digital PDFs, falls back to pytesseract for scanned images.

Handles two common Indian lab report layouts:
  1. Inline:     TestName  VALUE  ref_min - ref_max
  2. Multi-line: TestName on one line, VALUE a few lines below

Also handles:
  - British spellings (haemoglobin, haematocrit)
  - Dot-abbreviations (W.B.C. → wbc, M.C.V. → mcv)
  - OCR noise / split tokens

Value disambiguation: skips numbers that are immediately followed by "- N"
(i.e., the lower bound of a reference range like "40 - 54").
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


# ─── Text normalisation ───────────────────────────────────────────────────────

def normalise_text(text: str) -> str:
    """
    Clean up OCR / pdfplumber output for pattern matching.
    - Strip internal dots from acronyms: W.B.C. → wbc, M.C.V. → mcv
    - British → American spellings
    - Collapse whitespace
    """
    t = text
    # Remove dots inside acronyms (single-char groups separated by dots)
    t = re.sub(r'(?<!\w)([A-Za-z])\.([A-Za-z])\.([A-Za-z])?\.?(?!\w)',
               lambda m: ''.join(filter(None, [m.group(1), m.group(2), m.group(3)])), t)
    # British → American
    for brit, amer in [
        ('Haemoglobin', 'Hemoglobin'), ('haemoglobin', 'hemoglobin'),
        ('Haematocrit', 'Hematocrit'), ('haematocrit', 'hematocrit'),
        ('Leucocyte',   'Leukocyte'),  ('leucocyte',   'leukocyte'),
        ('Colour',      'Color'),      ('colour',      'color'),
    ]:
        t = t.replace(brit, amer)
    t = t.replace('\xa0', ' ')
    t = re.sub(r'[ \t]+', ' ', t)
    return t


# ─── Lab detection ────────────────────────────────────────────────────────────

def detect_lab_name(text: str) -> str:
    lower = text.lower()
    if 'dr lal' in lower or 'lalpathlab' in lower:
        return 'Dr Lal PathLabs'
    if 'sterling accuris' in lower or 'sterling' in lower:
        return 'Sterling Accuris'
    if 'srl' in lower:
        return 'SRL Diagnostics'
    if 'metropolis' in lower:
        return 'Metropolis'
    if 'thyrocare' in lower:
        return 'Thyrocare'
    if 'apollo' in lower:
        return 'Apollo Diagnostics'
    if 'max' in lower:
        return 'Max Lab'
    if 'fortis' in lower:
        return 'Fortis Labs'
    if 'vijaya' in lower:
        return 'Vijaya Diagnostics'
    if 'narayana' in lower:
        return 'Narayana Health'
    return 'Lab Report'


# ─── Category detection ───────────────────────────────────────────────────────

def detect_category(test_name: str) -> str:
    name = test_name.lower()
    if any(k in name for k in ['hba1c', 'glucose', 'insulin', 'glycated']):
        return 'diabetes'
    if any(k in name for k in ['tsh', 'thyroid', 't3', 't4']):
        return 'thyroid'
    if any(k in name for k in ['hemoglobin', 'wbc', 'rbc', 'platelet', 'hematocrit',
                                 'mcv', 'mch', 'mchc', 'neutrophil', 'lymphocyte',
                                 'eosinophil', 'basophil', 'monocyte', 'esr']):
        return 'cbc'
    if any(k in name for k in ['creatinine', 'urea', 'bun', 'uric acid', 'egfr']):
        return 'kidney'
    if any(k in name for k in ['sgot', 'sgpt', 'bilirubin', 'alkaline', 'alp',
                                 'alt', 'ast', 'albumin', 'protein']):
        return 'liver'
    if any(k in name for k in ['cholesterol', 'triglyceride', 'ldl', 'hdl', 'vldl']):
        return 'lipids'
    if any(k in name for k in ['vitamin', 'ferritin', 'iron', 'calcium',
                                 'sodium', 'potassium', 'magnesium', 'zinc']):
        return 'vitamins'
    return 'other'


# ─── Test definitions ─────────────────────────────────────────────────────────

TEST_DEFINITIONS = [
    {
        'name': 'Hemoglobin', 'unit': 'g/dL',
        'ref_min': 12.0, 'ref_max': 17.5,
        'keywords': ['hemoglobin'],
        'exclude': ['a1c', 'glycat', 'hba1c', 'morphol', 'hematocrit'],
        'value_range': (3, 25),
    },
    {
        'name': 'HbA1c', 'unit': '%',
        'ref_min': 4.0, 'ref_max': 5.6,
        'keywords': ['hba1c', 'glycated hemoglobin', 'hemoglobin a1c'],
        'exclude': [],
        'value_range': (3, 20),
    },
    {
        'name': 'RBC', 'unit': 'million/cmm',
        'ref_min': 3.5, 'ref_max': 6.5,
        'keywords': ['rbc count', 'red blood cell count'],
        'exclude': [],
        'value_range': (1.5, 9),
    },
    {
        'name': 'WBC', 'unit': '/cmm',
        'ref_min': 4000, 'ref_max': 11000,
        'keywords': ['total wbc', 'wbc count', 'total leukocyte', 'total leucocyte',
                     'leukocyte count'],
        'exclude': [],
        'value_range': (500, 100000),
    },
    {
        'name': 'Platelets', 'unit': '/cmm',
        'ref_min': 150000, 'ref_max': 450000,
        'keywords': ['platelet count', 'plt count', 'thrombocyte'],
        'exclude': [],
        'value_range': (1000, 2000000),
    },
    {
        'name': 'Hematocrit', 'unit': '%',
        'ref_min': 36, 'ref_max': 52,
        'keywords': ['hematocrit', 'pcv', 'packed cell'],
        'exclude': ['urine'],
        'value_range': (10, 70),
    },
    {
        'name': 'MCV', 'unit': 'fL',
        'ref_min': 76, 'ref_max': 100,
        'keywords': ['mcv', 'mean corpuscular volume', 'mean cell volume'],
        'exclude': ['mchc'],
        'value_range': (50, 130),
    },
    {
        'name': 'MCH', 'unit': 'pg',
        'ref_min': 27, 'ref_max': 34,
        'keywords': ['mch', 'mean corpuscular hemoglobin', 'mean cell hemoglobin'],
        'exclude': ['mchc'],
        'value_range': (10, 50),
    },
    {
        'name': 'MCHC', 'unit': 'g/dL',
        'ref_min': 31.5, 'ref_max': 36.5,
        'keywords': ['mchc', 'mean corpuscular hemoglobin concentration'],
        'exclude': [],
        'value_range': (20, 42),
    },
    {
        'name': 'ESR', 'unit': 'mm/hr',
        'ref_min': 0, 'ref_max': 20,
        'keywords': ['esr', 'erythrocyte sedimentation'],
        'exclude': [],
        'value_range': (0, 150),
    },
    {
        'name': 'Neutrophils', 'unit': '%',
        'ref_min': 40, 'ref_max': 75,
        'keywords': ['neutrophil'],
        'exclude': [],
        'value_range': (0, 100),
    },
    {
        'name': 'Lymphocytes', 'unit': '%',
        'ref_min': 20, 'ref_max': 45,
        'keywords': ['lymphocyte'],
        'exclude': [],
        'value_range': (0, 100),
    },
    {
        'name': 'Eosinophils', 'unit': '%',
        'ref_min': 1, 'ref_max': 6,
        'keywords': ['eosinophil'],
        'exclude': [],
        'value_range': (0, 60),
    },
    {
        'name': 'Basophils', 'unit': '%',
        'ref_min': 0, 'ref_max': 1,
        'keywords': ['basophil'],
        'exclude': [],
        'value_range': (0, 10),
    },
    {
        'name': 'Monocytes', 'unit': '%',
        'ref_min': 2, 'ref_max': 8,
        'keywords': ['monocyte'],
        'exclude': [],
        'value_range': (0, 30),
    },
    {
        'name': 'Fasting Glucose', 'unit': 'mg/dL',
        'ref_min': 70, 'ref_max': 99,
        'keywords': ['fasting glucose', 'fasting blood sugar', 'fbs', 'fpg'],
        'exclude': [],
        'value_range': (20, 600),
    },
    {
        'name': 'Post-Prandial Glucose', 'unit': 'mg/dL',
        'ref_min': 70, 'ref_max': 140,
        'keywords': ['post prandial', 'ppbs', 'pp glucose', 'postprandial'],
        'exclude': [],
        'value_range': (20, 800),
    },
    {
        'name': 'Random Blood Sugar', 'unit': 'mg/dL',
        'ref_min': 70, 'ref_max': 140,
        'keywords': ['random blood sugar', 'rbs', 'random glucose'],
        'exclude': [],
        'value_range': (20, 800),
    },
    {
        'name': 'TSH', 'unit': 'mIU/L',
        'ref_min': 0.4, 'ref_max': 4.0,
        'keywords': ['tsh', 'thyroid stimulating'],
        'exclude': [],
        'value_range': (0.001, 100),
    },
    {
        'name': 'Free T3', 'unit': 'pg/mL',
        'ref_min': 2.3, 'ref_max': 4.2,
        'keywords': ['free t3', 'ft3'],
        'exclude': [],
        'value_range': (0.1, 20),
    },
    {
        'name': 'Total T3', 'unit': 'ng/dL',
        'ref_min': 60, 'ref_max': 200,
        'keywords': ['total t3', 'triiodothyronine'],
        'exclude': ['free t3', 'ft3'],
        'value_range': (10, 500),
    },
    {
        'name': 'Free T4', 'unit': 'ng/dL',
        'ref_min': 0.8, 'ref_max': 1.8,
        'keywords': ['free t4', 'ft4'],
        'exclude': [],
        'value_range': (0.1, 10),
    },
    {
        'name': 'Total T4', 'unit': 'µg/dL',
        'ref_min': 4.5, 'ref_max': 12.5,
        'keywords': ['total t4', 'thyroxine'],
        'exclude': ['free t4', 'ft4', 't3'],
        'value_range': (0.5, 30),
    },
    {
        'name': 'Creatinine', 'unit': 'mg/dL',
        'ref_min': 0.6, 'ref_max': 1.3,
        'keywords': ['creatinine'],
        'exclude': ['urine', 'clearance'],
        'value_range': (0.1, 20),
    },
    {
        'name': 'Urea', 'unit': 'mg/dL',
        'ref_min': 15, 'ref_max': 45,
        'keywords': ['blood urea', 'urea nitrogen', 'bun', 'serum urea'],
        'exclude': [],
        'value_range': (1, 300),
    },
    {
        'name': 'Uric Acid', 'unit': 'mg/dL',
        'ref_min': 2.5, 'ref_max': 7.5,
        'keywords': ['uric acid'],
        'exclude': [],
        'value_range': (0.5, 25),
    },
    {
        'name': 'SGOT/AST', 'unit': 'U/L',
        'ref_min': 5, 'ref_max': 40,
        'keywords': ['sgot', 'aspartate aminotransferase'],
        'exclude': ['sgpt'],
        'value_range': (1, 5000),
    },
    {
        'name': 'SGPT/ALT', 'unit': 'U/L',
        'ref_min': 7, 'ref_max': 56,
        'keywords': ['sgpt', 'alanine aminotransferase'],
        'exclude': [],
        'value_range': (1, 5000),
    },
    {
        'name': 'Total Bilirubin', 'unit': 'mg/dL',
        'ref_min': 0.2, 'ref_max': 1.2,
        'keywords': ['total bilirubin', 'bilirubin total'],
        'exclude': [],
        'value_range': (0.1, 30),
    },
    {
        'name': 'Alkaline Phosphatase', 'unit': 'U/L',
        'ref_min': 44, 'ref_max': 147,
        'keywords': ['alkaline phosphatase', 'alp'],
        'exclude': ['acid phosphatase'],
        'value_range': (10, 2000),
    },
    {
        'name': 'Total Protein', 'unit': 'g/dL',
        'ref_min': 6.0, 'ref_max': 8.3,
        'keywords': ['total protein'],
        'exclude': [],
        'value_range': (1, 15),
    },
    {
        'name': 'Albumin', 'unit': 'g/dL',
        'ref_min': 3.5, 'ref_max': 5.2,
        'keywords': ['albumin'],
        'exclude': ['urine', 'globulin'],
        'value_range': (0.5, 10),
    },
    {
        'name': 'Total Cholesterol', 'unit': 'mg/dL',
        'ref_min': 0, 'ref_max': 200,
        'keywords': ['total cholesterol', 'cholesterol total'],
        'exclude': ['hdl', 'ldl', 'vldl'],
        'value_range': (50, 600),
    },
    {
        'name': 'Triglycerides', 'unit': 'mg/dL',
        'ref_min': 0, 'ref_max': 150,
        'keywords': ['triglyceride'],
        'exclude': [],
        'value_range': (10, 3000),
    },
    {
        'name': 'HDL Cholesterol', 'unit': 'mg/dL',
        'ref_min': 40, 'ref_max': 200,
        'keywords': ['hdl'],
        'exclude': [],
        'value_range': (5, 150),
    },
    {
        'name': 'LDL Cholesterol', 'unit': 'mg/dL',
        'ref_min': 0, 'ref_max': 130,
        'keywords': ['ldl'],
        'exclude': [],
        'value_range': (10, 500),
    },
    {
        'name': 'Vitamin D', 'unit': 'ng/mL',
        'ref_min': 20, 'ref_max': 100,
        'keywords': ['vitamin d', '25 hydroxy', '25-oh', '25-hydroxyvitamin'],
        'exclude': [],
        'value_range': (1, 200),
    },
    {
        'name': 'Vitamin B12', 'unit': 'pg/mL',
        'ref_min': 200, 'ref_max': 900,
        'keywords': ['vitamin b12', 'b12', 'cobalamin'],
        'exclude': [],
        'value_range': (50, 5000),
    },
    {
        'name': 'Ferritin', 'unit': 'ng/mL',
        'ref_min': 12, 'ref_max': 300,
        'keywords': ['ferritin'],
        'exclude': [],
        'value_range': (1, 5000),
    },
    {
        'name': 'Calcium', 'unit': 'mg/dL',
        'ref_min': 8.5, 'ref_max': 10.5,
        'keywords': ['calcium'],
        'exclude': ['urine'],
        'value_range': (3, 20),
    },
    {
        'name': 'Sodium', 'unit': 'mEq/L',
        'ref_min': 136, 'ref_max': 145,
        'keywords': ['sodium'],
        'exclude': ['urine'],
        'value_range': (100, 200),
    },
    {
        'name': 'Potassium', 'unit': 'mEq/L',
        'ref_min': 3.5, 'ref_max': 5.0,
        'keywords': ['potassium'],
        'exclude': ['urine'],
        'value_range': (1, 10),
    },
    {
        'name': 'Iron', 'unit': 'µg/dL',
        'ref_min': 60, 'ref_max': 170,
        'keywords': ['serum iron'],
        'exclude': [],
        'value_range': (5, 500),
    },
    {
        'name': 'TIBC', 'unit': 'µg/dL',
        'ref_min': 250, 'ref_max': 370,
        'keywords': ['tibc', 'total iron binding'],
        'exclude': [],
        'value_range': (50, 800),
    },
]


# ─── Number extraction helpers ────────────────────────────────────────────────

_NUM_RE = re.compile(r'(\d[\d,]*\.?\d*)')
_REF_RANGE_AFTER_RE = re.compile(r'^\s*[-–]\s*\d')  # "- N" directly after a number


def _parse_float(s: str) -> Optional[float]:
    try:
        return float(s.replace(',', ''))
    except ValueError:
        return None


def _in_range(v: float, vrange: tuple) -> bool:
    return vrange[0] <= v <= vrange[1]


def _first_value(text_segment: str, vrange: tuple) -> Optional[float]:
    """
    Return the first number in text_segment that:
      1. Falls within vrange (physiological plausibility check)
      2. Is NOT immediately followed by "- N" (i.e., not the min of a ref range)
    """
    for m in _NUM_RE.finditer(text_segment):
        v = _parse_float(m.group(1))
        if v is None or not _in_range(v, vrange):
            continue
        after = text_segment[m.end():]
        if _REF_RANGE_AFTER_RE.match(after):
            continue  # lower bound of a reference range — skip
        return v
    return None


# ─── Main parser ──────────────────────────────────────────────────────────────

def parse_text_to_results(raw_text: str, report_date: str) -> list:
    """
    Three-pass extraction strategy:
      Pass A (inline-after):  keyword on line, value found AFTER keyword on same line
      Pass B (inline-before): value found on the 1-3 lines BEFORE keyword (common
                               in table-formatted scanned reports where columns are
                               read right-to-left by OCR)
      Pass C (forward scan):  value found in the 1-8 lines AFTER keyword line
    """
    text = normalise_text(raw_text)
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    lines_lower = [l.lower() for l in lines]

    results = []
    seen: set = set()

    for td in TEST_DEFINITIONS:
        if td['name'] in seen:
            continue

        keywords = td['keywords']
        exclude = td.get('exclude', [])
        vrange = td['value_range']

        # Find all lines that contain at least one keyword and no exclusion term
        hit_indices = []
        for i, ll in enumerate(lines_lower):
            if not any(kw in ll for kw in keywords):
                continue
            if any(ex in ll for ex in exclude):
                continue
            hit_indices.append(i)

        if not hit_indices:
            continue

        value_found: Optional[float] = None

        for i in hit_indices:
            # ── Pass A: value on same line, AFTER the keyword ─────────────────
            kw_end = 0
            for kw in keywords:
                pos = lines_lower[i].find(kw)
                if pos >= 0:
                    kw_end = max(kw_end, pos + len(kw))
            remainder = lines[i][kw_end:]
            value_found = _first_value(remainder, vrange)
            if value_found is not None:
                break

            # ── Pass B: value on 1-3 lines BEFORE keyword ─────────────────────
            if value_found is None:
                for j in range(max(0, i - 3), i):
                    v = _first_value(lines[j], vrange)
                    if v is not None:
                        value_found = v
                        break

            if value_found is not None:
                break

            # ── Pass C: value on 1-8 lines AFTER keyword ──────────────────────
            if value_found is None:
                for j in range(i + 1, min(i + 9, len(lines))):
                    v = _first_value(lines[j], vrange)
                    if v is not None:
                        value_found = v
                        break

            if value_found is not None:
                break

        if value_found is None:
            continue

        ref_min = td.get('ref_min')
        ref_max = td.get('ref_max')
        is_abnormal = (
            (ref_min is not None and ref_min > 0 and value_found < ref_min) or
            (ref_max is not None and value_found > ref_max)
        )

        results.append({
            'test_name': td['name'],
            'test_category': detect_category(td['name']),
            'value': value_found,
            'unit': td['unit'],
            'reference_min': ref_min,
            'reference_max': ref_max,
            'is_abnormal': is_abnormal,
            'report_date': report_date,
        })
        seen.add(td['name'])

    return results


# ─── PDF text extraction ──────────────────────────────────────────────────────

def extract_text_pdfplumber(file_obj: io.BytesIO) -> str:
    if not PDFPLUMBER_AVAILABLE:
        return ''
    try:
        parts = []
        with pdfplumber.open(file_obj) as pdf:
            for page in pdf.pages:
                t = page.extract_text()
                if t:
                    parts.append(t)
        return '\n'.join(parts)
    except Exception:
        return ''


def extract_text_ocr(file_obj: io.BytesIO) -> str:
    if not TESSERACT_AVAILABLE or not PDFPLUMBER_AVAILABLE:
        return ''
    try:
        parts = []
        with pdfplumber.open(file_obj) as pdf:
            for page in pdf.pages:
                img = page.to_image(resolution=200)
                t = pytesseract.image_to_string(img.original, lang='eng')
                if t:
                    parts.append(t)
        return '\n'.join(parts)
    except Exception:
        return ''


# ─── Entry point ──────────────────────────────────────────────────────────────

def parse_pdf(file_obj: io.BytesIO, report_date: Optional[str] = None) -> dict:
    today = date.today().isoformat()
    effective_date = report_date or today

    file_obj.seek(0)
    text = extract_text_pdfplumber(file_obj)

    if len(text.strip()) < 50:
        file_obj.seek(0)
        text = extract_text_ocr(file_obj)

    lab_name = detect_lab_name(text)
    results = parse_text_to_results(text, effective_date)

    return {'lab_name': lab_name, 'results': results}
