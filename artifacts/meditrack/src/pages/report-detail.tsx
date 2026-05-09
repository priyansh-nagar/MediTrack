import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Redirect, useParams, Link, useLocation } from "wouter";
import { Header } from "@/components/layout/header";
import { useGetReport, useDeleteReport } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, Calendar, Building2, Download, AlertCircle, Trash2, Loader2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";

export default function ReportDetail() {
  const { isAuthenticated } = useAuth();
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [deleting, setDeleting] = useState(false);

  const { data: report, isLoading, error } = useGetReport(id, {
    query: { enabled: !!id && isAuthenticated }
  });

  const deleteReport = useDeleteReport();

  if (!isAuthenticated) {
    return <Redirect to="/" />;
  }

  const handleDelete = () => {
    setDeleting(true);
    deleteReport.mutate(
      { id },
      {
        onSuccess: () => {
          toast({
            title: "Report deleted",
            description: "The report and all its test results have been removed.",
          });
          setLocation("/dashboard");
        },
        onError: () => {
          setDeleting(false);
          toast({
            title: "Delete failed",
            description: "Could not delete this report. Please try again.",
            variant: "destructive",
          });
        },
      }
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      <Header />
      <main className="container mx-auto px-4 mt-8 max-w-4xl space-y-6">

        <div>
          <Link href="/dashboard">
            <Button variant="ghost" className="mb-4 -ml-4 text-gray-500">
              <ArrowLeft className="mr-2 h-4 w-4" /> Back to Dashboard
            </Button>
          </Link>
        </div>

        {isLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-[400px] w-full rounded-xl" />
          </div>
        ) : error ? (
          <Card className="border-destructive">
            <CardContent className="p-6 flex flex-col items-center justify-center text-center">
              <AlertCircle className="h-10 w-10 text-destructive mb-4" />
              <h3 className="text-lg font-bold">Failed to load report</h3>
              <p className="text-gray-500 mt-2">The report could not be found or you don't have access to it.</p>
            </CardContent>
          </Card>
        ) : report ? (
          <>
            <Card className="border-none shadow-sm bg-white overflow-hidden">
              <div className="h-2 bg-gradient-to-r from-blue-500 to-indigo-500"></div>
              <CardContent className="p-6 sm:p-8">
                <div className="flex flex-col sm:flex-row justify-between gap-6">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-gray-900">{report.labName || "Lab Report"}</h1>
                    <div className="flex flex-wrap items-center gap-4 mt-4 text-sm text-gray-600">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-4 w-4" />
                        {format(parseISO(report.reportDate), "MMMM dd, yyyy")}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Building2 className="h-4 w-4" />
                        {report.labName}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-start sm:items-end gap-3">
                    <div className="flex gap-2">
                      <Badge variant="secondary" className="bg-blue-50 text-blue-700 hover:bg-blue-50 border-blue-100 text-sm py-1">
                        {report.testCount} Tests
                      </Badge>
                      {report.abnormalCount > 0 ? (
                        <Badge variant="destructive" className="bg-red-50 text-red-700 hover:bg-red-50 border-red-100 text-sm py-1">
                          {report.abnormalCount} Abnormal
                        </Badge>
                      ) : (
                        <Badge className="bg-green-50 text-green-700 hover:bg-green-50 border-green-100 text-sm py-1">
                          All Normal
                        </Badge>
                      )}
                    </div>

                    <div className="flex gap-2">
                      {report.rawPdfUrl && (
                        <Button variant="outline" size="sm" asChild>
                          <a href={report.rawPdfUrl} target="_blank" rel="noreferrer">
                            <Download className="mr-2 h-4 w-4" /> Original PDF
                          </a>
                        </Button>
                      )}

                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="outline" size="sm" className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 hover:border-red-300">
                            <Trash2 className="mr-2 h-4 w-4" /> Delete
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete this report?</AlertDialogTitle>
                            <AlertDialogDescription>
                              This will permanently delete the <strong>{report.labName}</strong> report
                              from <strong>{format(parseISO(report.reportDate), "MMMM dd, yyyy")}</strong> and
                              all {report.testCount} test results inside it. This cannot be undone — you can
                              re-upload the PDF at any time.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={handleDelete}
                              disabled={deleting}
                              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
                            >
                              {deleting ? (
                                <><Loader2 className="h-4 w-4 animate-spin mr-2" />Deleting...</>
                              ) : (
                                "Delete Report"
                              )}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 bg-gray-50/50 flex justify-between items-center">
                <h3 className="font-semibold text-gray-900">Test Results</h3>
              </div>

              <div className="divide-y divide-gray-100">
                {report.testResults.length > 0 ? (
                  report.testResults.map((test) => (
                    <div key={test.id} className="p-4 sm:p-6 hover:bg-gray-50/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <h4 className="font-medium text-gray-900">{test.testName}</h4>
                          <span className="text-xs text-gray-400 font-medium px-2 py-0.5 bg-gray-100 rounded-full">{test.testCategory}</span>
                        </div>
                        <div className="text-sm text-gray-500 mt-1">
                          Reference Range: {test.referenceMin !== null ? test.referenceMin : "-"} to {test.referenceMax !== null ? test.referenceMax : "-"} {test.unit}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-6 sm:w-1/3 shrink-0">
                        <div className="text-right">
                          <span className={`text-lg font-bold ${test.isAbnormal ? "text-destructive" : "text-gray-900"}`}>
                            {test.value}
                          </span>
                          <span className="text-sm text-gray-500 ml-1">{test.unit}</span>
                        </div>

                        <div className="w-24 flex justify-end">
                          {test.isAbnormal ? (
                            <Badge variant="destructive" className="bg-red-50 text-red-700 hover:bg-red-50 border-red-200">
                              {test.referenceMax !== null && test.value > test.referenceMax ? "High" : "Low"}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-green-50 text-green-700 hover:bg-green-50 border-green-200">
                              Normal
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="p-8 text-center text-gray-500">
                    No individual tests found in this report.
                  </div>
                )}
              </div>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
