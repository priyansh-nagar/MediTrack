import { Router } from "express";
import type { IRouter } from "express";
import multer from "multer";
import { db, reportsTable, testResultsTable, patientsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Only PDF files are allowed"));
    }
  },
});

interface ParsedTestResult {
  test_name: string;
  test_category: string;
  value: number;
  unit: string;
  reference_min: number | null;
  reference_max: number | null;
  is_abnormal: boolean;
  report_date: string;
}

function detectCategory(testName: string): string {
  const name = testName.toLowerCase();
  if (
    name.includes("hba1c") ||
    name.includes("glucose") ||
    name.includes("insulin") ||
    name.includes("glycated")
  ) {
    return "diabetes";
  }
  if (
    name.includes("tsh") ||
    name.includes("t3") ||
    name.includes("t4") ||
    name.includes("thyroid")
  ) {
    return "thyroid";
  }
  if (
    name.includes("hemoglobin") ||
    name.includes("wbc") ||
    name.includes("rbc") ||
    name.includes("platelet") ||
    name.includes("hematocrit") ||
    name.includes("mcv") ||
    name.includes("mch") ||
    name.includes("lymphocyte") ||
    name.includes("neutrophil")
  ) {
    return "cbc";
  }
  if (
    name.includes("creatinine") ||
    name.includes("urea") ||
    name.includes("bun") ||
    name.includes("uric acid") ||
    name.includes("egfr")
  ) {
    return "kidney";
  }
  if (
    name.includes("sgot") ||
    name.includes("sgpt") ||
    name.includes("bilirubin") ||
    name.includes("alkaline phosphatase") ||
    name.includes("alp") ||
    name.includes("alt") ||
    name.includes("ast") ||
    name.includes("albumin") ||
    name.includes("protein")
  ) {
    return "liver";
  }
  if (
    name.includes("cholesterol") ||
    name.includes("triglyceride") ||
    name.includes("ldl") ||
    name.includes("hdl") ||
    name.includes("vldl")
  ) {
    return "liver";
  }
  if (
    name.includes("vitamin") ||
    name.includes("ferritin") ||
    name.includes("iron") ||
    name.includes("calcium") ||
    name.includes("sodium") ||
    name.includes("potassium") ||
    name.includes("magnesium") ||
    name.includes("zinc")
  ) {
    return "vitamins";
  }
  return "other";
}

function detectLabName(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("dr lal") || lower.includes("lalpathlab")) return "Dr Lal PathLabs";
  if (lower.includes("srl")) return "SRL Diagnostics";
  if (lower.includes("metropolis")) return "Metropolis";
  if (lower.includes("thyrocare")) return "Thyrocare";
  if (lower.includes("apollo")) return "Apollo Diagnostics";
  if (lower.includes("max")) return "Max Lab";
  if (lower.includes("fortis")) return "Fortis Labs";
  return "Generic Lab";
}

function parseTestResultsFromText(text: string, reportDate: string): ParsedTestResult[] {
  const results: ParsedTestResult[] = [];

  const patterns = [
    { name: "Hemoglobin", unit: "g/dL", refMin: 13.0, refMax: 17.0, patterns: [/hemoglobin[:\s]+(\d+\.?\d*)/i] },
    { name: "WBC", unit: "10³/µL", refMin: 4.0, refMax: 11.0, patterns: [/wbc[:\s]+(\d+\.?\d*)/i, /white blood cell[:\s]+(\d+\.?\d*)/i, /total leucocyte[:\s]+(\d+\.?\d*)/i] },
    { name: "RBC", unit: "10⁶/µL", refMin: 4.5, refMax: 5.5, patterns: [/rbc[:\s]+(\d+\.?\d*)/i, /red blood cell[:\s]+(\d+\.?\d*)/i] },
    { name: "Platelets", unit: "10³/µL", refMin: 150, refMax: 400, patterns: [/platelet[:\s]+(\d+\.?\d*)/i, /plt[:\s]+(\d+\.?\d*)/i] },
    { name: "HbA1c", unit: "%", refMin: 4.0, refMax: 5.6, patterns: [/hba1c[:\s]+(\d+\.?\d*)/i, /glycated hemoglobin[:\s]+(\d+\.?\d*)/i] },
    { name: "Fasting Glucose", unit: "mg/dL", refMin: 70, refMax: 99, patterns: [/fasting glucose[:\s]+(\d+\.?\d*)/i, /blood glucose[:\s]+(\d+\.?\d*)/i, /fbs[:\s]+(\d+\.?\d*)/i] },
    { name: "TSH", unit: "mIU/L", refMin: 0.4, refMax: 4.0, patterns: [/tsh[:\s]+(\d+\.?\d*)/i, /thyroid stimulating[:\s]+(\d+\.?\d*)/i] },
    { name: "T3", unit: "ng/dL", refMin: 60, refMax: 200, patterns: [/\bt3[:\s]+(\d+\.?\d*)/i, /triiodothyronine[:\s]+(\d+\.?\d*)/i] },
    { name: "T4", unit: "µg/dL", refMin: 4.5, refMax: 12.5, patterns: [/\bt4[:\s]+(\d+\.?\d*)/i, /thyroxine[:\s]+(\d+\.?\d*)/i] },
    { name: "Creatinine", unit: "mg/dL", refMin: 0.7, refMax: 1.3, patterns: [/creatinine[:\s]+(\d+\.?\d*)/i] },
    { name: "Urea", unit: "mg/dL", refMin: 15, refMax: 40, patterns: [/urea[:\s]+(\d+\.?\d*)/i, /bun[:\s]+(\d+\.?\d*)/i] },
    { name: "SGOT", unit: "U/L", refMin: 10, refMax: 40, patterns: [/sgot[:\s]+(\d+\.?\d*)/i, /\bast[:\s]+(\d+\.?\d*)/i] },
    { name: "SGPT", unit: "U/L", refMin: 7, refMax: 56, patterns: [/sgpt[:\s]+(\d+\.?\d*)/i, /\balt[:\s]+(\d+\.?\d*)/i] },
    { name: "Bilirubin Total", unit: "mg/dL", refMin: 0.2, refMax: 1.2, patterns: [/bilirubin[:\s]+(\d+\.?\d*)/i, /total bilirubin[:\s]+(\d+\.?\d*)/i] },
    { name: "Total Cholesterol", unit: "mg/dL", refMin: 0, refMax: 200, patterns: [/total cholesterol[:\s]+(\d+\.?\d*)/i, /cholesterol[:\s]+(\d+\.?\d*)/i] },
    { name: "Triglycerides", unit: "mg/dL", refMin: 0, refMax: 150, patterns: [/triglyceride[:\s]+(\d+\.?\d*)/i] },
    { name: "Vitamin D", unit: "ng/mL", refMin: 30, refMax: 100, patterns: [/vitamin d[:\s]+(\d+\.?\d*)/i, /25-hydroxyvitamin[:\s]+(\d+\.?\d*)/i] },
    { name: "Vitamin B12", unit: "pg/mL", refMin: 200, refMax: 900, patterns: [/vitamin b12[:\s]+(\d+\.?\d*)/i, /b12[:\s]+(\d+\.?\d*)/i, /cobalamin[:\s]+(\d+\.?\d*)/i] },
    { name: "Ferritin", unit: "ng/mL", refMin: 12, refMax: 300, patterns: [/ferritin[:\s]+(\d+\.?\d*)/i] },
    { name: "Calcium", unit: "mg/dL", refMin: 8.5, refMax: 10.5, patterns: [/calcium[:\s]+(\d+\.?\d*)/i] },
    { name: "Sodium", unit: "mEq/L", refMin: 136, refMax: 145, patterns: [/sodium[:\s]+(\d+\.?\d*)/i] },
    { name: "Potassium", unit: "mEq/L", refMin: 3.5, refMax: 5.0, patterns: [/potassium[:\s]+(\d+\.?\d*)/i] },
  ];

  for (const test of patterns) {
    for (const pattern of test.patterns) {
      const match = text.match(pattern);
      if (match) {
        const value = parseFloat(match[1]);
        if (!isNaN(value)) {
          const isAbnormal = value < test.refMin || value > test.refMax;
          results.push({
            test_name: test.name,
            test_category: detectCategory(test.name),
            value,
            unit: test.unit,
            reference_min: test.refMin,
            reference_max: test.refMax,
            is_abnormal: isAbnormal,
            report_date: reportDate,
          });
          break;
        }
      }
    }
  }

  return results;
}

async function parsePdfBuffer(
  buffer: Buffer,
  reportDate: string,
): Promise<{ labName: string; results: ParsedTestResult[] }> {
  const PARSER_URL = process.env.PARSER_SERVICE_URL;

  if (PARSER_URL) {
    try {
      const formData = new FormData();
      const blob = new Blob([buffer], { type: "application/pdf" });
      formData.append("file", blob, "report.pdf");
      formData.append("report_date", reportDate);

      const response = await fetch(`${PARSER_URL}/parse`, {
        method: "POST",
        body: formData,
        signal: AbortSignal.timeout(30000),
      });

      if (response.ok) {
        const data = await response.json() as { lab_name: string; results: ParsedTestResult[] };
        return { labName: data.lab_name, results: data.results };
      }
    } catch (err) {
      logger.warn({ err }, "Python parser unavailable, falling back to built-in parser");
    }
  }

  // Built-in fallback parser
  const text = buffer.toString("utf8", 0, Math.min(buffer.length, 50000));
  const labName = detectLabName(text);
  const results = parseTestResultsFromText(text, reportDate);
  return { labName, results };
}

router.post(
  "/upload/pdf",
  upload.single("file"),
  async (req, res): Promise<void> => {
    if (!req.file) {
      res.status(400).json({ error: "No PDF file provided" });
      return;
    }

    const patientId = req.body.patientId;
    if (!patientId) {
      res.status(400).json({ error: "patientId is required" });
      return;
    }

    const patientIdInt = parseInt(String(patientId), 10);
    if (isNaN(patientIdInt)) {
      res.status(400).json({ error: "Invalid patientId" });
      return;
    }

    const [patient] = await db
      .select()
      .from(patientsTable)
      .where(eq(patientsTable.id, patientIdInt));

    if (!patient) {
      res.status(404).json({ error: "Patient not found" });
      return;
    }

    const reportDate = req.body.reportDate || new Date().toISOString().split("T")[0];

    try {
      const { labName, results } = await parsePdfBuffer(req.file.buffer, reportDate);

      const [report] = await db
        .insert(reportsTable)
        .values({
          patientId: patientIdInt,
          labName: labName || "Unknown Lab",
          reportDate,
          parsedStatus: results.length > 0 ? "success" : "failed",
        })
        .returning();

      let testResults: typeof testResultsTable.$inferSelect[] = [];
      if (results.length > 0) {
        testResults = await db
          .insert(testResultsTable)
          .values(
            results.map((r) => ({
              reportId: report.id,
              patientId: patientIdInt,
              testName: r.test_name,
              testCategory: r.test_category,
              value: String(r.value),
              unit: r.unit,
              referenceMin: r.reference_min != null ? String(r.reference_min) : null,
              referenceMax: r.reference_max != null ? String(r.reference_max) : null,
              isAbnormal: r.is_abnormal,
              reportDate: r.report_date || reportDate,
            })),
          )
          .returning();
      }

      const abnormalCount = testResults.filter((t) => t.isAbnormal).length;

      res.json({
        reportId: report.id,
        labName: report.labName,
        parsedCount: testResults.length,
        abnormalCount,
        testResults: testResults.map((t) => ({
          id: t.id,
          reportId: t.reportId,
          patientId: String(t.patientId),
          testName: t.testName,
          testCategory: t.testCategory,
          value: parseFloat(String(t.value)),
          unit: t.unit,
          referenceMin: t.referenceMin != null ? parseFloat(String(t.referenceMin)) : null,
          referenceMax: t.referenceMax != null ? parseFloat(String(t.referenceMax)) : null,
          isAbnormal: t.isAbnormal,
          reportDate: t.reportDate,
          createdAt: t.createdAt,
        })),
      });
    } catch (err) {
      req.log.error({ err }, "PDF parsing failed");
      res.status(400).json({ error: "Failed to parse PDF report" });
    }
  },
);

export default router;
