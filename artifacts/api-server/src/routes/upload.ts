import { Router } from "express";
import type { IRouter } from "express";
import multer from "multer";
import { createHash } from "crypto";
// Use the internal lib path to avoid pdf-parse v1's debug-mode file read at import time
// (it checks !module.parent which is falsy in ESM, triggering an unwanted readFileSync)
import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { db, reportsTable, testResultsTable, patientsTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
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
  if (lower.includes("sterling accuris") || lower.includes("sterling")) return "Sterling Accuris";
  if (lower.includes("srl")) return "SRL Diagnostics";
  if (lower.includes("metropolis")) return "Metropolis";
  if (lower.includes("thyrocare")) return "Thyrocare";
  if (lower.includes("apollo")) return "Apollo Diagnostics";
  if (lower.includes("max")) return "Max Lab";
  if (lower.includes("fortis")) return "Fortis Labs";
  if (lower.includes("narayana")) return "Narayana Health";
  if (lower.includes("vijaya")) return "Vijaya Diagnostics";
  return "Lab Report";
}

/**
 * Parse test results from extracted PDF text.
 *
 * Handles Indian lab report PDF layouts where pdf-parse produces multi-line output:
 *
 *   TestNameUnitRefRange   ← line i   (name merged with unit/ref)
 *   Method                 ← line i+1
 *   14.5                   ← line i+2  ← THE VALUE (standalone number)
 *
 * Also handles abnormal-flagged format:
 *   TestName               ← line i
 *   H                      ← line i+1  (flag)
 *   UnitRefRange           ← line i+2
 *   Method                 ← line i+3
 *   10570                  ← line i+4  ← THE VALUE
 *
 * Strategy: for each test definition, find the matching line, then scan
 * the next 7 lines for the first "pure number" line (digits/dot/comma only).
 */
function parseTestResultsFromText(text: string, reportDate: string): ParsedTestResult[] {
  const results: ParsedTestResult[] = [];
  const seen = new Set<string>();

  interface TestDef {
    name: string;
    unit: string;
    refMin: number;
    refMax: number;
    // Lowercase substrings — all must be absent for a match
    keywords: string[];
    // Lowercase substrings that disqualify a line match
    exclude?: string[];
  }

  const testDefs: TestDef[] = [
    {
      name: "Hemoglobin",
      unit: "g/dL",
      refMin: 12.0,
      refMax: 17.5,
      keywords: ["hemoglobin"],
      exclude: ["a1c", "glycat", "morphol", "hematocrit"],
    },
    {
      name: "HbA1c",
      unit: "%",
      refMin: 4.0,
      refMax: 5.6,
      keywords: ["hba1c", "glycated hemoglobin", "hemoglobin a1c"],
    },
    {
      name: "RBC",
      unit: "million/cmm",
      refMin: 4.0,
      refMax: 5.8,
      keywords: ["rbc count", "red blood cell count"],
    },
    {
      name: "WBC",
      unit: "/cmm",
      refMin: 4000,
      refMax: 11000,
      keywords: ["wbc count", "total wbc", "total leucocyte", "total leukocyte"],
    },
    {
      name: "Platelets",
      unit: "/cmm",
      refMin: 150000,
      refMax: 450000,
      keywords: ["platelet count"],
    },
    {
      name: "Hematocrit",
      unit: "%",
      refMin: 36,
      refMax: 52,
      keywords: ["hematocrit", "pcv"],
      exclude: ["urine"],
    },
    {
      name: "MCV",
      unit: "fL",
      refMin: 80,
      refMax: 100,
      keywords: ["mcv"],
      exclude: ["mchc", "mean corpuscular"],
    },
    {
      name: "MCH",
      unit: "pg",
      refMin: 27,
      refMax: 34,
      keywords: ["mch"],
      exclude: ["mchc"],
    },
    {
      name: "MCHC",
      unit: "g/dL",
      refMin: 31.5,
      refMax: 36.5,
      keywords: ["mchc"],
    },
    {
      name: "ESR",
      unit: "mm/hr",
      refMin: 0,
      refMax: 20,
      keywords: ["esr", "erythrocyte sedimentation"],
    },
    {
      name: "Fasting Glucose",
      unit: "mg/dL",
      refMin: 70,
      refMax: 99,
      keywords: ["fasting glucose", "fasting blood sugar", "fbs", "fpg"],
    },
    {
      name: "Post-Prandial Glucose",
      unit: "mg/dL",
      refMin: 70,
      refMax: 140,
      keywords: ["post prandial", "ppbs", "pp glucose"],
    },
    {
      name: "TSH",
      unit: "mIU/L",
      refMin: 0.4,
      refMax: 4.0,
      keywords: ["tsh", "thyroid stimulating"],
    },
    {
      name: "Free T3",
      unit: "pg/mL",
      refMin: 2.3,
      refMax: 4.2,
      keywords: ["free t3", "ft3"],
    },
    {
      name: "Total T3",
      unit: "ng/dL",
      refMin: 60,
      refMax: 200,
      keywords: ["total t3", "triiodothyronine"],
      exclude: ["free t3", "ft3"],
    },
    {
      name: "Free T4",
      unit: "ng/dL",
      refMin: 0.8,
      refMax: 1.8,
      keywords: ["free t4", "ft4"],
    },
    {
      name: "Total T4",
      unit: "µg/dL",
      refMin: 4.5,
      refMax: 12.5,
      keywords: ["total t4", "thyroxine"],
      exclude: ["free t4", "ft4", "t3"],
    },
    {
      name: "Creatinine",
      unit: "mg/dL",
      refMin: 0.6,
      refMax: 1.3,
      keywords: ["creatinine"],
      exclude: ["urine", "clearance"],
    },
    {
      name: "Urea",
      unit: "mg/dL",
      refMin: 15,
      refMax: 45,
      keywords: ["blood urea", "urea nitrogen", "bun", "serum urea"],
    },
    {
      name: "Uric Acid",
      unit: "mg/dL",
      refMin: 2.5,
      refMax: 7.5,
      keywords: ["uric acid"],
    },
    {
      name: "SGOT/AST",
      unit: "U/L",
      refMin: 5,
      refMax: 40,
      keywords: ["sgot", "aspartate aminotransferase"],
      exclude: ["sgpt", "alt"],
    },
    {
      name: "SGPT/ALT",
      unit: "U/L",
      refMin: 7,
      refMax: 56,
      keywords: ["sgpt", "alanine aminotransferase"],
    },
    {
      name: "Total Bilirubin",
      unit: "mg/dL",
      refMin: 0.2,
      refMax: 1.2,
      keywords: ["total bilirubin", "bilirubin total"],
    },
    {
      name: "Alkaline Phosphatase",
      unit: "U/L",
      refMin: 44,
      refMax: 147,
      keywords: ["alkaline phosphatase", "alp"],
      exclude: ["acid phosphatase"],
    },
    {
      name: "Total Protein",
      unit: "g/dL",
      refMin: 6.0,
      refMax: 8.3,
      keywords: ["total protein"],
    },
    {
      name: "Albumin",
      unit: "g/dL",
      refMin: 3.5,
      refMax: 5.2,
      keywords: ["albumin"],
      exclude: ["urine", "globulin"],
    },
    {
      name: "Total Cholesterol",
      unit: "mg/dL",
      refMin: 0,
      refMax: 200,
      keywords: ["cholesterol"],
      exclude: ["hdl", "ldl", "vldl"],
    },
    {
      name: "Triglycerides",
      unit: "mg/dL",
      refMin: 0,
      refMax: 150,
      keywords: ["triglyceride"],
    },
    {
      name: "HDL Cholesterol",
      unit: "mg/dL",
      refMin: 40,
      refMax: 200,
      keywords: ["hdl"],
    },
    {
      name: "LDL Cholesterol",
      unit: "mg/dL",
      refMin: 0,
      refMax: 130,
      keywords: ["ldl"],
    },
    {
      name: "Vitamin D",
      unit: "ng/mL",
      refMin: 20,
      refMax: 100,
      keywords: ["vitamin d", "25 hydroxy", "25-oh"],
    },
    {
      name: "Vitamin B12",
      unit: "pg/mL",
      refMin: 200,
      refMax: 900,
      keywords: ["vitamin b12", "b12", "cobalamin"],
    },
    {
      name: "Ferritin",
      unit: "ng/mL",
      refMin: 12,
      refMax: 300,
      keywords: ["ferritin"],
    },
    {
      name: "Calcium",
      unit: "mg/dL",
      refMin: 8.5,
      refMax: 10.5,
      keywords: ["calcium"],
      exclude: ["urine"],
    },
    {
      name: "Sodium",
      unit: "mEq/L",
      refMin: 136,
      refMax: 145,
      keywords: ["sodium"],
      exclude: ["urine"],
    },
    {
      name: "Potassium",
      unit: "mEq/L",
      refMin: 3.5,
      refMax: 5.0,
      keywords: ["potassium"],
      exclude: ["urine"],
    },
    {
      name: "Iron",
      unit: "µg/dL",
      refMin: 60,
      refMax: 170,
      keywords: ["serum iron"],
    },
    {
      name: "TIBC",
      unit: "µg/dL",
      refMin: 250,
      refMax: 370,
      keywords: ["tibc", "total iron binding"],
    },
  ];

  // Split into non-empty trimmed lines
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // Pure-number regex: a standalone line that is only digits, dots, and commas
  const pureNumberRe = /^\d[\d,.]*$/;

  for (const def of testDefs) {
    if (seen.has(def.name)) continue;

    for (let i = 0; i < lines.length; i++) {
      const lower = lines[i].toLowerCase();

      // Must contain at least one keyword
      const hasKeyword = def.keywords.some((k) => lower.includes(k));
      if (!hasKeyword) continue;

      // Must not contain any exclude term
      const excluded = (def.exclude ?? []).some((e) => lower.includes(e));
      if (excluded) continue;

      // Scan next 8 lines for the first pure-number line — that is the value.
      // This handles multi-line Indian lab PDF formats where the value appears
      // below the test-name line (separated by method name and H/L flags).
      let value: number | null = null;
      for (let j = i + 1; j < Math.min(i + 9, lines.length); j++) {
        const candidate = lines[j];
        if (pureNumberRe.test(candidate)) {
          const parsed = parseFloat(candidate.replace(/,/g, ""));
          if (!isNaN(parsed) && parsed >= 0) {
            value = parsed;
            break;
          }
        }
      }

      if (value === null) continue;

      const isAbnormal =
        (def.refMin > 0 && value < def.refMin) || value > def.refMax;

      results.push({
        test_name: def.name,
        test_category: detectCategory(def.name),
        value,
        unit: def.unit,
        reference_min: def.refMin,
        reference_max: def.refMax,
        is_abnormal: isAbnormal,
        report_date: reportDate,
      });
      seen.add(def.name);
      break;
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

  // Built-in fallback parser — properly extract text from PDF binary
  let text = "";
  try {
    const parsed = await pdfParse(buffer);
    text = parsed.text;
  } catch (parseErr) {
    logger.warn({ parseErr }, "pdf-parse failed, falling back to raw buffer string");
    text = buffer.toString("latin1", 0, Math.min(buffer.length, 100000));
  }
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

    // Compute SHA-256 fingerprint of the uploaded file
    const fileHash = createHash("sha256").update(req.file.buffer).digest("hex");

    // Reject duplicate uploads for this patient
    const [existing] = await db
      .select({ id: reportsTable.id, reportDate: reportsTable.reportDate, labName: reportsTable.labName })
      .from(reportsTable)
      .where(and(eq(reportsTable.patientId, patientIdInt), eq(reportsTable.fileHash, fileHash)));

    if (existing) {
      res.status(409).json({
        error: "duplicate",
        message: "This report has already been uploaded.",
        existingReportId: existing.id,
        existingReportDate: existing.reportDate,
        existingLabName: existing.labName,
      });
      return;
    }

    try {
      const { labName, results } = await parsePdfBuffer(req.file.buffer, reportDate);

      const [report] = await db
        .insert(reportsTable)
        .values({
          patientId: patientIdInt,
          labName: labName || "Unknown Lab",
          reportDate,
          fileHash,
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
