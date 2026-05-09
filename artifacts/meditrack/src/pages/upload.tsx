import { useState, useRef } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Redirect, useLocation } from "wouter";
import { Header } from "@/components/layout/header";
import { useUploadPdf } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { UploadCloud, FileText, X, AlertCircle, Loader2, CopyCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";

interface DuplicateInfo {
  existingReportId: number;
  existingReportDate: string;
  existingLabName: string;
}

export default function Upload() {
  const { patientId, isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [duplicate, setDuplicate] = useState<DuplicateInfo | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadPdf = useUploadPdf();

  if (!isAuthenticated || !patientId) {
    return <Redirect to="/" />;
  }

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile.type === "application/pdf") {
        setFile(droppedFile);
      } else {
        toast({
          title: "Invalid file type",
          description: "Please upload a PDF file.",
          variant: "destructive"
        });
      }
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const handleUpload = () => {
    if (!file || !patientId) return;
    setDuplicate(null);

    uploadPdf.mutate(
      { data: { file, patientId } },
      {
        onSuccess: (data) => {
          toast({
            title: "Report uploaded successfully!",
            description: `Found ${data.parsedCount} tests.`,
          });
          setLocation(`/report/${data.reportId}`);
        },
        onError: (err: unknown) => {
          const body = (err as { response?: { data?: { error?: string; existingReportId?: number; existingReportDate?: string; existingLabName?: string } } })?.response?.data;
          if (body?.error === "duplicate") {
            setDuplicate({
              existingReportId: body.existingReportId!,
              existingReportDate: body.existingReportDate!,
              existingLabName: body.existingLabName!,
            });
          }
        }
      }
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      <Header />
      <main className="container mx-auto px-4 mt-8 max-w-2xl">
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight text-gray-900">Upload Lab Report</h1>
          <p className="text-gray-500 mt-2">Upload your PDF lab report to automatically extract and track your test results.</p>
        </div>

        {duplicate && (
          <Alert className="mb-6 border-amber-300 bg-amber-50 text-amber-900">
            <CopyCheck className="h-4 w-4 text-amber-600" />
            <AlertTitle className="text-amber-800">Already uploaded</AlertTitle>
            <AlertDescription className="text-amber-700">
              This exact report ({duplicate.existingLabName},{" "}
              {new Date(duplicate.existingReportDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })})
              {" "}was already uploaded.{" "}
              <button
                className="underline font-medium hover:no-underline"
                onClick={() => setLocation(`/report/${duplicate.existingReportId}`)}
              >
                View it here
              </button>
            </AlertDescription>
          </Alert>
        )}

        {uploadPdf.isError && !duplicate && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Upload failed</AlertTitle>
            <AlertDescription>
              We couldn't process this report. Please ensure it's a valid lab report PDF and try again.
            </AlertDescription>
          </Alert>
        )}

        <Card className="overflow-hidden border-2 border-dashed bg-white">
          <CardContent className="p-0">
            {!file ? (
              <div 
                className={`relative p-12 flex flex-col items-center justify-center transition-colors ${dragActive ? 'bg-blue-50/50 border-blue-500' : 'hover:bg-gray-50'}`}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
              >
                <div className="h-20 w-20 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mb-6">
                  <UploadCloud className="h-10 w-10" />
                </div>
                <h3 className="text-xl font-semibold mb-2 text-gray-900">Drag & drop your PDF here</h3>
                <p className="text-gray-500 mb-6 text-center max-w-sm">
                  We support reports from major Indian labs like Lal PathLabs, Thyrocare, SRL, and more.
                </p>
                <Button onClick={() => inputRef.current?.click()} variant="outline" size="lg">
                  Browse Files
                </Button>
                <input 
                  ref={inputRef}
                  type="file" 
                  className="hidden" 
                  accept=".pdf"
                  onChange={handleChange}
                />
              </div>
            ) : (
              <div className="p-8">
                <div className="bg-gray-50 rounded-xl p-4 flex items-center justify-between border border-gray-200">
                  <div className="flex items-center gap-4">
                    <div className="h-12 w-12 bg-red-100 text-red-600 rounded-lg flex items-center justify-center shrink-0">
                      <FileText className="h-6 w-6" />
                    </div>
                    <div className="overflow-hidden">
                      <h4 className="font-medium text-gray-900 truncate max-w-[200px] sm:max-w-xs">{file.name}</h4>
                      <p className="text-sm text-gray-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                    </div>
                  </div>
                  {!uploadPdf.isPending && (
                    <Button variant="ghost" size="icon" onClick={() => setFile(null)} className="text-gray-400 hover:text-gray-600">
                      <X className="h-5 w-5" />
                    </Button>
                  )}
                </div>

                <div className="mt-8 flex flex-col items-center">
                  {uploadPdf.isPending ? (
                    <div className="flex flex-col items-center gap-4">
                      <Loader2 className="h-8 w-8 animate-spin text-primary" />
                      <div className="text-center">
                        <p className="font-medium text-gray-900">Analyzing your report...</p>
                        <p className="text-sm text-gray-500 mt-1">This usually takes about 10-15 seconds.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full flex gap-3">
                      <Button variant="outline" className="flex-1" onClick={() => setFile(null)}>Cancel</Button>
                      <Button className="flex-1" onClick={handleUpload}>Process Report</Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
