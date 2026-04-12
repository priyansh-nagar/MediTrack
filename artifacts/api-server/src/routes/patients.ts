import { Router } from "express";
import type { IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, patientsTable } from "@workspace/db";
import { UpsertPatientBody } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/patients/me", async (req, res): Promise<void> => {
  const patientId = req.query.patientId;
  if (!patientId) {
    res.status(400).json({ error: "patientId query param required" });
    return;
  }

  const id = parseInt(String(patientId), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid patientId" });
    return;
  }

  const [patient] = await db
    .select()
    .from(patientsTable)
    .where(eq(patientsTable.id, id));

  if (!patient) {
    res.status(404).json({ error: "Patient not found" });
    return;
  }

  res.json({
    id: patient.id,
    phone: patient.phone,
    name: patient.name,
    dateOfBirth: patient.dateOfBirth,
    createdAt: patient.createdAt,
  });
});

router.put("/patients/me", async (req, res): Promise<void> => {
  const parsed = UpsertPatientBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { phone, name, dateOfBirth } = parsed.data;

  const existing = await db
    .select()
    .from(patientsTable)
    .where(eq(patientsTable.phone, phone));

  let patient;
  if (existing.length > 0) {
    const [updated] = await db
      .update(patientsTable)
      .set({ name, dateOfBirth: dateOfBirth ?? null })
      .where(eq(patientsTable.phone, phone))
      .returning();
    patient = updated;
  } else {
    const [created] = await db
      .insert(patientsTable)
      .values({ phone, name, dateOfBirth: dateOfBirth ?? null })
      .returning();
    patient = created;
  }

  res.json({
    id: patient.id,
    phone: patient.phone,
    name: patient.name,
    dateOfBirth: patient.dateOfBirth,
    createdAt: patient.createdAt,
  });
});

export default router;
