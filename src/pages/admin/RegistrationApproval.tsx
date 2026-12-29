import { useEffect, useState } from 'react';
import { StorageImage } from '@/lib/storageUrl';
import { CheckCircle, XCircle, Power, RefreshCw, Download, MoreHorizontal } from 'lucide-react';
import { downloadCsv } from '@/lib/downloadCsv';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { GoldBar } from '@/components/motion/GoldBar';
import { SwipeRow } from '@/components/admin/SwipeRow';
import { approveNow } from '@/lib/approve';
import { useOnReturn } from '@/hooks/useOnReturn';
import { Details } from '@/components/Details';
import { longDate, shortDate } from '@/lib/dates';
import { supabase, invokeExternalFunction } from '@/lib/supabase';
import { toast } from 'sonner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { useSearchParams } from 'react-router-dom';
import { allRows, rowsFor, chunks } from '@/lib/rows';
import { Loading } from '@/components/Loading';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';

// Interface for registration with profile data joined
interface Registration {
  id: string;
  exam_id: string | null;
  student_id: string | null;
  registration_number: string | null;
  created_at: string;
  approval_status: 'pending' | 'approved' | 'rejected';
  approval_remarks: string | null;
  approved_at: string | null;
  exam_login_enabled: boolean;
  exam_password: string | null;
  payment_status: string | null;
  payment_amount: number | null;
  transaction_id: string | null;
  photo_url: string | null;
  signature_url: string | null;
  cashfree_order_id: string | null;
  // Student details from profiles table (joined)
  full_name: string;
  email: string;
  mobile: string | null;
  gender: string | null;
  date_of_birth: string | null;
  class: string | null;
  school_name: string | null;
  board: string | null;
  academic_year: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  percentage: number | null;
  // Exam details (joined)
  exams: {
    exam_name: string;
    exam_code: string;
    exam_date: string;
    notify_on_approval: boolean;
  } | null;
}

const PAGE = 100; // rows shown at a time

/** A fee is due and has not arrived. */
const unpaid = (r: Registration) => Number(r.payment_amount) > 0 && ['pending', 'failed'].includes(r.payment_status || '');

const paymentNames: Record<string, string> = { completed: 'Paid', success: 'Paid', pending: 'Not paid', failed: 'Payment failed', refunded: 'Refunded', not_required: 'Free' };

const CSV_COLUMNS: Parameters<typeof downloadCsv<Registration>>[2] = [
  { header: 'Registration No', value: (r) => r.registration_number },
  { header: 'Name', value: (r) => r.full_name },
  { header: 'Email', value: (r) => r.email },
  { header: 'Mobile', value: (r) => r.mobile },
  { header: 'Gender', value: (r) => r.gender },
  { header: 'Date of birth', value: (r) => r.date_of_birth },
  { header: 'Class', value: (r) => r.class },
  { header: 'School', value: (r) => r.school_name },
  { header: 'Board', value: (r) => r.board },
  { header: 'City', value: (r) => r.city },
  { header: 'State', value: (r) => r.state },
  { header: 'Exam', value: (r) => r.exams?.exam_name },
  { header: 'Status', value: (r) => r.approval_status },
  { header: 'Payment', value: (r) => r.payment_status },
  { header: 'Amount', value: (r) => r.payment_amount },
  { header: 'Transaction', value: (r) => r.transaction_id },
  { header: 'Login enabled', value: (r) => (r.exam_login_enabled ? 'yes' : 'no') },
  { header: 'Registered at', value: (r) => r.created_at },
];

const RegistrationApproval = () => {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedRegistration, setSelectedRegistration] = useState<Registration | null>(null);
  const [showDetailsDialog, setShowDetailsDialog] = useState(false);
  const [showActionDialog, setShowActionDialog] = useState(false);
  const [actionType, setActionType] = useState<'approve' | 'reject'>('approve');
  const [remarks, setRemarks] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [params, setParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(params.get('q') ?? '');
  const asked = params.get('q');
  useEffect(() => { if (asked !== null) setSearchQuery(asked); }, [asked]); // from the search of all pages
  const statusFilter = params.get('status') || 'all';
  const examFilter = params.get('exam') || 'all';
  const setFilter = (key: 'status' | 'exam', value: string) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
    setSelectedIds(new Set());
    setLimit(PAGE);
  };
  const [limit, setLimit] = useState(PAGE);
  const [exams, setExams] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkActionDialog, setShowBulkActionDialog] = useState(false);
  const [bulkActionType, setBulkActionType] = useState<'approve' | 'reject'>('approve');

  const fetchRegistrations = async (quiet = false) => {
    try {
      if (!quiet) setIsLoading(true);
      
      const { data: examsList } = await supabase
        .from('exams')
        .select('id, exam_name, exam_code, exam_date, notify_on_approval')
        .order('exam_date', { ascending: false });
      const examsMap = new Map<string, any>(((examsList ?? []) as any[]).map((e) => [e.id, e]));
      setExams((examsList ?? []) as any[]);

      // 2. Fetch registrations
      const { data: allRegs, error: regsError } = await allRows(() => supabase
        .from('registrations')
        .select(`
          id, exam_id, student_id, registration_number, created_at,
          approval_status, approval_remarks, approved_at, exam_login_enabled,
          exam_password, payment_status, payment_amount, transaction_id,
          photo_url, signature_url, cashfree_order_id
        `)
        .order('created_at', { ascending: false }).order('id'));

      if (regsError) {
        toast.error('Failed to load registrations');
        return;
      }

      const { data: profilesList } = await rowsFor('profiles',
        'id, full_name, email, mobile, gender, date_of_birth, class, school_name, board, academic_year, address, city, state, pincode, percentage',
        'id', allRegs.map((r) => r.student_id));
      const profilesMap = new Map<string, any>(profilesList.map((p) => [p.id, p]));

      // 4. Map everything together
      const finalRegistrations = allRegs.map(reg => {
        const profile = profilesMap.get(reg.student_id) || {};
        return {
          ...reg,
          full_name: profile.full_name || 'Unknown student',
          email: profile.email || '',
          mobile: profile.mobile,
          gender: profile.gender,
          date_of_birth: profile.date_of_birth,
          class: profile.class,
          school_name: profile.school_name,
          board: profile.board,
          academic_year: profile.academic_year,
          address: profile.address,
          city: profile.city,
          state: profile.state,
          pincode: profile.pincode,
          percentage: profile.percentage,
          exams: reg.exam_id ? examsMap.get(reg.exam_id) || null : null,
        };
      });

      setRegistrations(finalRegistrations as Registration[]);
    } catch (err) {
      console.error('[RegistrationApproval] unexpected error:', err);
      toast.error('Failed to load registrations');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchRegistrations();
  }, []);
  useOnReturn(() => { if (!isProcessing && !isLoading) fetchRegistrations(true); });

  const handleAction = async () => {
    if (!selectedRegistration) return;
    
    setIsProcessing(true);
    try {
      const updateData: Record<string, unknown> = {
        approval_status: actionType === 'approve' ? 'approved' : 'rejected',
        approval_remarks: remarks || null,
        approved_at: actionType === 'approve' ? new Date().toISOString() : null,
      };

      if (actionType === 'approve') {
        updateData.exam_login_enabled = true;
        // Generate password from DOB if available
        if (selectedRegistration.date_of_birth) {
          const dob = new Date(selectedRegistration.date_of_birth);
          updateData.exam_password = format(dob, 'ddMMyy');
        }
      }

      // Update registration status
      const { error } = await supabase.from('registrations').update(updateData).eq('id', selectedRegistration.id);

      if (error) {
        toast.error(`Failed to ${actionType} registration`);
        console.error(error);
        return;
      }

      // If at least one update succeeded, we continue
      const shouldNotify = selectedRegistration.exams?.notify_on_approval ?? true;

      if (actionType === 'approve') {
        toast.success('Registration approved');

        if (shouldNotify) {
          const emailPromise = invokeExternalFunction('finalize-registration', {
            type: 'registration_approved',
            registration_id: selectedRegistration.id,
          });

          const timeoutPromise = new Promise<{ data: unknown; error: Error }>((resolve) =>
            setTimeout(() => resolve({ data: null, error: new Error('Email send timed out') }), 15000)
          );

          const emailResp = await Promise.race([emailPromise, timeoutPromise]);

          if (emailResp.error) {
            console.error('[APPROVAL] Email failed:', emailResp.error);
            toast.warning('Approved, but email notification failed');
          } else {
            toast.success('Approval email sent');
          }
        }
      } else {
        toast.success('Registration rejected');
      }

      setShowActionDialog(false);
      setRemarks('');
      fetchRegistrations();
    } catch (err) {
      console.error('[RegistrationApproval] handleAction error:', err);
      toast.error('Something went wrong while processing this action');
    } finally {
      setIsProcessing(false);
    }
  };

  const selectedUnpaid = registrations.filter((r) => selectedIds.has(r.id) && unpaid(r)).length;

  const handleBulkAction = async () => {
    if (selectedIds.size === 0) return;
    
    setIsProcessing(true);

    const updateData: Record<string, unknown> = {
      approval_status: bulkActionType === 'approve' ? 'approved' : 'rejected',
      approved_at: bulkActionType === 'approve' ? new Date().toISOString() : null,
    };

    if (bulkActionType === 'approve') {
      updateData.exam_login_enabled = true;
    }

    let error = null;
    for (const ids of chunks(Array.from(selectedIds))) {
      error = (await supabase.from('registrations').update(updateData).in('id', ids)).error;
      if (error) break;
    }

    if (error) {
      setIsProcessing(false);
      toast.error(`Failed to ${bulkActionType} registrations`);
      console.error(error);
      return;
    }

    // Send approval emails for bulk approve if enabled for the exam
    if (bulkActionType === 'approve') {
      
      const sendOne = async (regId: string) => {
        const registration = registrations.find(r => r.id === regId);
        const shouldNotify = registration?.exams?.notify_on_approval ?? true;
        
        if (!shouldNotify) return { regId, success: true, skipped: true };
        
        try {
          const { data, error } = await invokeExternalFunction('finalize-registration', {
            type: 'registration_approved',
            registration_id: regId,
          });
          return { regId, success: !error, error, skipped: false };
        } catch (err) {
          return { regId, success: false, error: err, skipped: false };
        }
      };

      // A few at a time: the mail server refuses too many at once
      const results: Awaited<ReturnType<typeof sendOne>>[] = [];
      for (const ids of chunks(Array.from(selectedIds), 4)) results.push(...await Promise.all(ids.map(sendOne)));
      const successCount = results.filter(r => r.success).length;
      const skippedCount = results.filter(r => (r as any).skipped).length;
      
      if (successCount < results.length) {
        toast.warning(`${selectedIds.size} approved, ${successCount - skippedCount} emails sent`);
      } else {
        const message = skippedCount > 0 
          ? `${selectedIds.size} approved (${skippedCount} emails disabled by exam settings)`
          : `${selectedIds.size} registration(s) approved and emails sent!`;
        toast.success(message);
      }
    } else {
      toast.success(`${selectedIds.size} registration(s) rejected`);
    }

    setIsProcessing(false);
    setShowBulkActionDialog(false);
    setSelectedIds(new Set());
    fetchRegistrations();
  };

  const toggleExamLogin = async (registration: Registration) => {
    const newStatus = !registration.exam_login_enabled;
    
    const { error } = await supabase.from('registrations').update({ exam_login_enabled: newStatus }).eq('id', registration.id);

    if (error) {
      toast.error('Failed to toggle exam login');
      console.error(error);
    } else {
      toast.success(`Exam login ${newStatus ? 'enabled' : 'disabled'} for ${registration.full_name}`);
      fetchRegistrations();
    }
  };

  const regeneratePassword = async (registration: Registration) => {
    if (!registration.date_of_birth) {
      toast.error('Date of birth not available for this student');
      return;
    }

    const dob = new Date(registration.date_of_birth);
    const newPassword = format(dob, 'ddMMyy');

    const { error } = await supabase.from('registrations').update({ exam_password: newPassword }).eq('id', registration.id);

    if (error) {
      toast.error('Failed to regenerate password');
      console.error(error);
    } else {
      toast.success(`Password regenerated: ${newPassword}`);
      fetchRegistrations();
    }
  };

  const resendApprovalEmail = async (registration: Registration) => {
    setIsProcessing(true);
    toast.info(`Sending approval email to ${registration.full_name}...`);
    try {
      const { error } = await invokeExternalFunction('finalize-registration', {
        type: 'registration_approved',
        registration_id: registration.id,
        force_resend: true
      });
      if (error) throw error;
      toast.success('Approval email sent successfully!');
    } catch (err) {
      console.error('Failed to send email:', err);
      toast.error('Failed to send email. Check logs.');
    } finally {
      setIsProcessing(false);
    }
  };

  const sendReminderEmail = async (registration: Registration) => {
    setIsProcessing(true);
    toast.info(`Sending exam reminder to ${registration.full_name}...`);
    try {
      const { error } = await invokeExternalFunction('finalize-registration', {
        type: 'exam_reminder',
        registration_id: registration.id,
      });
      if (error) throw error;
      toast.success('Exam reminder sent successfully!');
    } catch (err) {
      console.error('Failed to send reminder:', err);
      toast.error('Failed to send reminder. Check logs.');
    } finally {
      setIsProcessing(false);
    }
  };

  const mark = (id: string, approval_status: 'approved' | 'pending') => {
    setRegistrations((all) => all.map((r) => (r.id === id ? { ...r, approval_status, exam_login_enabled: approval_status === 'approved' } : r)));
    setSelectedIds((ids) => { const next = new Set(ids); next.delete(id); return next; });
  };
  /** One tap. Only when the fee has not arrived does it ask first. */
  const approve = (r: Registration) => {
    if (unpaid(r)) return openActionDialog(r, 'approve');
    void approveNow({ id: r.id, full_name: r.full_name, notify: r.exams?.notify_on_approval ?? true }, (status) => mark(r.id, status));
  };

  const openActionDialog = (registration: Registration, action: 'approve' | 'reject') => {
    setSelectedRegistration(registration);
    setActionType(action);
    setRemarks('');
    setShowActionDialog(true);
  };

  const toggleSelectAll = () => {
    const pendingRegs = filteredRegistrations.slice(0, limit).filter(r => r.approval_status === 'pending');
    if (selectedIds.size === pendingRegs.length && pendingRegs.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pendingRegs.map(r => r.id)));
    }
  };

  const toggleSelect = (id: string) => {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) {
      newSet.delete(id);
    } else {
      newSet.add(id);
    }
    setSelectedIds(newSet);
  };

  const filteredRegistrations = registrations.filter((reg) => {
    const matchesSearch = 
      reg.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      reg.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      reg.mobile?.includes(searchQuery.trim()) ||
      reg.registration_number?.toLowerCase().includes(searchQuery.toLowerCase());
    
    const matchesStatus = statusFilter === 'all' || reg.approval_status === statusFilter;
    const matchesExam = examFilter === 'all' || reg.exam_id === examFilter;
    
    return matchesSearch && matchesStatus && matchesExam;
  });

  const inExam = (r: Registration) => examFilter === 'all' || r.exam_id === examFilter;
  const count = (status: string) => registrations.filter((r) => r.approval_status === status && inExam(r)).length;
  const pendingCount = count('pending'), approvedCount = count('approved'), rejectedCount = count('rejected');
  const pickable = filteredRegistrations.slice(0, limit).filter(r => r.approval_status === 'pending');
  const pendingFiltered = pickable;

  if (isLoading) {
    return (
      <AdminLayout title="Registrations"><Loading /></AdminLayout>
    );
  }

  return (
    <AdminLayout title="Registrations">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="relative flex gap-6 overflow-x-auto border-b" role="tablist" aria-label="Status">
          {([['all', 'All', registrations.filter(inExam).length], ['pending', 'Waiting', pendingCount], ['approved', 'Approved', approvedCount], ['rejected', 'Rejected', rejectedCount]] as const).map(([value, label, n]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={statusFilter === value}
              aria-current={statusFilter === value ? 'true' : undefined}
              onClick={() => setFilter('status', value)}
              className={cn('shrink-0 pb-2.5 text-sm transition-colors', statusFilter === value ? 'font-semibold' : 'text-muted-foreground hover:text-foreground')}
            >
              {label} <span className="tabular-nums">{n}</span>
            </button>
          ))}
          <GoldBar at={`${statusFilter} ${registrations.length}`} side="bottom" />
        </div>

        <div className="flex flex-col gap-3 md:flex-row">
          <Input placeholder="Search by name, phone, email or number" aria-label="Search registrations" value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setLimit(PAGE); }} className="md:max-w-sm" />
          <Select value={examFilter} onValueChange={(v) => setFilter('exam', v)}>
            <SelectTrigger className="md:w-64" aria-label="Exam"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All exams</SelectItem>
              {exams.map((exam) => <SelectItem key={exam.id} value={exam.id}>{exam.exam_name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            className="md:ml-auto"
            disabled={!filteredRegistrations.length}
            onClick={() => downloadCsv('registrations', filteredRegistrations, CSV_COLUMNS)}
          >
            <Download className="mr-2 h-4 w-4" />Download for Excel
          </Button>
        </div>

        {/* Bulk Actions Bar */}
        {selectedIds.size > 0 && (
          <Card className="bg-primary/5 border-primary/20">
            <CardContent className="py-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <span className="font-medium text-sm">
                  {selectedIds.size} registration(s) selected
                </span>
                <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 sm:flex-none"
                    onClick={() => setSelectedIds(new Set())}
                  >
                    Clear
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="flex-1 sm:flex-none"
                    onClick={() => {
                      setBulkActionType('reject');
                      setShowBulkActionDialog(true);
                    }}
                  >
                    <XCircle className="w-4 h-4 mr-2" />
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1 sm:flex-none"
                    onClick={() => {
                      setBulkActionType('approve');
                      setShowBulkActionDialog(true);
                    }}
                  >
                    <CheckCircle className="w-4 h-4 mr-2" />
                    Approve
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="rounded border bg-card">
          {filteredRegistrations.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {registrations.length ? 'No registration matches. Change the search or the filters above.' : 'Registrations appear here when students register on the website.'}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Select all waiting registrations"
                      checked={pendingFiltered.length > 0 && selectedIds.size === pendingFiltered.length}
                      onCheckedChange={toggleSelectAll}
                      disabled={pendingFiltered.length === 0}
                    />
                  </TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Exam</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRegistrations.slice(0, limit).map((reg) => (
                  <SwipeRow key={reg.id} {...(reg.approval_status === 'pending' ? { onRight: () => approve(reg), onLeft: () => openActionDialog(reg, 'reject') } : {})}>
                    <TableCell>
                      {reg.approval_status === 'pending' && <Checkbox aria-label={`Select ${reg.full_name}`} checked={selectedIds.has(reg.id)} onCheckedChange={() => toggleSelect(reg.id)} />}
                    </TableCell>
                    <TableCell>
                      <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => { setSelectedRegistration(reg); setShowDetailsDialog(true); }}>{reg.full_name}</button>
                      <p className="text-xs text-muted-foreground">{reg.email || 'RKB app student'}</p>
                    </TableCell>
                    <TableCell>
                      {reg.exams?.exam_name || '-'}
                      <p className="whitespace-nowrap text-xs text-muted-foreground">{reg.registration_number || 'No number yet'} · {shortDate(reg.created_at)}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {paymentNames[reg.payment_status || ''] ?? 'Free'}
                      {!!reg.payment_amount && <p className="text-xs text-muted-foreground">₹{reg.payment_amount}</p>}
                    </TableCell>
                    <TableCell>
                      <span className={`status-badge ${reg.approval_status === 'approved' ? 'status-approved' : reg.approval_status === 'rejected' ? 'status-rejected' : 'status-pending'}`}>
                        {reg.approval_status === 'approved' ? 'Approved' : reg.approval_status === 'rejected' ? 'Rejected' : 'Waiting'}
                      </span>
                      {reg.approval_status === 'approved' && !reg.exam_login_enabled && <p className="mt-1 text-xs text-destructive">Login is off</p>}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-2">
                        {reg.approval_status === 'pending' && (
                          <>
                            <Button size="sm" onClick={() => approve(reg)}>Approve</Button>
                            <Button size="sm" variant="outline" onClick={() => openActionDialog(reg, 'reject')}>Reject</Button>
                          </>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for ${reg.full_name}`}><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => { setSelectedRegistration(reg); setShowDetailsDialog(true); }}>View details</DropdownMenuItem>
                            {reg.approval_status === 'approved' && (
                              <>
                                <DropdownMenuItem onSelect={() => resendApprovalEmail(reg)}>Email login details again</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => sendReminderEmail(reg)}>Email an exam reminder</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => regeneratePassword(reg)}>Reset password to date of birth</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => toggleExamLogin(reg)}>{reg.exam_login_enabled ? 'Turn exam login off' : 'Turn exam login on'}</DropdownMenuItem>
                              </>
                            )}
                            {reg.approval_status === 'rejected' && <DropdownMenuItem onSelect={() => openActionDialog(reg, 'approve')}>Approve now</DropdownMenuItem>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </SwipeRow>
                ))}
              </TableBody>
            </Table>
          )}
          {filteredRegistrations.length > limit && (
            <div className="border-t p-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, filteredRegistrations.length - limit)} more of {filteredRegistrations.length}</Button>
            </div>
          )}
        </div>

        {/* Details Dialog */}
        <Dialog open={showDetailsDialog} onOpenChange={setShowDetailsDialog}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{selectedRegistration?.full_name || 'Registration'}</DialogTitle>
            </DialogHeader>
            {selectedRegistration && (
              <div className="space-y-6">
                {/* Photo & Signature Preview */}
                {(selectedRegistration.photo_url || selectedRegistration.signature_url) && (
                  <div className="flex gap-6">
                    {selectedRegistration.photo_url && (
                      <div>
                        <p className="text-sm text-muted-foreground mb-2">Photo</p>
                        <StorageImage 
                          src={selectedRegistration.photo_url} 
                          alt="Student photo" 
                          className="w-24 h-24 object-cover rounded-lg border"
                        />
                      </div>
                    )}
                    {selectedRegistration.signature_url && (
                      <div>
                        <p className="text-sm text-muted-foreground mb-2">Signature</p>
                        <StorageImage 
                          src={selectedRegistration.signature_url} 
                          alt="Signature" 
                          className="h-16 object-contain rounded border bg-white p-1"
                        />
                      </div>
                    )}
                  </div>
                )}

                <Details rows={[
                  ['Status', selectedRegistration.approval_status[0].toUpperCase() + selectedRegistration.approval_status.slice(1)],
                  ['Registration number', selectedRegistration.registration_number],
                  ['Exam', selectedRegistration.exams?.exam_name],
                  ['Exam date', selectedRegistration.exams?.exam_date ? longDate(selectedRegistration.exams.exam_date) : null],
                  ['Note', selectedRegistration.approval_remarks],
                ]} />
                {selectedRegistration.approval_status === 'approved' && (
                  <div>
                    <h4 className="mb-2 font-semibold">Exam login</h4>
                    <Details rows={[
                      ['Login', selectedRegistration.exam_login_enabled ? 'On' : 'Off'],
                      ['Password', selectedRegistration.exam_password || 'Date of birth as DDMMYY'],
                    ]} />
                  </div>
                )}
                <div>
                  <h4 className="mb-2 font-semibold">Student</h4>
                  <Details rows={[
                    ['Email', selectedRegistration.email],
                    ['Mobile', selectedRegistration.mobile],
                    ['Date of birth', selectedRegistration.date_of_birth ? shortDate(selectedRegistration.date_of_birth) : null],
                    ['Gender', <span className="capitalize">{selectedRegistration.gender}</span>],
                    ['Class', [selectedRegistration.class, selectedRegistration.board].filter(Boolean).join(', ')],
                    ['School or college', selectedRegistration.school_name],
                    ['Academic year', selectedRegistration.academic_year],
                    ['Marks last year', selectedRegistration.percentage ? `${selectedRegistration.percentage}%` : null],
                    ['Address', [selectedRegistration.address, selectedRegistration.city, selectedRegistration.state, selectedRegistration.pincode].filter(Boolean).join(', ')],
                  ]} />
                </div>
                <div>
                  <h4 className="mb-2 font-semibold">Payment</h4>
                  <Details rows={[
                    ['Payment', paymentNames[selectedRegistration.payment_status || ''] ?? 'Free'],
                    ['Amount', selectedRegistration.payment_amount ? `₹${selectedRegistration.payment_amount}` : null],
                    ['Transaction ID', selectedRegistration.transaction_id],
                    ['Order ID', selectedRegistration.cashfree_order_id],
                  ]} />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowDetailsDialog(false)}>
                Close
              </Button>
              {selectedRegistration?.approval_status === 'approved' && (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      toggleExamLogin(selectedRegistration);
                      setShowDetailsDialog(false);
                    }}
                  >
                    <Power className="w-4 h-4 mr-2" />
                    {selectedRegistration.exam_login_enabled ? 'Disable' : 'Enable'} Login
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      regeneratePassword(selectedRegistration);
                    }}
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Regenerate Password
                  </Button>
                </div>
              )}
              {selectedRegistration?.approval_status === 'pending' && (
                <>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      setShowDetailsDialog(false);
                      openActionDialog(selectedRegistration, 'reject');
                    }}
                  >
                    Reject
                  </Button>
                  <Button
                    onClick={() => {
                      setShowDetailsDialog(false);
                      openActionDialog(selectedRegistration, 'approve');
                    }}
                  >
                    Approve
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Action Dialog */}
        <Dialog open={showActionDialog} onOpenChange={setShowActionDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {actionType === 'approve' ? 'Approve' : 'Reject'} {selectedRegistration?.full_name}?
              </DialogTitle>
              <DialogDescription>
                {actionType === 'approve'
                  ? 'The student can then log in at the exam time.'
                  : 'The student cannot write this exam.'}
              </DialogDescription>
            </DialogHeader>
            {selectedRegistration && (
              <div className="space-y-4">
                <p className="text-sm">{selectedRegistration.exams?.exam_name}</p>
                {actionType === 'approve' && unpaid(selectedRegistration) && (
                  <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium" role="alert">
                    The fee of ₹{selectedRegistration.payment_amount} is not paid yet. If you approve now, the student can write the exam without paying.
                  </p>
                )}
                <div>
                  <label className="text-sm font-medium">Note (optional)</label>
                  <Textarea
                    placeholder={actionType === 'approve' 
                      ? ''
                      : 'Reason'}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    className="mt-2"
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowActionDialog(false)}>
                Cancel
              </Button>
              <Button
                variant={actionType === 'approve' ? 'default' : 'destructive'}
                onClick={handleAction}
                disabled={isProcessing}
              >
                {isProcessing ? 'Processing...' : actionType === 'approve' ? 'Approve' : 'Reject'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Bulk Action Dialog */}
        <Dialog open={showBulkActionDialog} onOpenChange={setShowBulkActionDialog}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {bulkActionType === 'approve' ? 'Approve' : 'Reject'} {selectedIds.size} registrations?
              </DialogTitle>
              <DialogDescription>
                {bulkActionType === 'approve'
                  ? 'These students can then log in at the exam time.'
                  : 'These students cannot write the exam.'}
              </DialogDescription>
            </DialogHeader>
            {bulkActionType === 'approve' && selectedUnpaid > 0 && (
              <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm font-medium" role="alert">
                {selectedUnpaid} of them {selectedUnpaid === 1 ? 'has' : 'have'} not paid the fee yet and could then write the exam without paying.
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowBulkActionDialog(false)}>
                Cancel
              </Button>
              <Button
                variant={bulkActionType === 'approve' ? 'default' : 'destructive'}
                onClick={handleBulkAction}
                disabled={isProcessing}
              >
                {isProcessing ? 'Processing...' : bulkActionType === 'approve' ? 'Approve' : 'Reject'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
};

export default RegistrationApproval;
