import { useState } from "react";
import { useLocation } from "wouter";

export function useAuth() {
  const [patientId, setPatientId] = useState<string | null>(
    () => localStorage.getItem("meditrack_patient_id")
  );
  const [, setLocation] = useLocation();

  const login = (id: string) => {
    localStorage.setItem("meditrack_patient_id", id);
    setPatientId(id);
    setLocation("/dashboard");
  };

  const logout = () => {
    localStorage.removeItem("meditrack_patient_id");
    setPatientId(null);
    setLocation("/");
  };

  return { patientId, login, logout, isAuthenticated: !!patientId };
}
