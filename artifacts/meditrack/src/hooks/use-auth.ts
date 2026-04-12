import { useState, useEffect } from "react";
import { useLocation } from "wouter";

export function useAuth() {
  const [patientId, setPatientId] = useState<string | null>(null);
  const [, setLocation] = useLocation();

  useEffect(() => {
    const id = localStorage.getItem("meditrack_patient_id");
    setPatientId(id);
  }, []);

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
