import {
  pgTable,
  text,
  serial,
  timestamp,
  date,
  integer,
  pgEnum,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { patientsTable } from "./patients";

export const parsedStatusEnum = pgEnum("parsed_status", [
  "pending",
  "success",
  "failed",
]);

export const reportsTable = pgTable("reports", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id")
    .notNull()
    .references(() => patientsTable.id),
  labName: text("lab_name").notNull(),
  reportDate: date("report_date").notNull(),
  rawPdfUrl: text("raw_pdf_url"),
  fileHash: text("file_hash"),
  parsedStatus: parsedStatusEnum("parsed_status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertReportSchema = createInsertSchema(reportsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertReport = z.infer<typeof insertReportSchema>;
export type Report = typeof reportsTable.$inferSelect;
