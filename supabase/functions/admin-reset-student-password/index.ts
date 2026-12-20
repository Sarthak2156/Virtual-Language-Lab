import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://virtual-language-lab.netlify.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

function parseAllowedOrigins(raw: string): string[] {
  const list = raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS;
}

function resolveAllowedOrigin(req: Request, allowedOrigins: string[]): string | null {
  const origin = req.headers.get('Origin')?.trim() ?? '';
  if (!origin) return allowedOrigins[0] ?? DEFAULT_ALLOWED_ORIGINS[0];
  return allowedOrigins.includes(origin) ? origin : null;
}

function buildCorsHeaders(allowedOrigin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function generateSecureTempPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$!%*?&';
  const all = upper + lower + digits + special;
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);

  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    special[bytes[3] % special.length],
  ];
  for (let i = 4; i < 12; i += 1) {
    chars.push(all[bytes[i] % all.length]);
  }
  return chars.join('');
}

Deno.serve(async (req) => {
  const allowedOrigins = parseAllowedOrigins(
    Deno.env.get('ALLOWED_ORIGIN') ?? DEFAULT_ALLOWED_ORIGINS.join(','),
  );
  const matchedOrigin = resolveAllowedOrigin(req, allowedOrigins);
  if (!matchedOrigin) {
    return new Response(JSON.stringify({ error: 'Forbidden: origin not allowed.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
    });
  }
  const corsHeaders = buildCorsHeaders(matchedOrigin);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration is incomplete.' }, 500, corsHeaders);
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Unauthorized: Bearer token required.' }, 401, corsHeaders);
    }

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !userData?.user?.id) {
      return jsonResponse({ error: 'Unauthorized: valid session required.' }, 401, corsHeaders);
    }

    const actorId = userData.user.id;
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: actorProfile } = await adminClient
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', actorId)
      .single();

    if (
      !actorProfile ||
      actorProfile.is_active !== true ||
      (actorProfile.role !== 'admin' && actorProfile.role !== 'teacher')
    ) {
      return jsonResponse(
        { error: 'Forbidden: only active Admin or Teacher accounts can reset student passwords.' },
        403,
        corsHeaders,
      );
    }

    const body = await req.json().catch(() => null);
    const studentId = typeof body?.studentId === 'string' ? body.studentId.trim() : '';
    const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : '';
    const reviewNote = typeof body?.reviewNote === 'string' ? body.reviewNote.trim().slice(0, 300) : null;

    if (!studentId) {
      return jsonResponse({ error: 'studentId is required.' }, 400, corsHeaders);
    }

    const { data: targetStudent } = await adminClient
      .from('profiles')
      .select('id, role, roll_number')
      .eq('id', studentId)
      .maybeSingle();

    if (!targetStudent || targetStudent.role !== 'student') {
      return jsonResponse({ error: 'Target student account not found.' }, 404, corsHeaders);
    }

    // If caller is Teacher, verify they own an active batch containing this student.
    if (actorProfile.role === 'teacher') {
      const { data: sb } = await adminClient
        .from('student_batches')
        .select('batch_id')
        .eq('student_id', studentId)
        .maybeSingle();

      if (!sb?.batch_id) {
        return jsonResponse({ error: 'Forbidden: student is not in an allocated batch.' }, 403, corsHeaders);
      }

      const [{ data: tb }, { data: batch }] = await Promise.all([
        adminClient
          .from('teacher_batches')
          .select('id')
          .eq('teacher_id', actorId)
          .eq('batch_id', sb.batch_id)
          .maybeSingle(),
        adminClient
          .from('batches')
          .select('id, is_active')
          .eq('id', sb.batch_id)
          .maybeSingle(),
      ]);

      if (!tb?.id || !batch || batch.is_active !== true) {
        return jsonResponse(
          { error: 'Forbidden: you can only reset passwords for students in your allocated active batches.' },
          403,
          corsHeaders,
        );
      }
    }

    const temporaryPassword = generateSecureTempPassword();

    const { error: resetErr } = await adminClient.auth.admin.updateUserById(studentId, {
      password: temporaryPassword,
    });

    if (resetErr) {
      return jsonResponse({ error: 'Unable to reset student Auth password.' }, 500, corsHeaders);
    }

    await adminClient
      .from('profiles')
      .update({
        password_reset_required: true,
        must_change_password: true,
      })
      .eq('id', studentId);

    const nowIso = new Date().toISOString();
    if (requestId) {
      await adminClient
        .from('password_reset_requests')
        .update({
          status: 'completed',
          reviewed_by: actorId,
          review_note: reviewNote,
          reviewed_at: nowIso,
          completed_at: nowIso,
        })
        .eq('id', requestId)
        .eq('student_id', studentId);
    }

    // Never log temporaryPassword; return once to authorized Admin/Teacher.
    return jsonResponse(
      {
        resetCompleted: true,
        enrollmentNumber: targetStudent.roll_number,
        temporaryPassword,
        message: 'Temporary password generated. The student will be forced to change it on next login.',
      },
      200,
      corsHeaders,
    );
  } catch {
    return jsonResponse({ error: 'Unexpected server error.' }, 500, corsHeaders);
  }
});
