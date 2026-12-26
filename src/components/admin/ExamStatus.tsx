const names: Record<string, [string, string]> = {
  draft: ['Draft', 'status-draft'],
  registration_open: ['Registration open', 'status-approved'],
  registration_closed: ['Registration closed', 'status-pending'],
  conducted: ['Exam over', 'status-draft'],
  results_published: ['Results published', 'status-active'],
};

export const ExamStatus = ({ status }: { status: string }) => {
  const [label, look] = names[status] ?? [status.replace(/_/g, ' '), 'status-draft'];
  return <span className={`status-badge whitespace-nowrap ${look}`}>{label}</span>;
};
