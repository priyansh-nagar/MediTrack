import { Router } from "express";
import type { IRouter } from "express";
import { eq, and, sql } from "drizzle-orm";
import { db, testResultsTable, reportsTable } from "@workspace/db";
import { GetTimelineQueryParams, GetTestSummaryQueryParams } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/test-results/timeline", async (req, res): Promise<void> => {
  const parsed = GetTimelineQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const patientId = parseInt(parsed.data.patientId, 10);
  const category = parsed.data.category;

  let query = db
    .select()
    .from(testResultsTable)
    .where(
      category && category !== "all"
        ? and(
            eq(testResultsTable.patientId, patientId),
            eq(testResultsTable.testCategory, category),
          )
        : eq(testResultsTable.patientId, patientId),
    )
    .orderBy(testResultsTable.reportDate);

  const results = await query;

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

  for (const r of results) {
    if (!seriesMap.has(r.testName)) {
      seriesMap.set(r.testName, {
        testName: r.testName,
        testCategory: r.testCategory,
        unit: r.unit,
        referenceMin:
          r.referenceMin != null ? parseFloat(String(r.referenceMin)) : null,
        referenceMax:
          r.referenceMax != null ? parseFloat(String(r.referenceMax)) : null,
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

  res.json(Array.from(seriesMap.values()));
});

router.get("/test-results/summary", async (req, res): Promise<void> => {
  const parsed = GetTestSummaryQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const patientId = parseInt(parsed.data.patientId, 10);

  const [reportCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(reportsTable)
    .where(eq(reportsTable.patientId, patientId));

  const [testStats] = await db
    .select({
      total: sql<number>`count(*)::int`,
      abnormal: sql<number>`count(*) filter (where ${testResultsTable.isAbnormal})::int`,
    })
    .from(testResultsTable)
    .where(eq(testResultsTable.patientId, patientId));

  const categoryCounts = await db
    .select({
      category: testResultsTable.testCategory,
      count: sql<number>`count(*)::int`,
    })
    .from(testResultsTable)
    .where(eq(testResultsTable.patientId, patientId))
    .groupBy(testResultsTable.testCategory);

  const [latestReport] = await db
    .select({ reportDate: reportsTable.reportDate })
    .from(reportsTable)
    .where(eq(reportsTable.patientId, patientId))
    .orderBy(sql`${reportsTable.reportDate} desc`)
    .limit(1);

  const categoryCountsObj: Record<string, number> = {};
  for (const c of categoryCounts) {
    categoryCountsObj[c.category] = c.count;
  }

  res.json({
    totalReports: reportCount?.count ?? 0,
    totalTests: testStats?.total ?? 0,
    abnormalTests: testStats?.abnormal ?? 0,
    categoryCounts: categoryCountsObj,
    latestReportDate: latestReport?.reportDate ?? null,
  });
});

export default router;
