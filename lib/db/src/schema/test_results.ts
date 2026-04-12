import {
  pgTable,
  text,
  serial,
  timestamp,
  date,
  integer,
  numeric,
  boolean,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { reportsTable } from "./reports";
import { patientsTable } from "./patients";

export const testResultsTable = pgTable("test_results", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id")
    .notNull()
    .references(() => reportsTable.id),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patientsTable.id),
  testName: text("test_name").notNull(),
  testCategory: text("test_category").notNull(),
  value: numeric("value", { precision: 12, scale: 4 }).notNull(),
  unit: text("unit").notNull(),
  referenceMin: numeric("reference_min", { precision: 12, scale: 4 }),
  referenceMax: numeric("reference_max", { precision: 12, scale: 4 }),
  isAbnormal: boolean("is_abnormal").notNull().default(false),
  reportDate: date("report_date").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertTestResultSchema = createInsertSchema(testResultsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertTestResult = z.infer<typeof insertTestResultSchema>;
export type TestResult = typeof testResultsTable.$inferSelect;
