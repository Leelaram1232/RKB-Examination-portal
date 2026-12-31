/** The admin pages. Each is loaded when it is needed, or quietly before that, so a click opens it at once. */
export const adminPages = {
  AdminDashboard: () => import('@/pages/AdminDashboard'),
  ExamList: () => import('@/pages/admin/ExamList'),
  ExamForm: () => import('@/pages/admin/ExamForm'),
  ExamDetail: () => import('@/pages/admin/ExamDetail'),
  PaperLink: () => import('@/components/admin/DownloadPaper').then((m) => ({ default: m.PaperLink })),
  RegistrationApproval: () => import('@/pages/admin/RegistrationApproval'),
  QuestionManagement: () => import('@/pages/admin/QuestionManagement'),
  SmartQuestionPaste: () => import('@/pages/admin/SmartQuestionPaste'),
  QuestionGenerator: () => import('@/pages/admin/QuestionGenerator'),
  AIQuestionAssistant: () => import('@/pages/admin/AIQuestionAssistant'),
  SessionManagement: () => import('@/pages/admin/SessionManagement'),
  LiveMonitoring: () => import('@/pages/admin/LiveMonitoring'),
  ResultsManagement: () => import('@/pages/admin/ResultsManagement'),
  ExamResults: () => import('@/pages/admin/ExamResults'),
  OmrScan: () => import('@/pages/admin/OmrScan'),
  StudentAnswerReview: () => import('@/pages/admin/StudentAnswerReview'),
  QuestionAnalytics: () => import('@/pages/admin/QuestionAnalytics'),
  AdminSettings: () => import('@/pages/admin/AdminSettings'),
  AuditLog: () => import('@/pages/admin/AuditLog'),
};

/** One after the other, so it never slows down what the admin is doing. */
export async function loadAdminPagesQuietly() {
  for (const load of Object.values(adminPages)) {
    await new Promise((r) => setTimeout(r, 150));
    try { await load(); } catch { return; } // no connection: the page loads when it is opened
  }
}
