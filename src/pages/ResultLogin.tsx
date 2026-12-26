import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Loading } from '@/components/Loading';
import { StudentLogin } from '@/components/StudentLogin';
import { Panel } from '@/components/layout/Panel';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { callServer, supabase } from '@/lib/supabase';

export default function ResultLogin() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<{ exam_name: string; results_published: boolean | null } | null | undefined>();

  useEffect(() => {
    supabase.from('exams').select('exam_name, results_published').eq('id', examId ?? '').maybeSingle().then(({ data }) => setExam(data));
  }, [examId]);

  if (exam === undefined) return <PublicLayout><Loading /></PublicLayout>;
  if (!exam?.results_published) {
    return (
      <Panel title={exam?.exam_name ?? 'Exam not found'} intro={exam ? 'The results of this exam are not published yet.' : 'This link is wrong, or the exam was removed.'}>
        <Button asChild variant="outline"><Link to="/results">All results</Link></Button>
      </Panel>
    );
  }

  const login = async (email: string, password: string) => {
    const result = await callServer('result-login', { exam_id: examId, email, password }, 'Login failed. Check your email and password.');
    sessionStorage.setItem('studentResult', JSON.stringify(result));
    navigate(`/results/${examId}/scorecard`);
  };

  return (
    <Panel title={exam.exam_name} intro="Log in to see your marks and rank.">
      <StudentLogin button="See my result" onLogin={login} />
    </Panel>
  );
}
