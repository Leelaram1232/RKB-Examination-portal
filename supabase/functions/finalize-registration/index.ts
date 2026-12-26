import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/auth.ts';
import { sendRegistrationMail, type RegistrationMail } from '../_shared/registrationMail.ts';

/**
 * finalize-registration (admin): emails a student about their registration.
 * Body: { type: 'payment_success' | 'registration_approved' | 'exam_reminder', registration_id, force_resend? }
 * Registration and payment emails are sent by register-for-exam, verify-payment and cashfree-webhook themselves.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const TYPES: RegistrationMail[] = ['registration_received', 'payment_success', 'registration_approved', 'exam_reminder'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  const denied = await requireAdmin(req, corsHeaders);
  if (denied) return denied;

  try {
    const { type, registration_id, force_resend } = await req.json();
    if (!TYPES.includes(type) || !registration_id) return json({ success: false, error: 'Email type and registration are required' }, 400);
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const result = await sendRegistrationMail(supabase, registration_id, type, !!force_resend);
    return json(result, result.success ? 200 : 400);
  } catch (error) {
    console.error('[finalize-registration]', error instanceof Error ? error.message : error);
    return json({ success: false, error: 'Internal error' }, 500);
  }
});
