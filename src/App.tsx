import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Index from "./pages/Index";
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const ExamList = lazy(() => import("./pages/admin/ExamList"));
const ExamForm = lazy(() => import("./pages/admin/ExamForm"));
const ExamDetail = lazy(() => import("./pages/admin/ExamDetail"));
const RegistrationApproval = lazy(() => import("./pages/admin/RegistrationApproval"));
const QuestionManagement = lazy(() => import("@/pages/admin/QuestionManagement"));
const SmartQuestionPaste = lazy(() => import("@/pages/admin/SmartQuestionPaste"));
const QuestionGenerator = lazy(() => import("@/pages/admin/QuestionGenerator"));
const AIQuestionAssistant = lazy(() => import("@/pages/admin/AIQuestionAssistant"));
const SessionManagement = lazy(() => import("./pages/admin/SessionManagement"));
const LiveMonitoring = lazy(() => import("./pages/admin/LiveMonitoring"));
const ExamRegistrationWizard = lazy(() => import("./pages/ExamRegistrationWizard"));
const ExamLogin = lazy(() => import("./pages/ExamLogin"));
const ExamLaunch = lazy(() => import("./pages/ExamLaunch"));
const OpenDesktopApp = lazy(() => import("./pages/OpenDesktopApp"));
const ExamInstructions = lazy(() => import("./pages/ExamInstructions"));
const ExamInterface = lazy(() => import("./pages/ExamInterface"));
const ExamResult = lazy(() => import("./pages/ExamResult"));
const ExamSubmitted = lazy(() => import("./pages/ExamSubmitted"));
const Results = lazy(() => import("./pages/Results"));
const ResultLogin = lazy(() => import("./pages/ResultLogin"));
const StudentScorecard = lazy(() => import("./pages/StudentScorecard"));
const ResultsManagement = lazy(() => import("./pages/admin/ResultsManagement"));
const ExamResults = lazy(() => import("./pages/admin/ExamResults"));
const StudentAnswerReview = lazy(() => import("./pages/admin/StudentAnswerReview"));
const TermsAndConditions = lazy(() => import("./pages/TermsAndConditions"));
const RefundPolicy = lazy(() => import("./pages/RefundPolicy"));
const PaymentStatus = lazy(() => import("./pages/PaymentStatus"));
const RegistrationPayment = lazy(() => import("./pages/RegistrationPayment"));
const HallTicket = lazy(() => import("./pages/HallTicket"));
const QuestionAnalytics = lazy(() => import("./pages/admin/QuestionAnalytics"));
const AuditLog = lazy(() => import("./pages/admin/AuditLog"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center" role="status" aria-label="Loading">
    <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
  </div>
);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<Index />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/exam/:examId/register" element={<ExamRegistrationWizard />} />
            <Route path="/exam/:examId/login" element={<ExamLogin />} />
            <Route path="/exam/:examId/launch" element={<ExamLaunch />} />
            <Route path="/open" element={<OpenDesktopApp />} />
            <Route path="/exam/:examId/instructions" element={<ExamInstructions />} />
            <Route path="/exam/:examId/take" element={<ExamInterface />} />
            <Route path="/exam/:examId/result" element={<ExamResult />} />
            <Route path="/exam/:examId/hall-ticket" element={<HallTicket />} />
            <Route path="/exam/:examId/submitted" element={<ExamSubmitted />} />
            
            {/* Public Results Routes */}
            <Route path="/results" element={<Results />} />
            <Route path="/results/:examId/login" element={<ResultLogin />} />
            <Route path="/results/:examId/scorecard" element={<StudentScorecard />} />
            
            {/* Policy Pages */}
            <Route path="/terms" element={<TermsAndConditions />} />
            <Route path="/refund-policy" element={<RefundPolicy />} />
            <Route path="/payment-status" element={<PaymentStatus />} />
            <Route path="/registration-payment/:registrationId" element={<RegistrationPayment />} />
            
            {/* Protected Admin Routes */}
            <Route
              path="/admin/dashboard"
              element={
                <ProtectedRoute requiredRole="admin">
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/exams"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ExamList />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/exams/new"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ExamForm />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/exams/:id"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ExamDetail />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/exams/:id/edit"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ExamForm />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/registrations"
              element={
                <ProtectedRoute requiredRole="admin">
                  <RegistrationApproval />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/questions"
              element={
                <ProtectedRoute requiredRole="admin">
                  <QuestionManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/questions/smart-paste"
              element={
                <ProtectedRoute requiredRole="admin">
                  <SmartQuestionPaste />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/questions/generate"
              element={
                <ProtectedRoute requiredRole="admin">
                  <QuestionGenerator />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/questions/ai-assistant"
              element={
                <ProtectedRoute requiredRole="admin">
                  <AIQuestionAssistant />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/results"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ResultsManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/results/:examId/analytics"
              element={
                <ProtectedRoute requiredRole="admin">
                  <QuestionAnalytics />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/audit"
              element={
                <ProtectedRoute requiredRole="admin">
                  <AuditLog />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/results/:examId"
              element={
                <ProtectedRoute requiredRole="admin">
                  <ExamResults />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/session/:sessionId/review"
              element={
                <ProtectedRoute requiredRole="admin">
                  <StudentAnswerReview />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/exams/:examId/sessions"
              element={
                <ProtectedRoute requiredRole="admin">
                  <SessionManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/exams/:examId/monitoring"
              element={
                <ProtectedRoute requiredRole="admin">
                  <LiveMonitoring />
                </ProtectedRoute>
              }
            />
            
            {/* Catch-all */}
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </ErrorBoundary>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
