import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AdminShell } from "@/components/admin/AdminLayout";
import { PageLoader } from "@/components/PageLoader";
import { adminPages } from "@/lib/adminPages";
import Index from "./pages/Index";
const AdminLogin = lazy(() => import("./pages/AdminLogin"));
const AdminDashboard = lazy(adminPages.AdminDashboard);
const ExamList = lazy(adminPages.ExamList);
const ExamForm = lazy(adminPages.ExamForm);
const ExamDetail = lazy(adminPages.ExamDetail);
const PaperLink = lazy(adminPages.PaperLink);
const RegistrationApproval = lazy(adminPages.RegistrationApproval);
const QuestionManagement = lazy(adminPages.QuestionManagement);
const SmartQuestionPaste = lazy(adminPages.SmartQuestionPaste);
const QuestionGenerator = lazy(adminPages.QuestionGenerator);
const AIQuestionAssistant = lazy(adminPages.AIQuestionAssistant);
const SessionManagement = lazy(adminPages.SessionManagement);
const LiveMonitoring = lazy(adminPages.LiveMonitoring);
const ExamRegistrationWizard = lazy(() => import("./pages/ExamRegistrationWizard"));
const ExamLogin = lazy(() => import("./pages/ExamLogin"));
const ExamLaunch = lazy(() => import("./pages/ExamLaunch"));
const OpenDesktopApp = lazy(() => import("./pages/OpenDesktopApp"));
const ExamInstructions = lazy(() => import("./pages/ExamInstructions"));
const ExamInterface = lazy(() => import("./pages/ExamInterface"));
const ExamSubmitted = lazy(() => import("./pages/ExamSubmitted"));
const Results = lazy(() => import("./pages/Results"));
const ResultLogin = lazy(() => import("./pages/ResultLogin"));
const StudentScorecard = lazy(() => import("./pages/StudentScorecard"));
const ResultsManagement = lazy(adminPages.ResultsManagement);
const ExamResults = lazy(adminPages.ExamResults);
const StudentAnswerReview = lazy(adminPages.StudentAnswerReview);
const TermsAndConditions = lazy(() => import("./pages/TermsAndConditions"));
const RefundPolicy = lazy(() => import("./pages/RefundPolicy"));
const PaymentStatus = lazy(() => import("./pages/PaymentStatus"));
const RegistrationPayment = lazy(() => import("./pages/RegistrationPayment"));
const HallTicket = lazy(() => import("./pages/HallTicket"));
const QuestionAnalytics = lazy(adminPages.QuestionAnalytics);
const OmrScan = lazy(adminPages.OmrScan);
const AdminSettings = lazy(adminPages.AdminSettings);
const AuditLog = lazy(adminPages.AuditLog);
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      {/* v7_startTransition: the old page stays until the next one is ready, without an empty screen between them. */}
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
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
            
            {/* Admin pages, all in one frame */}
            <Route element={<ProtectedRoute requiredRole="admin"><AdminShell /></ProtectedRoute>}>
              <Route path="/admin/dashboard" element={<AdminDashboard />} />
              <Route path="/admin/exams" element={<ExamList />} />
              <Route path="/admin/exams/new" element={<ExamForm />} />
              <Route path="/admin/exams/:id" element={<ExamDetail />} />
              <Route path="/admin/exams/:id/edit" element={<ExamForm />} />
              <Route path="/admin/registrations" element={<RegistrationApproval />} />
              <Route path="/admin/questions" element={<QuestionManagement />} />
              <Route path="/admin/questions/smart-paste" element={<SmartQuestionPaste />} />
              <Route path="/admin/questions/generate" element={<QuestionGenerator />} />
              <Route path="/admin/questions/ai-assistant" element={<AIQuestionAssistant />} />
              <Route path="/admin/results" element={<ResultsManagement />} />
              <Route path="/admin/results/:examId/analytics" element={<QuestionAnalytics />} />
              <Route path="/admin/audit" element={<AuditLog />} />
              <Route path="/admin/settings" element={<AdminSettings />} />
              <Route path="/admin/results/:examId/scan" element={<OmrScan />} />
              <Route path="/admin/results/:examId" element={<ExamResults />} />
              <Route path="/admin/session/:sessionId/review" element={<StudentAnswerReview />} />
              <Route path="/admin/exams/:examId/sessions" element={<SessionManagement />} />
              <Route path="/admin/exams/:examId/monitoring" element={<LiveMonitoring />} />
            </Route>

            {/* Only the paper itself is printed, so it is not in the admin frame. */}
            <Route path="/admin/exams/:id/paper" element={<ProtectedRoute requiredRole="admin"><PaperLink /></ProtectedRoute>} />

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
