# MediTrack PDF Parser Service

A FastAPI microservice that parses Indian lab report PDFs and extracts structured test results.

## Setup

```bash
pip install -r requirements.txt
# For OCR support, also install tesseract:
# Ubuntu/Debian: sudo apt-get install tesseract-ocr
# macOS: brew install tesseract
```

## Run

```bash
python main.py
# Runs on port 8001
```

## API

### POST /parse
Upload a PDF file and get back structured test results.

**Form fields:**
- `file`: PDF file (required)
- `report_date`: ISO date string e.g. "2024-11-15" (optional, defaults to today)

**Response:**
```json
{
  "lab_name": "Dr Lal PathLabs",
  "results": [
    {
      "test_name": "HbA1c",
      "test_category": "diabetes",
      "value": 7.2,
      "unit": "%",
      "reference_min": 4.0,
      "reference_max": 5.6,
      "is_abnormal": true,
      "report_date": "2024-11-15"
    }
  ]
}
```

## Lab Support
- Dr Lal PathLabs
- SRL Diagnostics
- Metropolis
- Thyrocare
- Apollo Diagnostics
- Generic (fallback for all other labs)

## Environment

Set `PARSER_SERVICE_URL` in the API server to point to this service.
