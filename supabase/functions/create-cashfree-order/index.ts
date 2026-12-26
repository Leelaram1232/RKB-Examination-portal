import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { appEnv } from '../_shared/appConnection.ts';
import { callBridge } from '../_shared/bridge.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { registration_id, return_origin, details } = await req.json();

    console.log('=== CREATE CASHFREE ORDER START ===');
    console.log('Registration ID:', registration_id);

    if (!registration_id) {
      throw new Error('Registration ID is required');
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    
    // Webhook URL (function is deployed here)
    const lovableCloudUrl = supabaseUrl;
    
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Step 1: Fetch registration from 'registrations' table
    console.log('Fetching registration...');
    const { data: registration, error: regError } = await supabase
      .from('registrations')
      .select('id, registration_number, payment_amount, exam_id, payment_status, student_id')
      .eq('id', registration_id)
      .single();

    if (regError || !registration) {
      console.error('Registration fetch failed:', regError);
      throw new Error('Registration not found');
    }
    console.log('Registration found, student_id:', registration.student_id);

    // Step 2: Fetch profile using student_id
    console.log('Fetching profile...');
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('*') // app_student_id: students added by the RKB app
      .eq('id', registration.student_id)
      .single();

    if (profileError || !profile) {
      console.error('Profile fetch failed:', profileError);
      throw new Error('Student profile not found');
    }
    console.log('Profile found for student:', registration.student_id);

    // For the payment page of a student who comes from the RKB app: what is being paid, nothing private.
    if (details) {
      const { data: exam } = await supabase.from('exams').select('exam_name, exam_date').eq('id', registration.exam_id).maybeSingle();
      return new Response(JSON.stringify({
        success: true,
        registration: {
          id: registration.id, registration_number: registration.registration_number, payment_status: registration.payment_status,
          payment_amount: registration.payment_amount, exam, profile: { full_name: profile.full_name, email: '' },
        },
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 });
    }
    // App students have no phone here: the app gives it for this payment only.
    if (profile.app_student_id && !profile.mobile) {
      const contact = await callBridge({ ...appEnv(), audience: 'app', payload: { action: 'contact', student_id: profile.app_student_id } });
      if (!contact.ok) throw new Error(contact.error || 'The RKB app could not be reached. Please try again.');
      profile.mobile = contact.mobile;
    }

    // Check if already paid
    if (registration.payment_status === 'completed' || registration.payment_status === 'not_required') {
      throw new Error('There is nothing to pay for this registration');
    }

    // Validate required fields
    if (!profile.mobile) {
      throw new Error('Mobile number is required for payment');
    }
    if (!profile.email && !profile.app_student_id) {
      throw new Error('Email is required for payment');
    }

    // Get Cashfree credentials
    const appId = Deno.env.get('CASHFREE_APP_ID');
    const secretKey = Deno.env.get('CASHFREE_SECRET_KEY');
    const environment = Deno.env.get('CASHFREE_ENVIRONMENT') || 'sandbox';

    // Where Cashfree sends the student back. Only allow-listed origins (no open redirect).
    // PUBLIC_SITE_URL: production site (default https://rkbems.site)
    // ALLOWED_RETURN_ORIGINS: optional extra comma-separated origins
    // localhost is accepted only in sandbox mode, for local testing.
    const trimSlash = (u: string) => u.trim().replace(/\/+$/, '');
    const siteUrl = trimSlash(Deno.env.get('PUBLIC_SITE_URL') || 'https://rkbems.site');
    const allowedOrigins = new Set([
      siteUrl,
      ...(Deno.env.get('ALLOWED_RETURN_ORIGINS') || '').split(',').map(trimSlash).filter(Boolean),
    ]);
    const requestedOrigin = typeof return_origin === 'string' ? trimSlash(return_origin) : '';
    const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(requestedOrigin);
    const returnBase = allowedOrigins.has(requestedOrigin) || (environment !== 'production' && isLocal)
      ? requestedOrigin
      : siteUrl;
    
    if (!appId || !secretKey) {
      throw new Error('Cashfree credentials not configured');
    }

    const isProduction = environment === 'production' || environment === 'PROD';
    const baseUrl = isProduction
      ? 'https://api.cashfree.com' 
      : 'https://sandbox.cashfree.com';

    // Clean phone number
    const customerPhone = profile.mobile.replace(/\D/g, '');
    let formattedPhone = customerPhone;
    if (customerPhone.length > 10) {
      formattedPhone = customerPhone.slice(-10);
    } else if (customerPhone.length < 10) {
      throw new Error('Phone number must be at least 10 digits');
    }

    const orderAmount = registration.payment_amount || 0;
    if (orderAmount <= 0) {
      throw new Error('Order amount must be greater than 0');
    }

    const orderId = `REG-${registration_id}-${Date.now()}`;

    const orderPayload = {
      order_id: orderId,
      order_amount: orderAmount,
      order_currency: 'INR',
      customer_details: {
        customer_id: registration.id.replace(/-/g, '').substring(0, 50),
        customer_name: profile.full_name?.substring(0, 100) || 'Student',
        ...(profile.email ? { customer_email: profile.email.substring(0, 100) } : {}),
        customer_phone: formattedPhone,
      },
      order_meta: {
        return_url: `${returnBase}/payment-status?order_id=${orderId}&registration_id=${registration_id}`,
        // Webhook goes to Lovable Cloud where cashfree-webhook function is deployed
        notify_url: `${lovableCloudUrl}/functions/v1/cashfree-webhook`,
      },
    };

    console.log('Creating Cashfree order...');

    const response = await fetch(`${baseUrl}/pg/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': appId,
        'x-client-secret': secretKey,
        'x-api-version': '2023-08-01',
      },
      body: JSON.stringify(orderPayload),
    });

    const responseText = await response.text();
    console.log('Cashfree Response Status:', response.status);

    let cashfreeOrder;
    try {
      cashfreeOrder = JSON.parse(responseText);
    } catch (e) {
      throw new Error('Invalid response from payment gateway');
    }

    if (!response.ok) {
      throw new Error(cashfreeOrder.message || `Cashfree API error: ${response.status}`);
    }

    if (!cashfreeOrder.payment_session_id) {
      throw new Error('Failed to get payment session from Cashfree');
    }

    // Step 3: Update registrations table with order ID
    console.log('Updating registration with order ID...');
    const { error: updateError } = await supabase
      .from('registrations')
      .update({ 
        cashfree_order_id: orderId,
        payment_status: 'pending'
      })
      .eq('id', registration_id);

    if (updateError) {
      console.error('Warning: Failed to update registration:', updateError);
    }

    console.log('=== CREATE CASHFREE ORDER SUCCESS ===');

    return new Response(
      JSON.stringify({
        success: true,
        payment_session_id: cashfreeOrder.payment_session_id,
        order_id: orderId,
        cf_order_id: cashfreeOrder.cf_order_id,
        environment: isProduction ? 'production' : 'sandbox',
      }),
      { 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200 
      }
    );

  } catch (error: unknown) {
    console.error('=== CREATE CASHFREE ORDER FAILED ===');
    const errorMessage = error instanceof Error ? error.message : 'Failed to create payment order';
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
