import { Router } from "express";
import type { IRouter } from "express";
import { eq, desc, and, sql } from "drizzle-orm";
import { db, reportsTable, testResultsTable } from "@workspace/db";
import { ListReportsQueryParams, CreateReportBody, GetReportParams, DeleteReportParams } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/reports", async (req, res): Promise<void> => {
  const parsed = ListReportsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const patientId = parseInt(parsed.data.patientId, 10);

  const reports = await db
    .select()
    .from(reportsTable)
    .where(eq(reportsTable.patientId, patientId))
    .orderBy(desc(reportsTable.reportDate));

  const reportIds = reports.map((r) => r.id);

  const countsByReport: Record<number, { total: number; abnormal: number }> = {};
  if (reportIds.length > 0) {
    const counts = await db
      .select({
        reportId: testResultsTable.reportId,
        total: sql<number>`count(*)::int`,
        abnormal: sql<number>`count(*) filter (where ${testResultsTable.isAbnormal})::int`,
      })
      .from(testResultsTable)
      .where(
        sql`${testResultsTable.reportId} = ANY(${sql.raw(`ARRAY[${reportIds.join(",")}]::int[]`)})`,
      )
      .groupBy(testResultsTable.reportId);

    for (const c of counts) {
      countsByReport[c.reportId] = { total: c.total, abnormal: c.abnormal };
    }
  }

  const result = reports.map((r) => ({
    id: r.id,
    patientId: String(r.patientId),
    labName: r.labName,
    reportDate: r.reportDate,
    rawPdfUrl: r.rawPdfUrl,
    parsedStatus: r.parsedStatus,
    testCount: countsByReport[r.id]?.total ?? 0,
    abnormalCount: countsByReport[r.id]?.abnormal ?? 0,
    createdAt: r.createdAt,
  }));

  res.json(result);
});

router.post("/reports", async (req, res): Promise<void> => {
  const parsed = CreateReportBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { patientId, labName, reportDate, rawPdfUrl, parsedStatus } = parsed.data;

  const [report] = await db
    .insert(reportsTable)
    .values({
      patientId: parseInt(patientId, 10),
      labName,
      reportDate,
      rawPdfUrl: rawPdfUrl ?? null,
      parsedStatus: parsedStatus as "pending" | "success" | "failed",
    })
    .returning();

  res.status(201).json({
    id: report.id,
    patientId: String(report.patientId),
    labName: report.labName,
    reportDate: report.reportDate,
    rawPdfUrl: report.rawPdfUrl,
    parsedStatus: report.parsedStatus,
    testCount: 0,
    abnormalCount: 0,
    createdAt: report.createdAt,
  });
});

router.get("/reports/:id", async (req, res): Promise<void> => {
  const params = GetReportParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [report] = await db
    .select()
    .from(reportsTable)
    .where(eq(reportsTable.id, params.data.id));

  if (!report) {
    res.status(404).json({ error: "Report not found" });
    return;
  }

  const testResults = await db
    .select()
    .from(testResultsTable)
    .where(eq(testResultsTable.reportId, report.id));

  const abnormalCount = testResults.filter((t) => t.isAbnormal).length;

  res.json({
    id: report.id,
    patientId: String(report.patientId),
    labName: report.labName,
    reportDate: report.reportDate,
    rawPdfUrl: report.rawPdfUrl,
    parsedStatus: report.parsedStatus,
    testCount: testResults.length,
    abnormalCount,
    createdAt: report.createdAt,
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
});

router.delete("/reports/:id", async (req, res): Promise<void> => {
  const params = DeleteReportParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db
    .delete(testResultsTable)
    .where(eq(testResultsTable.reportId, params.data.id));

  const [deleted] = await db
    .delete(reportsTable)
    .where(eq(reportsTable.id, params.data.id))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Report not found" });
    return;
  }

  res.sendStatus(204);
});

export default router;
