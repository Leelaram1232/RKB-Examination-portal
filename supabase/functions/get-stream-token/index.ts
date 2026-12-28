// Edge function: get-stream-token
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped JSON from Supabase / AI providers */
// Issues short-lived LiveKit access tokens for students and admins.

// deno-lint-ignore-file no-explicit-any

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { AccessToken } from "https://esm.sh/livekit-server-sdk@2";
import { isPrivilegedCaller } from "../_shared/auth.ts";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const exam_id = body.exam_id as string | undefined;
    const session_id = body.session_id as string | undefined;
    const role = (body.role as string | undefined) ?? "student";

    if (!exam_id || !session_id) {
      return new Response(JSON.stringify({ error: "exam_id and session_id are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ error: "Supabase service credentials not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceKey);

    // Viewer (admin) tokens can watch every student's stream: admins only.
    if (role !== "student" && !(await isPrivilegedCaller(req))) {
      return new Response(JSON.stringify({ error: "Unauthorized: admin access required" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify that the session belongs to the exam (exam_sessions has no exam_id;
    // it is reached through the registration) and is still active.
    // Admin viewers pass a synthetic id (e.g. "admin-<ts>"), so only students are looked up.
    let sessionValid = true;
    if (role === "student") {
      const { data: session, error: sessionError } = await supabase
        .from("exam_sessions")
        .select("id, is_completed, registrations(exam_id)")
        .eq("id", session_id)
        .maybeSingle();
      const sessionExamId = (session as any)?.registrations?.exam_id;
      sessionValid = !sessionError && !!session && sessionExamId === exam_id && !session.is_completed;
    }

    if (!sessionValid) {
      return new Response(JSON.stringify({ error: "Invalid session or exam" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const livekitUrl = Deno.env.get("LIVEKIT_URL");
    const livekitKey = Deno.env.get("LIVEKIT_API_KEY");
    const livekitSecret = Deno.env.get("LIVEKIT_API_SECRET");

    if (!livekitUrl || !livekitKey || !livekitSecret) {
      return new Response(JSON.stringify({ error: "LiveKit environment variables not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const roomName = `exam-${exam_id}`;

    const at = new AccessToken(livekitKey, livekitSecret, {
      identity: session_id,
      ttl: 60 * 60, // 1 hour
    });

    at.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: role === "student",
      canSubscribe: role !== "student", // students must not see each other
    });

    // livekit-server-sdk v2: toJwt() returns a Promise
    const token = await at.toJwt();

    return new Response(
      JSON.stringify({
        url: livekitUrl,
        token,
        roomName,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e: any) {
    console.error("[get-stream-token] error:", e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

