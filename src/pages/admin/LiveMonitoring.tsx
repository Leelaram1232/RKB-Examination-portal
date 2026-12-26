import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw, AlertTriangle, User, Clock, Eye, Wifi, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { Room, RemoteParticipant, RemoteTrackPublication } from 'livekit-client';
import { invokeExternalFunction } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { examSessions } from '@/lib/rows';
import { Loading } from '@/components/Loading';
import { Figures } from '@/components/admin/Figures';

interface ActiveSession {
  id: string;
  registration_id: string;
  start_time: string | null;
  is_completed: boolean;
  is_auto_submitted: boolean | null;
  violation_count: number;
  latest_snapshot_url: string | null;
  snapshot_updated_at: string | null;
  latest_screen_url?: string | null;
  snapshotUrl?: string | null;
  screenUrl?: string | null;
  camera_status: string | null;
  camera_heartbeat_at: string | null;
  registration: {
    registration_number: string;
    student: {
      id: string;
      full_name: string;
      email: string;
    };
  };
}

interface Exam {
  id: string;
  exam_name: string;
  exam_code: string;
  max_violations: number;
  proctoring_enabled: boolean;
  duration_minutes: number;
}

const LiveMonitoring = () => {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const [exam, setExam] = useState<Exam | null>(null);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedSnapshot, setSelectedSnapshot] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const livekitRoomRef = useRef<Room | null>(null);

  const fetchData = async () => {
    if (!examId) return;


    try {
      // 1. Fetch exam details first
      const { data: examData, error: examError } = await supabase
        .from('exams')
        .select('id, exam_name, exam_code, max_violations, proctoring_enabled, duration_minutes')
        .eq('id', examId)
        .maybeSingle();

      if (examData) {
        setExam(examData);
      }

      const all = await examSessions(examId, 'id, registration_id, start_time, is_completed, is_auto_submitted, violation_count, latest_snapshot_url, snapshot_updated_at, latest_screen_url, camera_status, camera_heartbeat_at');
      const finalSessions = all
        .filter((s) => !s.is_completed || s.is_auto_submitted)
        .map((s) => ({ ...s, violation_count: s.violation_count || 0, camera_status: s.camera_status || 'offline' }));

      // Get signed URLs for snapshots/screens
      const sessionsWithSignedUrls = await Promise.all(finalSessions.map(async (s) => {
        try {
          const snapshotUrl = s.latest_snapshot_url ? await getSignedUrl(supabase as any, s.latest_snapshot_url) : null;
          const screenUrl = s.latest_screen_url ? await getSignedUrl(supabase as any, s.latest_screen_url) : null;
          return { ...s, snapshotUrl, screenUrl };
        } catch (e) {
          return s;
        }
      }));

      setSessions(sessionsWithSignedUrls);
    } catch (error) {
      console.error('[LiveMonitoring] Fatal error in fetchData:', error);
      toast.error('Failed to load live sessions');
    } finally {
      setIsLoading(false);
    }
  };

  // Initial fetch
  useEffect(() => {
    fetchData();
  }, [examId]);

  // Connect admin to LiveKit room for this exam and subscribe to student camera tracks
  useEffect(() => {
    if (!examId) return;

    let cancelled = false;

    const joinLiveKit = async () => {
      try {
        if (livekitRoomRef.current) return;

        const { data, error } = await invokeExternalFunction<any>('get-stream-token', {
          exam_id: examId,
          session_id: `admin-${Date.now()}`,
          role: 'admin',
        });
        if (error || !data || cancelled) {
          console.error('[LiveKit] get-stream-token error (admin):', error);
          return;
        }

        const room = new Room();
        await room.connect(data.url, data.token);
        livekitRoomRef.current = room;

        // livekit-client v2: publications do not reference their participant, so pass the identity in
        const handleTrack = (pub: RemoteTrackPublication, sessionId: string) => {
          const track = pub.track;
          if (!track) return;

          const elementId = pub.trackName === 'camera' ? `cam-${sessionId}` : `screen-${sessionId}`;
          const el = document.getElementById(elementId) as HTMLVideoElement | null;
          if (el) {
            track.attach(el);
          }
        };

        const handleParticipant = (p: RemoteParticipant) => {
          p.trackPublications.forEach((pub) => handleTrack(pub, p.identity));
          p.on('trackSubscribed', (_track, pub) => handleTrack(pub, p.identity));
        };

        room.remoteParticipants.forEach(handleParticipant);
        room.on('participantConnected', handleParticipant);
      } catch (e) {
        console.error('[LiveKit] Admin connect failed:', e);
      }
    };

    joinLiveKit();

    return () => {
      cancelled = true;
      if (livekitRoomRef.current) {
        livekitRoomRef.current.disconnect();
        livekitRoomRef.current = null;
      }
    };
  }, [examId]);

  // Set up realtime subscription
  useEffect(() => {
    if (!examId) return;

    const channel = supabase
      .channel('exam-sessions-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'exam_sessions' },
        (payload) => {
          fetchData();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setIsConnected(true);
      });

    const externalChannel = supabase
      .channel('exam-sessions-realtime-ext')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'exam_sessions' },
        (payload) => {
          fetchData();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setIsConnected(true);
      });

    return () => {
      supabase.removeChannel(channel);
      supabase.removeChannel(externalChannel);
    };
  }, [examId]);

  const extractObjectPath = (imageUrl: string | null, bucket: string): string | null => {
    if (!imageUrl) return null;
    const cleaned = String(imageUrl).split('?')[0];

    // Typical Supabase URL:
    // /storage/v1/object/public/<bucket>/<path> OR /storage/v1/object/authenticated/<bucket>/<path>
    const re = new RegExp(`/storage/v1/object/(?:public|authenticated)/${bucket}/(.+)$`);
    const m = cleaned.match(re);
    if (m?.[1]) return m[1];

    // Fallback: last occurrence of `${bucket}/...`
    const idx = cleaned.lastIndexOf(`${bucket}/`);
    if (idx >= 0) return cleaned.slice(idx + bucket.length + 1);

    // If it's already an object path, return as-is.
    return cleaned;
  };

  const getSignedUrl = async (client: typeof supabase, path: string | null) => {
    if (!path) return null;

    const bucket = 'proctoring-snapshots';
    const objectPath = extractObjectPath(path, bucket);
    if (!objectPath) return null;

    // Helper to try a specific Supabase client (internal or external) for this object.
    const tryClient = async (c: typeof supabase | typeof supabase | null) => {
      if (!c) return null;
      try {
        const { data, error } = await (c as any).storage
          .from(bucket)
          .createSignedUrl(objectPath, 60 * 5); // 5 minutes
        if (!error && data?.signedUrl) return data.signedUrl as string;

        if (error) {
          console.warn('Signed URL error for client:', error);
          const { data: publicData } = (c as any).storage.from(bucket).getPublicUrl(objectPath);
          return (publicData && (publicData as any).publicUrl) || null;
        }
      } catch (e) {
        console.warn('Signed URL exception for client:', e);
      }
      return null;
    };

    // First try the provided client, then fall back to the "other" Supabase project.
    const primary = await tryClient(client);
    if (primary) return primary;

    const isPrimaryExternal = (client as any) === (supabase as any);
    const secondary = await tryClient(isPrimaryExternal ? supabase : (supabase as any));
    return secondary;
  };

  const getViolationColor = (count: number, max: number) => {
    const ratio = count / max;
    if (ratio >= 1) return 'bg-destructive';
    if (ratio >= 0.66) return 'bg-warning';
    if (ratio >= 0.33) return 'bg-warning';
    return 'bg-success';
  };

  const calculateTimeRemaining = (startTime: string, durationMinutes: number) => {
    const start = new Date(startTime);
    const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
    const now = new Date();
    const remaining = end.getTime() - now.getTime();
    
    if (remaining <= 0) return 'Time up';
    
    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    return `${minutes}m ${seconds}s`;
  };

  if (isLoading) {
    return (
      <AdminLayout title="Live cameras"><Loading /></AdminLayout>
    );
  }

  return (
    <AdminLayout 
      title="Live cameras"
      description={exam?.exam_name}
    >

      <div className="space-y-6">
        {/* Header Actions */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <Button variant="ghost" onClick={() => navigate(`/admin/exams/${examId}`)} className="pl-0">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Exam
          </Button>
          <div className="flex flex-wrap items-center gap-4 w-full sm:w-auto">
            <div className="flex items-center gap-2 bg-muted px-3 py-1.5 rounded-full">
              {isConnected ? (
                <>
                  <Wifi className="w-4 h-4 text-success" />
                  <span className="text-sm font-medium text-success">Live</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm font-medium text-muted-foreground">Live video is off</span>
                </>
              )}
            </div>
            <Button variant="outline" onClick={fetchData} className="flex-1 sm:flex-none">
              <RefreshCw className="w-4 h-4 mr-2" />
              Refresh
            </Button>
          </div>
        </div>

        <Figures items={[['Writing now', sessions.filter((s) => !s.is_completed).length], ['With violations', sessions.filter((s) => s.violation_count > 0).length], ['Camera pictures', sessions.filter((s) => s.latest_snapshot_url).length], ['Violations allowed', exam?.max_violations || 3]]} />

        {/* Student Grid */}
        {sessions.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <User className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
              <p className="text-lg font-medium">No one is writing now</p>
              <p className="text-muted-foreground">
                Students appear here when they start the exam.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {sessions.map((session) => (
              <Card 
                key={session.id} 
                className={cn(
                  "relative overflow-hidden transition-all duration-300 hover:shadow-lg",
                  session.violation_count >= (exam?.max_violations || 3) 
                    ? "border-2 border-destructive animate-pulse shadow-destructive/20" 
                    : session.violation_count > 0 
                    ? "border-2 border-warning shadow-amber-500/10" 
                    : "border-border hover:border-primary/50"
                )}
              >
                {/* Camera Preview (LiveKit video) */}
                <div className="relative aspect-video bg-muted">
                  <video
                    id={`cam-${session.id}`}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover bg-black"
                  />
                  
                  {/* Violation Overlay */}
                  {session.violation_count > 0 && (
                    <div className="absolute top-2 right-2 flex items-center gap-1 bg-destructive text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-lg animate-bounce z-10">
                      <AlertTriangle className="w-3 h-3" />
                      {session.violation_count}
                    </div>
                  )}
                  
                  {/* Live indicator - use camera_heartbeat_at when available, otherwise fall back to snapshot info */}
                  {(() => {
                    const now = Date.now();
                    let isOnline = false;

                    if (session.camera_heartbeat_at) {
                      // Heartbeat within the last 20 seconds => online
                      const diff = now - new Date(session.camera_heartbeat_at).getTime();
                      isOnline = diff >= 0 && diff < 20000;
                    } else if (session.snapshot_updated_at) {
                      // When heartbeat is not wired up on this project, treat a fresh snapshot
                      // (captured within the last 60 seconds) as "online" so you can still monitor.
                      const diff = now - new Date(session.snapshot_updated_at).getTime();
                      isOnline = diff >= 0 && diff < 60000;
                    } else if (session.snapshotUrl) {
                      // Last-resort: if we have any snapshot URL at all, consider the camera online.
                      // This covers deployments where timestamps/heartbeat aren't stored but images are.
                      isOnline = true;
                    }
                    
                    return (
                      <div className="absolute top-2 left-2 flex items-center gap-1 bg-black/50 px-2 py-1 rounded">
                        <div className={`w-2 h-2 rounded-full ${isOnline ? 'bg-success animate-pulse' : 'bg-destructive'}`} />
                        <span className="text-white text-xs">
                          {isOnline ? 'ONLINE' : 'OFFLINE'}
                        </span>
                      </div>
                    );
                  })()}
                </div>

                {/* Screen Capture Preview (LiveKit video, optional) */}
                <div className="relative aspect-video bg-muted border-t">
                  <video
                    id={`screen-${session.id}`}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover bg-black"
                  />
                  <div className="absolute top-2 left-2 bg-black/50 text-white text-xs px-2 py-1 rounded">
                    SCREEN
                  </div>
                </div>

                <CardContent className="p-4">
                  {/* Student Info */}
                  <div className="mb-3">
                    <h4 className="font-semibold truncate">{session.registration.student.full_name}</h4>
                    <p className="text-xs text-muted-foreground">{session.registration.registration_number}</p>
                  </div>

                  {/* Stats Row */}
                  <div className="flex items-center justify-between text-sm">
                    {/* Violations */}
                    <div className="flex items-center gap-2">
                      <AlertTriangle className={cn(
                        "w-4 h-4",
                        session.violation_count >= (exam?.max_violations || 3) ? "text-destructive" :
                        session.violation_count > 0 ? "text-warning" : "text-muted-foreground"
                      )} />
                      <span className={cn(
                        "font-bold",
                        session.violation_count >= (exam?.max_violations || 3) ? "text-destructive" :
                        session.violation_count > 0 ? "text-warning" : "text-muted-foreground"
                      )}>
                        {session.violation_count}/{exam?.max_violations || 3}
                      </span>
                    </div>

                    {/* Time Remaining */}
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Clock className="w-4 h-4" />
                      <span className="text-xs">
                        {session.start_time && exam
                          ? calculateTimeRemaining(session.start_time, exam.duration_minutes)
                          : 'N/A'}
                      </span>
                    </div>
                  </div>

                  {/* Violation Bar */}
                  <div className="mt-3 h-1.5 bg-muted rounded-full overflow-hidden">
                    <div 
                      className={`h-full transition-all ${getViolationColor(session.violation_count, exam?.max_violations || 3)}`}
                      style={{ 
                        width: `${Math.min(100, (session.violation_count / (exam?.max_violations || 3)) * 100)}%` 
                      }}
                    />
                  </div>

                  {/* Actions */}
                  <div className="mt-3 flex gap-2">
                    <Button 
                      size="sm" 
                      variant="outline" 
                      className="flex-1"
                      onClick={() => navigate(`/admin/exams/${examId}/sessions`)}
                    >
                      <Eye className="w-3 h-3 mr-1" />
                      Details
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Snapshot Fullscreen Dialog */}
      <Dialog open={!!selectedSnapshot} onOpenChange={() => setSelectedSnapshot(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Camera Snapshot</DialogTitle>
          </DialogHeader>
          {selectedSnapshot && (
            <img 
              src={selectedSnapshot} 
              alt="Camera snapshot" 
              className="w-full rounded-lg"
            />
          )}
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
};

export default LiveMonitoring;
