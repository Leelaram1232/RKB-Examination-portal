import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { inBackground } from '../_shared/mailer.ts';
import { sendRegistrationMail } from '../_shared/registrationMail.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-timestamp, x-webhook-signature',
};

Deno.serve(async (req) => {
  console.log('=== CASHFREE WEBHOOK RECEIVED ===');
  
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const timestamp = req.headers.get('x-webhook-timestamp');
    const signature = req.headers.get('x-webhook-signature');
    const rawBody = await req.text();

    const environment = Deno.env.get('CASHFREE_ENVIRONMENT') || 'sandbox';
    const isProduction = environment === 'production' || environment === 'PROD';
    const webhookSecret = Deno.env.get('CASHFREE_WEBHOOK_SECRET') || Deno.env.get('CASHFREE_SECRET_KEY');

    // Signature is mandatory in every environment: an unsigned or wrongly signed
    // request could otherwise mark any registration as paid and approved.
    if (!webhookSecret) {
      console.error('ERROR: CASHFREE_WEBHOOK_SECRET / CASHFREE_SECRET_KEY not configured');
      return new Response('Webhook not configured', { status: 500, headers: corsHeaders });
    }
    if (!signature || !timestamp) {
      console.error('ERROR: Missing webhook signature headers');
      return new Response('Missing signature', { status: 401, headers: corsHeaders });
    }
    {
      const signatureData = timestamp + rawBody;
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(webhookSecret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const signatureBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(signatureData));
      const computedSignature = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)));

      if (computedSignature !== signature) {
        console.error(`ERROR: Invalid webhook signature (${isProduction ? 'production' : 'sandbox'})`);
        return new Response('Invalid signature', { status: 401, headers: corsHeaders });
      }
    }

    const payload = JSON.parse(rawBody);
    const data = payload.data;

    if (!data || !data.order) {
      return new Response('OK', { status: 200, headers: corsHeaders });
    }

    const orderId = data.order.order_id;
    const orderIdParts = orderId.split('-');
    if (orderIdParts.length < 2 || orderIdParts[0] !== 'REG') {
      return new Response('OK', { status: 200, headers: corsHeaders });
    }
    
    const registrationId = orderIdParts.slice(1, 6).join('-');
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    let paymentStatus = 'pending';
    const transactionId = data.payment?.cf_payment_id?.toString() || null;

    if (data.payment?.payment_status === 'SUCCESS' || payload.type === 'PAYMENT_SUCCESS_WEBHOOK') {
      paymentStatus = 'completed';
    } else if (['FAILED', 'CANCELLED', 'USER_DROPPED'].includes(data.payment?.payment_status) || payload.type === 'PAYMENT_FAILED_WEBHOOK') {
      paymentStatus = 'failed';
    }

    const { data: regData, error: regError } = await supabase
      .from('registrations')
      .select('id, student_id, payment_amount, payment_status, cashfree_order_id, exams(approval_required)')
      .eq('id', registrationId)
      .maybeSingle();

    if (regError || !regData) {
      console.error('Webhook: registration not found for order', orderId);
      return new Response('OK', { status: 200, headers: corsHeaders });
    }

    // Only the latest order created for this registration may change it
    if (regData.cashfree_order_id && regData.cashfree_order_id !== orderId) {
      console.warn('Webhook: order does not match registration latest order, ignoring', orderId);
      return new Response('OK', { status: 200, headers: corsHeaders });
    }

    // Never downgrade a completed payment because of a later failed/pending event
    if (regData.payment_status === 'completed' && paymentStatus !== 'completed') {
      return new Response('OK', { status: 200, headers: corsHeaders });
    }

    // The amount paid must cover the registration fee
    if (paymentStatus === 'completed') {
      const paid = Number(data.payment?.payment_amount ?? data.order?.order_amount ?? 0);
      const expected = Number(regData.payment_amount ?? 0);
      if (!(paid >= expected && expected > 0)) {
        console.error(`Webhook: amount mismatch for ${orderId}: paid ${paid}, expected ${expected}`);
        return new Response('Amount mismatch', { status: 200, headers: corsHeaders });
      }
    }

    const updateData: Record<string, any> = { payment_status: paymentStatus };
    if (transactionId) updateData.transaction_id = transactionId;

    if (paymentStatus === 'completed') {
      updateData.payment_time = new Date().toISOString();
      try {
        // The admin chose app students in the RKB app, so paying is all that is left for them.
        const { data: profile } = await supabase.from('profiles').select('app_student_id').eq('id', regData.student_id).maybeSingle();
        if ((regData as any)?.exams?.approval_required !== true || profile?.app_student_id) {
          updateData.approval_status = 'approved';
          updateData.exam_login_enabled = true;
          updateData.approved_at = new Date().toISOString();
          updateData.approval_remarks = 'Auto-approved via payment webhook';
        }
      } catch (err) {
        console.error('Auto-approval error:', err);
      }
    }

    await supabase.from('registrations').update(updateData).eq('id', registrationId);

    if (paymentStatus === 'completed') inBackground(sendRegistrationMail(supabase, registrationId, 'payment_success'));

    return new Response('OK', { status: 200, headers: corsHeaders });
  } catch (error) {
    console.error('Webhook Error:', error);
    return new Response('Error processed', { status: 200, headers: corsHeaders });
  }
});
