import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Redirect, Link } from "wouter";
import { Header } from "@/components/layout/header";
import { useGetTimeline, useListReports, useGetTestSummary, useCreateShareToken } from "@workspace/api-client-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Share, Plus, FileText, ChevronRight, AlertCircle, CheckCircle2, Clock, Activity, ShieldCheck } from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, ReferenceArea, Dot } from "recharts";
import { format, parseISO } from "date-fns";
import { GetTimelineCategory } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";

export default function Dashboard() {
  const { patientId, isAuthenticated } = useAuth();
  const [category, setCategory] = useState<GetTimelineCategory>("all");
  const [isShareOpen, setIsShareOpen] = useState(false);
  const { toast } = useToast();

  // All hooks must be called unconditionally before any early returns
  const { data: timeline, isLoading: isTimelineLoading } = useGetTimeline(
    { patientId: patientId ?? "", category: category === "all" ? undefined : category },
    { query: { enabled: !!patientId } }
  );

  const { data: reports, isLoading: isReportsLoading } = useListReports(
    { patientId: patientId ?? "" },
    { query: { enabled: !!patientId } }
  );

  const { data: summary, isLoading: isSummaryLoading } = useGetTestSummary(
    { patientId: patientId ?? "" },
    { query: { enabled: !!patientId } }
  );

  const createShareToken = useCreateShareToken();

  if (!isAuthenticated || !patientId) {
    return <Redirect to="/" />;
  }

  const handleShare = () => {
    createShareToken.mutate(
      { data: { patientId } },
      {
        onSuccess: (data) => {
          navigator.clipboard.writeText(data.shareUrl);
          toast({
            title: "Link copied!",
            description: "Share link has been copied to your clipboard.",
          });
          setIsShareOpen(false);
        },
        onError: () => {
          toast({
            title: "Failed to generate link",
            description: "Please try again later.",
            variant: "destructive",
          });
        }
      }
    );
  };

  const CustomDot = (props: any) => {
    const { cx, cy, payload } = props;
    if (!cx || !cy) return null;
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
      <Header />
      <main className="container mx-auto px-4 mt-8 max-w-5xl space-y-8">
        
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">Your Health Overview</h1>
            <p className="text-gray-500 mt-1">Track your lab results over time</p>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setIsShareOpen(true)}>
              <Share className="mr-2 h-4 w-4" /> Share with Doctor
            </Button>
            <Link href="/upload" className="flex-1 sm:flex-none">
              <Button className="w-full">
                <Plus className="mr-2 h-4 w-4" /> Upload Report
              </Button>
            </Link>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-6 flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                <FileText className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">Total Reports</p>
                {isSummaryLoading ? <Skeleton className="h-8 w-16 mt-1" /> : (
                  <h3 className="text-2xl font-bold">{summary?.totalReports || 0}</h3>
                )}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6 flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertCircle className="h-6 w-6 text-destructive" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">Tests out of range</p>
                {isSummaryLoading ? <Skeleton className="h-8 w-16 mt-1" /> : (
                  <h3 className="text-2xl font-bold">{summary?.abnormalTests || 0}</h3>
                )}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-6 flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-success/10 flex items-center justify-center">
                <CheckCircle2 className="h-6 w-6 text-success" />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-500">Normal tests</p>
                {isSummaryLoading ? <Skeleton className="h-8 w-16 mt-1" /> : (
                  <h3 className="text-2xl font-bold">{((summary?.totalTests || 0) - (summary?.abnormalTests || 0))}</h3>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Chart Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">Trends</h2>
          </div>
          <div className="w-full overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0">
            <Tabs value={category} onValueChange={(v) => setCategory(v as GetTimelineCategory)} className="w-max sm:w-full">
              <TabsList className="bg-white border mb-4">
                <TabsTrigger value="all">All Tests</TabsTrigger>
                <TabsTrigger value="diabetes">Diabetes</TabsTrigger>
                <TabsTrigger value="thyroid">Thyroid</TabsTrigger>
                <TabsTrigger value="cbc">Blood Count</TabsTrigger>
                <TabsTrigger value="kidney">Kidney</TabsTrigger>
                <TabsTrigger value="liver">Liver</TabsTrigger>
                <TabsTrigger value="vitamins">Vitamins</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="grid grid-cols-1 gap-6">
            {isTimelineLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-[300px] w-full rounded-xl" />
              </div>
            ) : timeline && timeline.length > 0 ? (
              timeline.map((series, i) => (
                <Card key={i} className="overflow-hidden">
                  <CardHeader className="bg-gray-50/50 border-b pb-4">
                    <CardTitle className="text-lg">{series.testName}</CardTitle>
                    <CardDescription>
                      Reference Range: {series.referenceMin ?? "-"} - {series.referenceMax ?? "-"} {series.unit}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-6">
                    <div className="h-[250px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={series.dataPoints} margin={{ top: 20, right: 20, left: 0, bottom: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                          <XAxis 
                            dataKey="date" 
                            tickFormatter={(v) => format(parseISO(v), "MMM dd")} 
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
                            animationDuration={1000}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              ))
            ) : (
              <Card className="bg-gray-50 border-dashed border-2">
                <CardContent className="flex flex-col items-center justify-center p-12 text-center">
                  <Activity className="h-12 w-12 text-gray-300 mb-4" />
                  <h3 className="text-lg font-medium text-gray-900">No trend data yet</h3>
                  <p className="text-gray-500 max-w-sm mt-1">
                    Upload your lab reports to start seeing your health trends over time.
                  </p>
                  <Link href="/upload" className="mt-4">
                    <Button variant="outline">Upload first report</Button>
                  </Link>
                </CardContent>
              </Card>
            )}
          </div>
        </div>

        {/* Recent Reports Section */}
        <div className="space-y-4">
          <h2 className="text-xl font-semibold">Past Reports</h2>
          <div className="grid gap-3">
            {isReportsLoading ? (
              Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)
            ) : reports && reports.length > 0 ? (
              reports.map((report) => (
                <Link key={report.id} href={`/report/${report.id}`}>
                  <Card className="group hover:border-primary/50 hover:shadow-sm transition-all cursor-pointer">
                    <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="h-10 w-10 rounded-full bg-blue-50 flex items-center justify-center shrink-0">
                          <FileText className="h-5 w-5 text-blue-500" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-gray-900 group-hover:text-primary transition-colors">
                            {report.labName || "Lab Report"}
                          </h3>
                          <div className="flex items-center gap-2 text-sm text-gray-500 mt-1">
                            <Clock className="h-3.5 w-3.5" />
                            {format(parseISO(report.reportDate), "MMMM dd, yyyy")}
                            <span className="text-gray-300">&bull;</span>
                            <span>{report.testCount} tests</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        {report.abnormalCount > 0 ? (
                          <Badge variant="destructive" className="hidden sm:inline-flex bg-red-100 text-red-700 hover:bg-red-100 border-red-200">
                            {report.abnormalCount} Abnormal
                          </Badge>
                        ) : report.parsedStatus === "success" && report.testCount > 0 ? (
                          <Badge variant="secondary" className="hidden sm:inline-flex bg-green-100 text-green-700 hover:bg-green-100 border-green-200">
                            All Normal
                          </Badge>
                        ) : report.parsedStatus === "pending" ? (
                          <Badge variant="outline" className="hidden sm:inline-flex bg-amber-50 text-amber-700 border-amber-200">
                            Processing
                          </Badge>
                        ) : null}
                        <ChevronRight className="h-5 w-5 text-gray-400 group-hover:text-primary group-hover:translate-x-1 transition-all" />
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              ))
            ) : (
              <div className="text-center p-8 border rounded-xl bg-white">
                <p className="text-gray-500">No reports found.</p>
              </div>
            )}
          </div>
        </div>

      </main>

      <Dialog open={isShareOpen} onOpenChange={setIsShareOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Share with your Doctor</DialogTitle>
            <DialogDescription>
              Create a secure link to share your health timeline and recent reports with your doctor. The link will automatically expire in 24 hours.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="bg-blue-50 p-4 rounded-lg flex gap-3 text-blue-800 text-sm">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <p>Your doctor will only see your first name, test timeline, and recent results. They cannot edit your data.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsShareOpen(false)}>Cancel</Button>
            <Button onClick={handleShare} disabled={createShareToken.isPending}>
              {createShareToken.isPending ? "Generating..." : "Generate Share Link"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
