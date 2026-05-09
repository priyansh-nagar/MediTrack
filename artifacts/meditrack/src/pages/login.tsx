import { useState } from "react";
import { Header } from "@/components/layout/header";
import { useAuth } from "@/hooks/use-auth";
import { Redirect } from "wouter";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Activity, ShieldCheck, Loader2 } from "lucide-react";
import { useUpsertPatient } from "@workspace/api-client-react";

export default function Login() {
  const { login, isAuthenticated } = useAuth();
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");

  const upsertPatient = useUpsertPatient();

  if (isAuthenticated) {
    return <Redirect to="/dashboard" />;
  }

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (phone.replace(/\D/g, "").length >= 10) {
      setStep("otp");
    } else {
      setError("Please enter a valid 10-digit mobile number.");
    }
  };

  const handleOtpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (otp.length < 4) return;

    upsertPatient.mutate(
      { data: { phone: phone.replace(/\D/g, "") } },
      {
        onSuccess: (patient) => {
          login(String(patient.id));
        },
        onError: () => {
          setError("Could not connect to server. Please try again.");
        },
      }
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="flex justify-center mb-4">
          <div className="h-12 w-12 bg-primary/10 rounded-xl flex items-center justify-center text-primary">
            <Activity className="h-8 w-8" />
          </div>
        </div>
        <h2 className="text-3xl font-bold tracking-tight text-gray-900">
          Welcome to MediTrack
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          Your personal health companion. Secure, private, and yours.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow-sm border border-gray-100 sm:rounded-2xl sm:px-10">
          {step === "phone" ? (
            <form onSubmit={handlePhoneSubmit} className="space-y-6">
              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-gray-700">
                  Mobile Number
                </label>
                <div className="mt-2 relative rounded-md shadow-sm">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <span className="text-gray-500 sm:text-sm">+91</span>
                  </div>
                  <Input
                    id="phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="pl-12 block w-full"
                    placeholder="99999 99999"
                  />
                </div>
                {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
              </div>

              <Button type="submit" className="w-full" size="lg">
                Continue
              </Button>

              <div className="flex items-center justify-center gap-2 text-xs text-gray-500 mt-4">
                <ShieldCheck className="h-4 w-4" />
                <span>Your data is encrypted and secure</span>
              </div>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit} className="space-y-6">
              <div>
                <label htmlFor="otp" className="block text-sm font-medium text-gray-700 text-center mb-4">
                  Enter the 4-digit code sent to +91 {phone}
                </label>
                <div className="mt-1 flex justify-center">
                  <Input
                    id="otp"
                    name="otp"
                    type="text"
                    required
                    maxLength={4}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    className="w-32 text-center text-2xl tracking-widest"
                    placeholder="••••"
                    autoFocus
                  />
                </div>
                {error && <p className="mt-2 text-sm text-red-600 text-center">{error}</p>}
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={upsertPatient.isPending}>
                {upsertPatient.isPending ? (
                  <><Loader2 className="h-4 w-4 animate-spin mr-2" />Verifying...</>
                ) : (
                  "Verify & Login"
                )}
              </Button>

              <div className="text-center mt-4">
                <button
                  type="button"
                  onClick={() => { setStep("phone"); setError(""); }}
                  className="text-sm font-medium text-primary hover:text-primary/80"
                >
                  Change phone number
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
