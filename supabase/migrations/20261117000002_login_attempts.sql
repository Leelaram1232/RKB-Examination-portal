-- Failed-login tracking for exam-login / result-login rate limiting
-- (used by supabase/functions/_shared/rateLimit.ts)

CREATE TABLE IF NOT EXISTS public.login_attempts (
  id BIGSERIAL PRIMARY KEY,
  attempt_key TEXT NOT NULL,
  success BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_key_time
  ON public.login_attempts (attempt_key, created_at DESC);

-- RLS on with no policies: only the service role (edge functions) can read/write.
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;

-- Optional housekeeping (run manually or schedule with pg_cron):
-- DELETE FROM public.login_attempts WHERE created_at < now() - interval '7 days';
