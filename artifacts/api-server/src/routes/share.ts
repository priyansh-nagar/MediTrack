import { Router } from "express";
import type { IRouter } from "express";
import { eq, desc, sql } from "drizzle-orm";
import { db, shareTokensTable, patientsTable, reportsTable, testResultsTable } from "@workspace/db";
import { CreateShareTokenBody, GetShareDataParams } from "@workspace/api-zod";
import crypto from "crypto";

const router: IRouter = Router();

function generateToken(): string {
  return crypto.randomBytes(9).toString("base64url").slice(0, 12);
}

router.post("/share", async (req, res): Promise<void> => {
  const parsed = CreateShareTokenBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const patientId = parseInt(parsed.data.patientId, 10);

  const [patient] = await db
    .select()
    .from(patientsTable)
    .where(eq(patientsTable.id, patientId));

  if (!patient) {
    res.status(404).json({ error: "Patient not found" });
    return;
  }

  const token = generateToken();
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours

  const [shareToken] = await db
    .insert(shareTokensTable)
    .values({
      patientId,
      token,
      expiresAt,
    })
    .returning();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.REPLIT_DOMAINS?.split(",")[0];
  const shareUrl = appUrl ? `https://${appUrl}/share/${token}` : `/share/${token}`;

  res.status(201).json({
    id: shareToken.id,
    token: shareToken.token,
    expiresAt: shareToken.expiresAt,
    shareUrl,
  });
});

router.get("/share/:token", async (req, res): Promise<void> => {
  const params = GetShareDataParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [shareToken] = await db
    .select()
    .from(shareTokensTable)
    .where(eq(shareTokensTable.token, params.data.token));

  if (!shareToken) {
    res.status(404).json({ error: "Share link not found or expired" });
    return;
  }

  if (new Date() > new Date(shareToken.expiresAt)) {
    res.status(404).json({ error: "Share link has expired" });
    return;
  }

  const [patient] = await db
    .select()
    .from(patientsTable)
    .where(eq(patientsTable.id, shareToken.patientId));

  if (!patient) {
    res.status(404).json({ error: "Patient not found" });
    return;
  }

  // Get timeline data
  const timelineResults = await db
    .select()
    .from(testResultsTable)
    .where(eq(testResultsTable.patientId, shareToken.patientId))
    .orderBy(testResultsTable.reportDate);

  const seriesMap = new Map<
    string,
    {
      testName: string;
      testCategory: string;
      unit: string;
      referenceMin: number | null;
      referenceMax: number | null;
      dataPoints: Array<{
        date: string;
        value: number;
        isAbnormal: boolean;
        reportId: number;
      }>;
    }
  >();

  for (const r of timelineResults) {
    if (!seriesMap.has(r.testName)) {
      seriesMap.set(r.testName, {
        testName: r.testName,
        testCategory: r.testCategory,
        unit: r.unit,
        referenceMin: r.referenceMin != null ? parseFloat(String(r.referenceMin)) : null,
        referenceMax: r.referenceMax != null ? parseFloat(String(r.referenceMax)) : null,
        dataPoints: [],
      });
    }
    seriesMap.get(r.testName)!.dataPoints.push({
      date: r.reportDate,
      value: parseFloat(String(r.value)),
      isAbnormal: r.isAbnormal,
      reportId: r.reportId,
    });
  }

  // Get last 3 reports with test results
  const recentReports = await db
    .select()
    .from(reportsTable)
    .where(eq(reportsTable.patientId, shareToken.patientId))
    .orderBy(desc(reportsTable.reportDate))
    .limit(3);

  const recentReportsWithTests = await Promise.all(
    recentReports.map(async (report) => {
      const tests = await db
        .select()
        .from(testResultsTable)
        .where(eq(testResultsTable.reportId, report.id));

      const abnormalCount = tests.filter((t) => t.isAbnormal).length;

      return {
        id: report.id,
        patientId: String(report.patientId),
        labName: report.labName,
        reportDate: report.reportDate,
        rawPdfUrl: report.rawPdfUrl,
        parsedStatus: report.parsedStatus,
        testCount: tests.length,
        abnormalCount,
        createdAt: report.createdAt,
        testResults: tests.map((t) => ({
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
      };
    }),
  );

  res.json({
    patientFirstName: patient.name.split(" ")[0],
    expiresAt: shareToken.expiresAt,
    timeline: Array.from(seriesMap.values()),
    recentReports: recentReportsWithTests,
  });
});

export default router;
