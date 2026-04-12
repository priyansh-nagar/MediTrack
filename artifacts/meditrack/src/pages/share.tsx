import { useParams, Link } from "wouter";
import { useGetShareData } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Activity, AlertCircle, Clock, ShieldCheck, FileText } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format, parseISO, formatDistanceToNow } from "date-fns";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, ReferenceArea } from "recharts";

export default function Share() {
  const params = useParams();
  const token = params.token || "";
  
  const { data: shareData, isLoading, error } = useGetShareData(token, {
    query: { enabled: !!token, retry: false }
  });

  const CustomDot = (props: any) => {
    const { cx, cy, payload } = props;
    if (!cx || cy == null) return null;
    return (
      <circle
        cx={cx}
        cy={cy}
        r={4}
        stroke="white"
        strokeWidth={2}
        fill={payload.isAbnormal ? "hsl(var(--destructive))" : "hsl(var(--success))"}
      />
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <header className="bg-white border-b border-gray-100 py-4 sticky top-0 z-10">
        <div className="container mx-auto px-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-primary">
            <Activity className="h-6 w-6" />
            <span className="font-bold text-xl tracking-tight text-gray-900">MediTrack</span>
          </div>
          {shareData && (
            <div className="flex items-center gap-2 text-sm text-gray-500 bg-gray-50 px-3 py-1.5 rounded-full border border-gray-100">
              <Clock className="h-4 w-4" />
              Expires {formatDistanceToNow(parseISO(shareData.expiresAt), { addSuffix: true })}
            </div>
          )}
        </div>
      </header>

      <main className="container mx-auto px-4 mt-8 max-w-4xl space-y-8">
        {isLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-[400px] w-full rounded-xl" />
          </div>
        ) : error ? (
          <Card className="border-destructive/50 bg-red-50/50">
            <CardContent className="p-8 flex flex-col items-center justify-center text-center">
              <AlertCircle className="h-12 w-12 text-destructive mb-4" />
              <h2 className="text-xl font-bold text-gray-900">Link Expired or Invalid</h2>
              <p className="text-gray-600 mt-2 max-w-md">
                This secure share link has expired or doesn't exist. Please ask the patient to generate a new link.
              </p>
            </CardContent>
          </Card>
        ) : shareData ? (
          <>
            <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-6 flex items-start sm:items-center gap-4">
              <div className="h-12 w-12 bg-white rounded-full flex items-center justify-center shadow-sm shrink-0 border border-blue-100">
                <ShieldCheck className="h-6 w-6 text-blue-600" />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-gray-900">Health Record for {shareData.patientFirstName}</h1>
                <p className="text-gray-600 mt-1">This is a read-only view of the patient's lab history.</p>
              </div>
            </div>

            <div className="space-y-4">
              <h2 className="text-xl font-bold border-b pb-2">Longitudinal Trends</h2>
              {shareData.timeline.length > 0 ? (
                <div className="grid gap-6">
                  {shareData.timeline.map((series, i) => (
                    <Card key={i} className="overflow-hidden shadow-sm">
                      <CardHeader className="bg-gray-50/50 border-b pb-4 py-4">
                        <CardTitle className="text-base">{series.testName}</CardTitle>
                        <CardDescription>
                          Range: {series.referenceMin ?? "-"} - {series.referenceMax ?? "-"} {series.unit}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="p-6">
                        <div className="h-[250px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={series.dataPoints} margin={{ top: 20, right: 20, left: 0, bottom: 20 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                              <XAxis 
                                dataKey="date" 
                                tickFormatter={(v) => format(parseISO(v), "MMM dd, yy")} 
                                stroke="#9CA3AF"
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                                dy={10}
                              />
                              <YAxis 
                                stroke="#9CA3AF" 
                                fontSize={12} 
                                tickLine={false}
                                axisLine={false}
                                domain={['auto', 'auto']}
                                dx={-10}
                              />
                              <RechartsTooltip 
                                labelFormatter={(v) => format(parseISO(v as string), "MMMM dd, yyyy")}
                                contentStyle={{ borderRadius: '8px', border: '1px solid #E5E7EB', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                              />
                              {series.referenceMin !== null && series.referenceMax !== null && (
                                <ReferenceArea 
                                  y1={series.referenceMin} 
                                  y2={series.referenceMax} 
                                  fill="hsl(var(--success))" 
                                  fillOpacity={0.05} 
                                />
                              )}
                              {series.referenceMax !== null && (
                                <ReferenceArea 
                                  y1={series.referenceMax} 
                                  fill="hsl(var(--destructive))" 
                                  fillOpacity={0.03} 
                                />
                              )}
                              {series.referenceMin !== null && (
                                <ReferenceArea 
                                  y2={series.referenceMin} 
                                  fill="hsl(var(--destructive))" 
                                  fillOpacity={0.03} 
                                />
                              )}
                              <Line 
                                type="monotone" 
                                dataKey="value" 
                                stroke="hsl(var(--primary))" 
                                strokeWidth={2}
                                dot={<CustomDot />}
                                activeDot={{ r: 6, strokeWidth: 0, fill: "hsl(var(--primary))" }}
                                animationDuration={0}
                              />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : (
                <Card>
                  <CardContent className="p-8 text-center text-gray-500">
                    No trend data available.
                  </CardContent>
                </Card>
              )}
            </div>

            <div className="space-y-4">
              <h2 className="text-xl font-bold border-b pb-2">Recent Reports</h2>
              <div className="grid gap-4">
                {shareData.recentReports.map((report) => (
                  <Card key={report.id} className="shadow-sm">
                    <CardHeader className="bg-gray-50/50 border-b py-4">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-3">
                          <FileText className="h-5 w-5 text-gray-400" />
                          <div>
                            <CardTitle className="text-base">{report.labName}</CardTitle>
                            <CardDescription>{format(parseISO(report.reportDate), "MMMM dd, yyyy")}</CardDescription>
                          </div>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="p-0">
                      <div className="divide-y divide-gray-100">
                        {report.testResults.map((test) => (
                          <div key={test.id} className="p-4 flex items-center justify-between">
                            <div>
                              <div className="font-medium text-sm text-gray-900">{test.testName}</div>
                              <div className="text-xs text-gray-500">Ref: {test.referenceMin ?? "-"} - {test.referenceMax ?? "-"} {test.unit}</div>
                            </div>
                            <div className="text-right flex items-center gap-4">
                              <div className={`font-bold ${test.isAbnormal ? "text-destructive" : "text-gray-900"}`}>
                                {test.value} <span className="text-sm font-normal text-gray-500 ml-1">{test.unit}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
