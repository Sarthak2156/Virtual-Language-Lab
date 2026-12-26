import { isSupabaseConfigured, supabase } from './supabaseClient.js';
import {
  extractEdgeFunctionError,
  normalizeEmail,
  normalizeEnrollment,
} from './validation.js';

function ensureClient() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your staging .env.local file.',
    );
  }
  return supabase;
}

let inFlightRefreshPromise = null;

async function refreshAccessTokenOnce(client) {
  if (!inFlightRefreshPromise) {
    inFlightRefreshPromise = (async () => {
      try {
        const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
        if (refreshErr || !refreshed?.session?.access_token) {
          throw new Error('Your session has expired. Please sign out and sign in again.');
        }
        return refreshed.session.access_token;
      } finally {
        inFlightRefreshPromise = null;
      }
    })();
  }
  return inFlightRefreshPromise;
}

async function getAccessToken(client) {
  const { data: sessionData, error: sessionErr } = await client.auth.getSession();
  if (sessionErr) {
    throw new Error('Unable to read your login session. Please sign in again.');
  }

  const session = sessionData?.session ?? null;
  const nowSec = Math.floor(Date.now() / 1000);
  const isMissingOrExpiring =
    !session?.access_token ||
    (session.expires_at != null && Number(session.expires_at) <= nowSec + 30);

  if (isMissingOrExpiring) {
    return refreshAccessTokenOnce(client);
  }

  return session.access_token;
}

function isHttp401Error(err) {
  if (!err) return false;
  return Number(err?.context?.status ?? err?.status ?? 0) === 401;
}

async function invokeAuthenticatedFunction(client, functionName, body) {
  const accessToken = await getAccessToken(client);
  const firstResult = await client.functions.invoke(functionName, {
    body,
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!isHttp401Error(firstResult?.error)) {
    return firstResult;
  }

  const refreshedToken = await refreshAccessTokenOnce(client);
  return client.functions.invoke(functionName, {
    body,
    headers: {
      Authorization: `Bearer ${refreshedToken}`,
    },
  });
}

// ============================================================================
// AUTHENTICATION & PASSWORD MANAGEMENT
// ============================================================================

export async function fetchOwnProfile(userId) {
  const client = ensureClient();
  const { data, error } = await client
    .from('profiles')
    .select(
      'id, role, enrollment_number, email, first_name, middle_name, surname, full_name, department, branch, designation, is_active, must_change_password, profile_completed, password_changed_at, created_at',
    )
    .eq('id', userId)
    .maybeSingle();

  if (error) throw new Error(error.message || 'Unable to load profile.');
  return data ?? null;
}

export async function loginWithIdentifier(identifier, password) {
  const client = ensureClient();
  const cleanId = String(identifier ?? '').trim();
  const pwd = String(password ?? '');
  if (!cleanId || !pwd) {
    throw new Error('Enrollment number (or email) and password are required.');
  }

  // Teacher / Admin login by email directly through Supabase Auth
  if (cleanId.includes('@')) {
    const email = normalizeEmail(cleanId);
    const { data, error } = await client.auth.signInWithPassword({ email, password: pwd });
    if (error || !data?.user || !data?.session) {
      throw new Error('Invalid email or password.');
    }
    const profile = await fetchOwnProfile(data.user.id);
    if (!profile || !profile.is_active) {
      await client.auth.signOut();
      throw new Error('This account is inactive or unavailable.');
    }
    return { user: data.user, session: data.session, profile };
  }

  // Student login by enrollment number via server-side Edge Function
  // (never exposes synthetic Auth email to the browser)
  const enrollmentNumber = normalizeEnrollment(cleanId);
  const { data, error } = await client.functions.invoke('student-login', {
    body: { enrollmentNumber, password: pwd },
  });

  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'student-login'));
  }
  if (data?.error || !data?.session?.access_token || !data?.session?.refresh_token) {
    throw new Error(data?.error || 'Invalid enrollment number or password.');
  }

  const { data: sessionData, error: sessionErr } = await client.auth.setSession({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
  });
  if (sessionErr || !sessionData?.user) {
    throw new Error('Unable to establish authenticated session.');
  }

  const profile = await fetchOwnProfile(sessionData.user.id);
  if (!profile || !profile.is_active) {
    await client.auth.signOut();
    throw new Error('This account is inactive or unavailable.');
  }
  return { user: sessionData.user, session: sessionData.session, profile };
}

export async function completePasswordChange(newPassword, currentPassword = '') {
  const client = ensureClient();
  const body = currentPassword ? { newPassword, currentPassword } : { newPassword };
  const { data, error } = await invokeAuthenticatedFunction(client, 'complete-password-change', body);
  if (error) {
    throw new Error(await extractEdgeFunctionError(error, 'complete-password-change'));
  }
  if (data?.error || !data?.profile) {
    throw new Error(data?.error || 'Could not complete password change.');
  }
  return data.profile;
}

export async function submitPasswordResetRequest(identifier) {
  const client = ensureClient();
  const { data, error } = await client.rpc('submit_password_reset_request', {
    p_identifier: String(identifier ?? '').trim(),
  });
  if (error) throw new Error(error.message || 'Could not submit reset request.');
  return data;
}

export async function signOutUser() {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.auth.signOut();
}

export async function updateOwnProfile({
  firstName,
  middleName = '',
  surname,
  email = '',
  department,
  branch,
  designation = '',
}) {
  const client = ensureClient();
  const { data, error } = await client.rpc('update_own_profile', {
    p_first_name: String(firstName ?? '').trim(),
    p_middle_name: String(middleName ?? '').trim() || null,
    p_surname: String(surname ?? '').trim(),
    p_email: normalizeEmail(email) || null,
    p_department: String(department ?? '').trim() || null,
    p_branch: String(branch ?? '').trim() || null,
    p_designation: String(designation ?? '').trim() || null,
  });
  if (error) throw new Error(error.message || 'Unable to update profile.');
  return data;
}

export async function updateOwnStudentProfile({ fullName, email = '', department = '' }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('update_own_student_profile', {
    p_full_name: String(fullName ?? '').trim(),
    p_email: normalizeEmail(email) || null,
    p_department: String(department ?? '').trim() || null,
  });
  if (error) throw new Error(error.message || 'Unable to update profile.');
  return data;
}

// ============================================================================
// ADMIN API
// ============================================================================

export async function adminCreateUser(payload) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'admin-create-user', payload);
  if (error) throw new Error(await extractEdgeFunctionError(error, 'admin-create-user'));
  if (data?.error || !data?.profile) throw new Error(data?.error || 'User creation failed.');
  return data.profile;
}

export async function adminBulkCreateStudents(payload) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'admin-create-user', {
    action: 'bulk-students',
    ...payload,
  });
  if (error) throw new Error(await extractEdgeFunctionError(error, 'admin-create-user'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function adminResetPassword({ userId, tempPassword, requestId = null }) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'admin-reset-password', {
    userId,
    tempPassword,
    requestId,
  });
  if (error) throw new Error(await extractEdgeFunctionError(error, 'admin-reset-password'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function adminCheckDriveHealth() {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'drive-health-check', {});

  if (!error) {
    return {
      httpStatus: 200,
      connected: Boolean(data?.connected),
      folderAccessible: Boolean(data?.folderAccessible),
      errorCategory: typeof data?.errorCategory === 'string' ? data.errorCategory : null,
    };
  }

  const ctx = error?.context;
  const httpStatus = typeof ctx?.status === 'number' ? ctx.status : 500;
  let parsed = null;
  if (ctx && typeof ctx.json === 'function') {
    try {
      parsed = await ctx.json();
    } catch {
      parsed = null;
    }
  }

  return {
    httpStatus,
    connected: Boolean(parsed?.connected),
    folderAccessible: Boolean(parsed?.folderAccessible),
    errorCategory:
      typeof parsed?.errorCategory === 'string' && parsed.errorCategory.trim()
        ? parsed.errorCategory.trim()
        : httpStatus === 401
          ? 'UNAUTHORIZED'
          : httpStatus === 403
            ? 'FORBIDDEN'
            : 'DRIVE_HEALTH_CHECK_FAILED',
  };
}

const mediaUrlCache = new Map();

export async function uploadMediaFile({
  file,
  scope,
  mediaKind,
  versionId = null,
  activityId = null,
  attemptId = null,
}) {
  if (!file) throw new Error('Please choose a file to upload.');
  const client = ensureClient();

  const { data: initData, error: initErr } = await invokeAuthenticatedFunction(client, 'media-upload-init', {
    scope,
    mediaKind,
    fileName: file.name || 'upload',
    byteSize: file.size,
    mimeType: file.type || '',
    versionId,
    activityId,
    attemptId,
  });
  if (initErr) throw new Error(await extractEdgeFunctionError(initErr, 'media-upload-init'));
  const uploadUrl = initData?.resumableUploadUrl || initData?.signedUploadUrl;
  if (initData?.error || !uploadUrl || !initData?.mediaId) {
    throw new Error(initData?.error || 'Unable to initialize media upload.');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error('File upload to Google Drive failed. Please try again.');
  }

  let driveFileId = null;
  if (typeof putRes.json === 'function') {
    try {
      const putJson = await putRes.json();
      if (typeof putJson?.id === 'string' && putJson.id.trim()) {
        driveFileId = putJson.id.trim();
      }
    } catch {
      driveFileId = null;
    }
  }

  const { data: finData, error: finErr } = await invokeAuthenticatedFunction(client, 'media-upload-finalize', {
    mediaId: initData.mediaId,
    ...(driveFileId ? { driveFileId } : {}),
  });
  if (finErr) throw new Error(await extractEdgeFunctionError(finErr, 'media-upload-finalize'));
  if (finData?.error || !finData?.mediaId) {
    throw new Error(finData?.error || 'Unable to verify uploaded media.');
  }
  return finData;
}

export async function resolveMediaAccessUrls(mediaIds = []) {
  const uniqueIds = Array.from(
    new Set((Array.isArray(mediaIds) ? mediaIds : []).map((id) => String(id ?? '').trim().toLowerCase()).filter(Boolean)),
  );
  if (uniqueIds.length === 0) return {};

  const now = Date.now();
  const result = {};
  const missing = [];

  for (const id of uniqueIds) {
    const cached = mediaUrlCache.get(id);
    if (cached && cached.expiresAtMs > now + 15000) {
      result[id] = cached.entry;
    } else {
      missing.push(id);
    }
  }

  if (missing.length > 0) {
    const client = ensureClient();
    const { data, error } = await invokeAuthenticatedFunction(client, 'media-access', { mediaIds: missing });
    if (error) throw new Error(await extractEdgeFunctionError(error, 'media-access'));
    const urls = data?.urls ?? {};
    for (const [id, entry] of Object.entries(urls)) {
      const ttlMs = (Number(entry?.expiresIn) || 300) * 1000;
      mediaUrlCache.set(id, { entry, expiresAtMs: now + ttlMs });
      result[id] = entry;
    }
  }

  return result;
}

export async function deleteDraftMedia({ mediaId, versionId = null }) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'media-delete', {
    mediaId,
    versionId,
  });
  if (error) throw new Error(await extractEdgeFunctionError(error, 'media-delete'));
  if (data?.error) throw new Error(data.error);
  mediaUrlCache.delete(String(mediaId ?? '').toLowerCase());
  return data;
}

export async function deleteStudentResponseMedia({ mediaId }) {
  return deleteDraftMedia({ mediaId, versionId: null });
}

export async function adminFetchMediaBackupHealth() {
  const client = ensureClient();
  const { data, error } = await client.rpc('admin_get_media_backup_summary');
  if (error) throw new Error(error.message);
  return (
    data ?? {
      totalVerified: 0,
      backedUp: 0,
      pending: 0,
      failed: 0,
      drivePrimaryCount: 0,
      driveBackedCount: 0,
      legacyStorageCount: 0,
      evictedCount: 0,
      missingDriveCount: 0,
      cleanupCandidateCount: 0,
      recentFailures: [],
    }
  );
}

export async function adminRetryFailedMediaBackups() {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'media-backup-sync', {});
  if (error) throw new Error(await extractEdgeFunctionError(error, 'media-backup-sync'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function adminVerifyLegacyDriveMedia(limit = 20) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'media-backup-sync', {
    action: 'verify_legacy_drive',
    limit,
  });
  if (error) throw new Error(await extractEdgeFunctionError(error, 'media-backup-sync'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function adminEvictMigratedStorageCache(limit = 20) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'media-backup-sync', {
    action: 'evict_legacy_storage',
    limit,
  });
  if (error) throw new Error(await extractEdgeFunctionError(error, 'media-backup-sync'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function adminFetchUserDependencies(userId) {
  const client = ensureClient();
  const [memberships, attempts, allocations, evaluations] = await Promise.all([
    client.from('student_batch_memberships').select('id', { count: 'exact', head: true }).eq('student_id', userId),
    client.from('student_attempts').select('id', { count: 'exact', head: true }).eq('student_id', userId),
    client.from('teacher_subject_assignments').select('id', { count: 'exact', head: true }).eq('teacher_id', userId),
    client.from('evaluations').select('id', { count: 'exact', head: true }).eq('evaluated_by', userId),
  ]);
  return {
    memberships: memberships.count ?? 0,
    attempts: attempts.count ?? 0,
    allocations: allocations.count ?? 0,
    evaluations: evaluations.count ?? 0,
  };
}

export async function adminDeleteTestUser({ userId, confirmAcademicCleanup = false }) {
  const client = ensureClient();
  const { data, error } = await invokeAuthenticatedFunction(client, 'admin-delete-user', {
    userId,
    confirmAcademicCleanup: Boolean(confirmAcademicCleanup),
  });
  if (error) throw new Error(await extractEdgeFunctionError(error, 'admin-delete-user'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function adminUpdateProfileStatus(userId, isActive) {
  const client = ensureClient();
  const { data, error } = await client
    .from('profiles')
    .update({ is_active: Boolean(isActive) })
    .eq('id', userId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchOverview() {
  const client = ensureClient();
  const [profiles, batches, subjects, practicals, attempts, resets, assignments] = await Promise.all([
    client.from('profiles').select('id, role, is_active'),
    client.from('batches').select('id, is_active'),
    client.from('subjects').select('id, is_active'),
    client.from('practicals').select('id, is_active'),
    client.from('student_attempts').select('id, status, is_late'),
    client.from('password_reset_requests').select('id, status'),
    client.from('teacher_subject_assignments').select('id, is_active'),
  ]);
  for (const res of [profiles, batches, subjects, practicals, attempts, resets, assignments]) {
    if (res.error) throw new Error(res.error.message);
  }
  return {
    profiles: profiles.data ?? [],
    batches: batches.data ?? [],
    subjects: subjects.data ?? [],
    practicals: practicals.data ?? [],
    attempts: attempts.data ?? [],
    resets: resets.data ?? [],
    assignments: assignments.data ?? [],
  };
}

export async function adminFetchUsers() {
  const client = ensureClient();
  const [profilesRes, membershipsRes, batchesRes, resetsRes] = await Promise.all([
    client
      .from('profiles')
      .select('id, role, enrollment_number, email, first_name, middle_name, surname, full_name, department, branch, designation, is_active, must_change_password, profile_completed, created_at')
      .order('created_at', { ascending: false }),
    client
      .from('student_batch_memberships')
      .select('id, student_id, batch_id, is_active, joined_at, left_at, transfer_reason')
      .order('joined_at', { ascending: false }),
    client.from('batches').select('id, name, department, semester, is_active').order('name'),
    client
      .from('password_reset_requests')
      .select('id, user_id, identifier_submitted, status, resolution_note, created_at, resolved_at')
      .order('created_at', { ascending: false }),
  ]);
  if (profilesRes.error) throw new Error(profilesRes.error.message);
  if (membershipsRes.error) throw new Error(membershipsRes.error.message);
  if (batchesRes.error) throw new Error(batchesRes.error.message);
  if (resetsRes.error) throw new Error(resetsRes.error.message);
  return {
    profiles: profilesRes.data ?? [],
    memberships: membershipsRes.data ?? [],
    batches: batchesRes.data ?? [],
    resetRequests: resetsRes.data ?? [],
  };
}

export async function adminTransferStudentBatch({ studentId, newBatchId, reason }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('transfer_student_batch', {
    p_student_id: studentId,
    p_new_batch_id: newBatchId,
    p_reason: reason ?? '',
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchAcademics() {
  const client = ensureClient();
  const [years, batches, subjects, assignments, teachers, memberships] = await Promise.all([
    client.from('academic_years').select('*').order('label', { ascending: false }),
    client.from('batches').select('*, academic_years(label)').order('name'),
    client.from('subjects').select('*').order('code'),
    client
      .from('teacher_subject_assignments')
      .select('*, profiles!teacher_subject_assignments_teacher_id_fkey(id, full_name, email), batches(name, department, semester), subjects(code, name)')
      .order('assigned_at', { ascending: false }),
    client.from('profiles').select('id, full_name, email, is_active').eq('role', 'teacher').order('full_name'),
    client.from('student_batch_memberships').select('id, batch_id, student_id, is_active').eq('is_active', true),
  ]);
  for (const res of [years, batches, subjects, assignments, teachers, memberships]) {
    if (res.error) throw new Error(res.error.message);
  }
  return {
    academicYears: years.data ?? [],
    batches: batches.data ?? [],
    subjects: subjects.data ?? [],
    assignments: assignments.data ?? [],
    teachers: teachers.data ?? [],
    memberships: memberships.data ?? [],
  };
}

export async function adminCreateAcademicYear(payload) {
  const client = ensureClient();
  const { data, error } = await client.rpc('create_academic_year_safe', {
    p_label: payload.label,
    p_starts_on: payload.starts_on || null,
    p_ends_on: payload.ends_on || null,
    p_is_current: Boolean(payload.is_current),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminSetCurrentAcademicYear(yearId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_current_academic_year', {
    p_year_id: yearId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminSetAcademicYearArchiveStatus(yearId, isActive) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_academic_year_archive_status', {
    p_year_id: yearId,
    p_is_active: Boolean(isActive),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchAcademicYearDeletePreview(yearId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('get_academic_year_delete_preview', {
    p_year_id: yearId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteTestAcademicYear(yearId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_test_academic_year', {
    p_year_id: yearId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminCreateBatch(payload) {
  const client = ensureClient();
  const { data, error } = await client.from('batches').insert(payload).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminSetBatchArchiveStatus(batchId, isActive) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_batch_archive_status', {
    p_batch_id: batchId,
    p_is_active: Boolean(isActive),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminToggleBatch(id, isActive) {
  return adminSetBatchArchiveStatus(id, isActive);
}

export async function adminFetchBatchDeletePreview(batchId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('get_batch_delete_preview', {
    p_batch_id: batchId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteTestBatch({ batchId, confirmAcademicCleanup = false }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_test_batch', {
    p_batch_id: batchId,
    p_confirm_academic_cleanup: Boolean(confirmAcademicCleanup),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminCreateSubject(payload) {
  const client = ensureClient();
  const { data, error } = await client
    .from('subjects')
    .insert({ ...payload, code: String(payload.code ?? '').trim().toUpperCase() })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminSetSubjectArchiveStatus(subjectId, isActive) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_subject_archive_status', {
    p_subject_id: subjectId,
    p_is_active: Boolean(isActive),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminToggleSubject(id, isActive) {
  return adminSetSubjectArchiveStatus(id, isActive);
}

export async function adminFetchSubjectDeletePreview(subjectId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('get_subject_delete_preview', {
    p_subject_id: subjectId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteTestSubject(subjectId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_test_subject', {
    p_subject_id: subjectId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminAssignTeacherSubject({ teacherId, batchId, subjectId }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('assign_teacher_subject', {
    p_teacher_id: teacherId,
    p_batch_id: batchId,
    p_subject_id: subjectId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminSetTeacherAllocationArchiveStatus(allocationId, isActive) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_teacher_allocation_archive_status', {
    p_allocation_id: allocationId,
    p_is_active: Boolean(isActive),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchTeacherAllocationDeletePreview(allocationId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('get_teacher_allocation_delete_preview', {
    p_allocation_id: allocationId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteTestTeacherAllocation(allocationId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_test_teacher_allocation', {
    p_allocation_id: allocationId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchPracticals() {
  const client = ensureClient();
  const [practicals, versions, subjects, batches, assignments] = await Promise.all([
    client.from('practicals').select('*, subjects(code, name)').order('number'),
    client.from('practical_versions').select('*').order('version_number', { ascending: false }),
    client.from('subjects').select('*').eq('is_active', true).order('code'),
    client.from('batches').select('*').eq('is_active', true).order('name'),
    client
      .from('practical_assignments')
      .select('*, practicals(number, title), practical_versions(version_number, status), batches(name), subjects(code)')
      .order('created_at', { ascending: false }),
  ]);
  return {
    practicals: practicals.data ?? [],
    versions: versions.data ?? [],
    subjects: subjects.data ?? [],
    batches: batches.data ?? [],
    assignments: assignments.data ?? [],
  };
}

export async function adminFetchVersionActivities(versionId) {
  const client = ensureClient();
  const { data, error } = await client
    .from('practical_activities')
    .select('*')
    .eq('practical_version_id', versionId)
    .order('sort_order');
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function adminCreatePracticalWithDraft({ subjectId, number, title, description, instructions, practicalType, maxMarks }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('create_practical_with_draft', {
    p_subject_id: subjectId,
    p_number: Number(number),
    p_title: title.trim(),
    p_description: description ?? '',
    p_instructions: instructions ?? '',
    p_practical_type: practicalType,
    p_max_marks: Number(maxMarks),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminUpdateDraftVersion(versionId, updates) {
  const client = ensureClient();
  const { data, error } = await client
    .from('practical_versions')
    .update(updates)
    .eq('id', versionId)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminSaveActivity(activity) {
  const client = ensureClient();
  if (activity.id) {
    const { data, error } = await client
      .from('practical_activities')
      .update({
        sort_order: Number(activity.sort_order),
        activity_type: activity.activity_type,
        grading_mode: activity.grading_mode,
        is_required: activity.is_required !== false,
        prompt: activity.prompt,
        config_json: activity.config_json ?? {},
        answer_key_json: activity.grading_mode === 'auto' ? activity.answer_key_json : null,
        max_marks: Number(activity.max_marks),
      })
      .eq('id', activity.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }
  const { data, error } = await client
    .from('practical_activities')
    .insert({
      practical_version_id: activity.practical_version_id,
      sort_order: Number(activity.sort_order),
      activity_type: activity.activity_type,
      grading_mode: activity.grading_mode,
      is_required: activity.is_required !== false,
      prompt: activity.prompt,
      config_json: activity.config_json ?? {},
      answer_key_json: activity.grading_mode === 'auto' ? activity.answer_key_json : null,
      max_marks: Number(activity.max_marks),
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminReorderActivities(versionId, orderedIds) {
  const client = ensureClient();
  const { data, error } = await client.rpc('reorder_draft_activities', {
    p_version_id: versionId,
    p_ordered_ids: orderedIds,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteActivity(activityId) {
  const client = ensureClient();
  const { error } = await client.from('practical_activities').delete().eq('id', activityId);
  if (error) throw new Error(error.message);
}

export async function adminPublishVersion(versionId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('publish_practical_version', { p_version_id: versionId });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminCloneVersion(versionId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('clone_practical_version', { p_source_version_id: versionId });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteUnassignedDraftPractical(practicalId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_unassigned_draft_practical', {
    p_practical_id: practicalId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteDraftVersion(versionId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_draft_practical_version', {
    p_version_id: versionId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminAssignPractical({ practicalId, versionId, batchId, subjectId, dueAt }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('assign_practical_to_batch', {
    p_practical_id: practicalId,
    p_version_id: versionId,
    p_batch_id: batchId,
    p_subject_id: subjectId,
    p_due_at: dueAt || null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchPracticalManagement() {
  const client = ensureClient();
  const [
    academicYears,
    batches,
    subjects,
    practicals,
    versions,
    assignments,
    allocations,
    memberships,
    attempts,
    permissions,
  ] = await Promise.all([
    client.from('academic_years').select('id, label, is_current, is_active').order('label', { ascending: false }),
    client.from('batches').select('id, name, department, semester, academic_year_id, is_active, academic_years(id, label)').order('name'),
    client.from('subjects').select('id, code, name, is_active').order('code'),
    client.from('practicals').select('id, number, title, subject_id, is_active, subjects(id, code, name)').order('number'),
    client.from('practical_versions').select('id, practical_id, version_number, status, title, max_marks, practical_type, published_at').order('version_number', { ascending: false }),
    client
      .from('practical_assignments')
      .select(
        'id, practical_id, practical_version_id, batch_id, subject_id, due_at, is_open, created_at, practicals(id, number, title, is_active), practical_versions(id, version_number, status, title, max_marks, practical_type), batches(id, name, department, semester, academic_year_id, is_active, academic_years(id, label)), subjects(id, code, name)',
      )
      .order('created_at', { ascending: false }),
    client
      .from('teacher_subject_assignments')
      .select('id, teacher_id, batch_id, subject_id, is_active, profiles!teacher_subject_assignments_teacher_id_fkey(id, full_name)')
      .eq('is_active', true),
    client
      .from('student_batch_memberships')
      .select('id, student_id, batch_id, is_active, profiles!student_batch_memberships_student_id_fkey(id, full_name, enrollment_number, is_active)')
      .eq('is_active', true),
    client
      .from('student_attempts')
      .select('id, practical_assignment_id, student_id, attempt_number, status, is_late, auto_score, submitted_at, evaluations(id, total_marks, max_marks, is_published, published_at)')
      .order('attempt_number', { ascending: false }),
    client
      .from('resubmission_permissions')
      .select('id, practical_assignment_id, student_id, consumed_at, is_revoked'),
  ]);

  for (const res of [
    academicYears,
    batches,
    subjects,
    practicals,
    versions,
    assignments,
    allocations,
    memberships,
    attempts,
    permissions,
  ]) {
    if (res.error) throw new Error(res.error.message);
  }

  return {
    academicYears: academicYears.data ?? [],
    batches: batches.data ?? [],
    subjects: subjects.data ?? [],
    practicals: practicals.data ?? [],
    versions: versions.data ?? [],
    assignments: assignments.data ?? [],
    allocations: allocations.data ?? [],
    memberships: memberships.data ?? [],
    attempts: attempts.data ?? [],
    permissions: permissions.data ?? [],
  };
}

export async function adminSetAssignmentAvailability(assignmentId, isOpen) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_practical_assignment_availability', {
    p_assignment_id: assignmentId,
    p_is_open: Boolean(isOpen),
  });
  if (error) throw new Error(error.message);
  return data;
}
export async function adminUpdateAssignmentDueDate(assignmentId, dueAt) {
  const client = ensureClient();
  const { data, error } = await client.rpc(
    'admin_update_practical_assignment_due_date',
    {
      p_assignment_id: assignmentId,
      p_due_at: dueAt || null,
    }
  );

  if (error) throw new Error(error.message);
  return data;
}
export async function adminSetPracticalArchiveStatus(practicalId, isActive) {
  const client = ensureClient();
  const { data, error } = await client.rpc('set_practical_archive_status', {
    p_practical_id: practicalId,
    p_is_active: Boolean(isActive),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminDeleteTestPractical(assignmentId, confirmWithSubmissions = false) {
  const client = ensureClient();
  const { data, error } = await client.rpc('delete_test_practical_assignment', {
    p_assignment_id: assignmentId,
    p_confirm_with_submissions: Boolean(confirmWithSubmissions),
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function adminFetchAssignmentDetail(assignmentId) {
  const client = ensureClient();
  const { data: assignment, error: aErr } = await client
    .from('practical_assignments')
    .select(
      '*, practicals(id, number, title), practical_versions(id, version_number, status, title, description, instructions, max_marks, practical_type, published_at), batches(id, name, department, semester, academic_years(id, label)), subjects(id, code, name)',
    )
    .eq('id', assignmentId)
    .single();
  if (aErr) throw new Error(aErr.message);

  const [memberships, allocation, attempts, permissions] = await Promise.all([
    client
      .from('student_batch_memberships')
      .select('id, student_id, batch_id, is_active, profiles!student_batch_memberships_student_id_fkey(id, full_name, enrollment_number, email, is_active)')
      .eq('batch_id', assignment.batch_id)
      .eq('is_active', true),
    client
      .from('teacher_subject_assignments')
      .select('id, teacher_id, profiles!teacher_subject_assignments_teacher_id_fkey(id, full_name, email)')
      .eq('batch_id', assignment.batch_id)
      .eq('subject_id', assignment.subject_id)
      .eq('is_active', true)
      .maybeSingle(),
    client
      .from('student_attempts')
      .select(
        'id, practical_assignment_id, student_id, attempt_number, status, is_late, auto_score, submitted_at, profiles(id, full_name, enrollment_number, email), evaluations(id, total_marks, max_marks, feedback, is_published, published_at)',
      )
      .eq('practical_assignment_id', assignmentId)
      .order('attempt_number', { ascending: false }),
    client
      .from('resubmission_permissions')
      .select('*')
      .eq('practical_assignment_id', assignmentId)
      .order('granted_at', { ascending: false }),
  ]);

  for (const res of [memberships, allocation, attempts, permissions]) {
    if (res.error) throw new Error(res.error.message);
  }

  return {
    assignment,
    memberships: memberships.data ?? [],
    teacher: allocation.data?.profiles ?? null,
    attempts: attempts.data ?? [],
    permissions: permissions.data ?? [],
  };
}

export async function adminFetchAuditLogs() {
  const client = ensureClient();
  const { data, error } = await client
    .from('audit_logs')
    .select('id, actor_id, action, target_type, target_id, metadata_json, created_at')
    .order('created_at', { ascending: false })
    .limit(150);
  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const actorIds = Array.from(new Set(rows.map((row) => row.actor_id).filter(Boolean)));
  if (actorIds.length === 0) {
    return rows.map((row) => ({ ...row, profiles: null }));
  }

  const profileMap = new Map();
  const { data: profileRows, error: profileError } = await client
    .from('profiles')
    .select('id, full_name, role')
    .in('id', actorIds);

  if (!profileError && Array.isArray(profileRows)) {
    for (const p of profileRows) {
      profileMap.set(p.id, { full_name: p.full_name, role: p.role });
    }
  }

  return rows.map((row) => ({
    ...row,
    profiles: row.actor_id ? profileMap.get(row.actor_id) ?? null : null,
  }));
}

// ============================================================================
// TEACHER API
// ============================================================================

export async function teacherFetchDashboard(teacherId) {
  const client = ensureClient();
  const [allocations, assignments, attempts, memberships, permissions] = await Promise.all([
    client
      .from('teacher_subject_assignments')
      .select('*, batches(id, name, department, semester, is_active), subjects(id, code, name)')
      .eq('teacher_id', teacherId)
      .eq('is_active', true),
    client
      .from('practical_assignments')
      .select('*, practicals(number, title), practical_versions(version_number, max_marks, practical_type), batches(id, name), subjects(id, code, name)')
      .order('created_at', { ascending: false }),
    client
      .from('student_attempts')
      .select(
        'id, practical_assignment_id, student_id, attempt_number, status, is_late, auto_score, submitted_at, profiles(id, full_name, enrollment_number), practical_assignments(id, batch_id, subject_id, batches(name), subjects(code), practicals(number, title)), evaluations(id, total_marks, max_marks, is_published, published_at)',
      )
      .order('attempt_number', { ascending: false }),
    client
      .from('student_batch_memberships')
      .select('id, student_id, batch_id, is_active, profiles!student_batch_memberships_student_id_fkey(id, full_name, enrollment_number, email, is_active)')
      .eq('is_active', true),
    client
      .from('resubmission_permissions')
      .select('id, practical_assignment_id, student_id, granted_at, consumed_at, is_revoked, reason'),
  ]);

  for (const res of [allocations, assignments, attempts, memberships, permissions]) {
    if (res.error) throw new Error(res.error.message);
  }

  return {
    allocations: allocations.data ?? [],
    assignments: assignments.data ?? [],
    attempts: attempts.data ?? [],
    memberships: memberships.data ?? [],
    permissions: permissions.data ?? [],
  };
}

export async function teacherFetchAssignmentManagement(assignmentId) {
  const client = ensureClient();
  const { data: assignment, error: aErr } = await client
    .from('practical_assignments')
    .select(
      '*, practicals(number, title), practical_versions(id, version_number, title, max_marks, practical_type), batches(id, name, department, semester, is_active), subjects(id, code, name)',
    )
    .eq('id', assignmentId)
    .single();
  if (aErr) throw new Error(aErr.message);

  const [memberships, attempts, permissions] = await Promise.all([
    client
      .from('student_batch_memberships')
      .select('id, student_id, batch_id, is_active, profiles!student_batch_memberships_student_id_fkey(id, full_name, enrollment_number, email, is_active)')
      .eq('batch_id', assignment.batch_id)
      .eq('is_active', true),
    client
      .from('student_attempts')
      .select(
        'id, practical_assignment_id, student_id, attempt_number, status, is_late, auto_score, submitted_at, profiles(id, full_name, enrollment_number, email), evaluations(id, total_marks, max_marks, feedback, is_published, published_at)',
      )
      .eq('practical_assignment_id', assignmentId)
      .order('attempt_number', { ascending: false }),
    client
      .from('resubmission_permissions')
      .select('*')
      .eq('practical_assignment_id', assignmentId)
      .order('granted_at', { ascending: false }),
  ]);

  for (const res of [memberships, attempts, permissions]) {
    if (res.error) throw new Error(res.error.message);
  }

  return {
    assignment,
    memberships: memberships.data ?? [],
    attempts: attempts.data ?? [],
    permissions: permissions.data ?? [],
  };
}

export async function teacherFetchAttemptReview(attemptId) {
  const client = ensureClient();
  const { data: attempt, error: aErr } = await client
    .from('student_attempts')
    .select(
      '*, profiles(id, full_name, enrollment_number, email), practical_assignments(id, due_at, batch_id, subject_id, batches(name), subjects(code, name), practicals(number, title)), practical_versions(*)',
    )
    .eq('id', attemptId)
    .single();
  if (aErr) throw new Error(aErr.message);

  const [activities, responses, evaluation, permissions, history] = await Promise.all([
    client
      .from('student_practical_activities')
      .select('*')
      .eq('practical_version_id', attempt.practical_version_id)
      .order('sort_order'),
    client.from('attempt_responses').select('*').eq('attempt_id', attemptId),
    client.from('evaluations').select('*').eq('attempt_id', attemptId).maybeSingle(),
    client
      .from('resubmission_permissions')
      .select('*')
      .eq('practical_assignment_id', attempt.practical_assignment_id)
      .eq('student_id', attempt.student_id)
      .order('granted_at', { ascending: false }),
    client
      .from('student_attempts')
      .select('id, attempt_number, status, is_late, auto_score, submitted_at, evaluations(id, total_marks, max_marks, is_published)')
      .eq('practical_assignment_id', attempt.practical_assignment_id)
      .eq('student_id', attempt.student_id)
      .order('attempt_number', { ascending: false }),
  ]);

  const evalRow = evaluation.data ?? null;
  let rubricScores = [];
  if (evalRow?.id) {
    const rubricRes = await client
      .from('activity_rubric_scores')
      .select('*')
      .eq('evaluation_id', evalRow.id);
    rubricScores = rubricRes.data ?? [];
  }

  const rubricCriteriaByActivity = {};
  for (const act of activities.data ?? []) {
    if (Array.isArray(act.config_json?.rubric)) {
      rubricCriteriaByActivity[act.id] = act.config_json.rubric;
    }
  }

  const answerKeysByActivity = {};
  const keyRes = await client
    .from('practical_activities')
    .select('id, answer_key_json')
    .eq('practical_version_id', attempt.practical_version_id);
  if (!keyRes.error) {
    for (const row of keyRes.data ?? []) {
      if (row.answer_key_json) {
        answerKeysByActivity[row.id] = row.answer_key_json;
      }
      if (!rubricCriteriaByActivity[row.id] && Array.isArray(row.answer_key_json?.rubric)) {
        rubricCriteriaByActivity[row.id] = row.answer_key_json.rubric;
      }
    }
  }

  return {
    attempt,
    activities: activities.data ?? [],
    responses: responses.data ?? [],
    evaluation: evalRow,
    rubricScores,
    permissions: permissions.data ?? [],
    attemptHistory: history.data ?? [],
    rubricCriteriaByActivity,
    answerKeysByActivity,
  };
}

export async function teacherSaveEvaluation({ attemptId, totalMarks = null, feedback, publish, rubric = [] }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('save_evaluation', {
    p_attempt_id: attemptId,
    p_total_marks: totalMarks === null || totalMarks === undefined ? null : Number(totalMarks),
    p_feedback: feedback ?? '',
    p_publish: Boolean(publish),
    p_rubric: rubric,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function teacherGrantResubmission({ assignmentId, studentId, reason }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('grant_resubmission_permission', {
    p_assignment_id: assignmentId,
    p_student_id: studentId,
    p_reason: reason ?? '',
  });
  if (error) throw new Error(error.message);
  return data;
}

// ============================================================================
// STUDENT API
// ============================================================================

export async function studentFetchDashboard(studentId) {
  const client = ensureClient();
  const [memberships, assignments, attempts, evaluations, permissions] = await Promise.all([
    client
      .from('student_batch_memberships')
      .select('*, batches(id, name, department, semester, academic_years(label))')
      .eq('student_id', studentId)
      .order('joined_at', { ascending: false }),
    client
      .from('practical_assignments')
      .select('*, practicals(number, title, is_active), practical_versions(version_number, title, description, practical_type, max_marks), subjects(code, name)')
      .order('created_at', { ascending: false }),
    client
      .from('student_attempts')
      .select('*')
      .eq('student_id', studentId)
      .order('attempt_number', { ascending: false }),
    client
      .from('evaluations')
      .select('*, student_attempts(practical_assignment_id, attempt_number, submitted_at, is_late, auto_score)')
      .eq('is_published', true),
    client
      .from('resubmission_permissions')
      .select('*')
      .eq('student_id', studentId)
      .is('consumed_at', null)
      .eq('is_revoked', false),
  ]);

  const activeMembership = (memberships.data ?? []).find((m) => m.is_active) ?? null;
  let teachers = [];
  if (activeMembership?.batch_id) {
    const tRes = await client
      .from('teacher_subject_assignments')
      .select('id, subject_id, subjects(code, name), profiles!teacher_subject_assignments_teacher_id_fkey(full_name)')
      .eq('batch_id', activeMembership.batch_id)
      .eq('is_active', true);
    if (tRes.error) throw new Error(tRes.error.message);
    teachers = tRes.data ?? [];
  }

  return {
    activeMembership,
    membershipHistory: memberships.data ?? [],
    teachers,
    assignments: assignments.data ?? [],
    attempts: attempts.data ?? [],
    evaluations: evaluations.data ?? [],
    activePermissions: permissions.data ?? [],
  };
}

export async function studentFetchPracticalWorkspace(assignmentId) {
  const client = ensureClient();
  const { data: assignment, error: aErr } = await client
    .from('practical_assignments')
    .select('*, practicals(number, title), practical_versions(*), subjects(code, name)')
    .eq('id', assignmentId)
    .single();
  if (aErr) throw new Error(aErr.message);

  const [attempts, permissions] = await Promise.all([
    client
      .from('student_attempts')
      .select('*')
      .eq('practical_assignment_id', assignmentId)
      .order('attempt_number', { ascending: false }),
    client
      .from('resubmission_permissions')
      .select('*')
      .eq('practical_assignment_id', assignmentId)
      .is('consumed_at', null)
      .eq('is_revoked', false),
  ]);

  const attemptList = attempts.data ?? [];
  const activeAttempt = attemptList.find((a) => a.status === 'in_progress') ?? attemptList[0] ?? null;
  const targetVersionId = activeAttempt?.practical_version_id ?? assignment.practical_version_id;

  const activities = await client
    .from('student_practical_activities')
    .select('*')
    .eq('practical_version_id', targetVersionId)
    .order('sort_order');

  let responses = [];
  let evaluation = null;
  let rubricScores = [];

  if (activeAttempt) {
    const [respRes, evalRes] = await Promise.all([
      client.from('attempt_responses').select('*').eq('attempt_id', activeAttempt.id),
      client
        .from('evaluations')
        .select('*, profiles!evaluations_evaluated_by_fkey(full_name)')
        .eq('attempt_id', activeAttempt.id)
        .eq('is_published', true)
        .maybeSingle(),
    ]);
    responses = respRes.data ?? [];
    evaluation = evalRes.data ?? null;

    if (evaluation?.id) {
      const rubricRes = await client
        .from('activity_rubric_scores')
        .select('id, activity_id, marks_awarded, remarks')
        .eq('evaluation_id', evaluation.id);
      if (!rubricRes.error) {
        rubricScores = rubricRes.data ?? [];
      }
    }
  }

  return {
    assignment,
    activities: activities.data ?? [],
    attempts: attemptList,
    activeAttempt,
    responses,
    evaluation,
    rubricScores,
    hasResubmissionPermission: (permissions.data ?? []).length > 0,
  };
}

export async function studentStartAttempt(assignmentId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('start_student_attempt', {
    p_assignment_id: assignmentId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function studentSaveResponse({ attemptId, activityId, responseJson }) {
  const client = ensureClient();
  const { data, error } = await client.rpc('save_student_response', {
    p_attempt_id: attemptId,
    p_activity_id: activityId,
    p_response_json: responseJson ?? {},
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function studentSubmitAttempt(attemptId) {
  const client = ensureClient();
  const { data, error } = await client.rpc('submit_student_attempt', {
    p_attempt_id: attemptId,
  });
  if (error) throw new Error(error.message);
  return data;
}

// ============================================================================
// NOTIFICATIONS API (Shared)
// ============================================================================

export async function fetchNotifications() {
  const client = ensureClient();
  const { data, error } = await client
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function markNotificationRead(id) {
  const client = ensureClient();
  const { error } = await client.from('notifications').update({ is_read: true }).eq('id', id);
  if (error) throw new Error(error.message);
}

// ============================================================================
// ACADEMIC REPORTING API (V6 Phase A)
// ============================================================================

export async function adminFetchAcademicReport({
  reportType = 'practical_results',
  filters = {},
  sortBy = 'default',
  sortDir = 'desc',
  page = 1,
  pageSize = 50,
} = {}) {
  const client = ensureClient();
  const { data, error } = await client.rpc('admin_get_academic_report', {
    p_report_type: reportType,
    p_filters: filters,
    p_sort_by: sortBy,
    p_sort_dir: sortDir,
    p_page: page,
    p_page_size: pageSize,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function teacherFetchAcademicReport({
  reportType = 'student_results',
  filters = {},
  sortBy = 'default',
  sortDir = 'desc',
  page = 1,
  pageSize = 50,
} = {}) {
  const client = ensureClient();
  const { data, error } = await client.rpc('teacher_get_academic_report', {
    p_report_type: reportType,
    p_filters: filters,
    p_sort_by: sortBy,
    p_sort_dir: sortDir,
    p_page: page,
    p_page_size: pageSize,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function studentFetchAcademicReport({
  filters = {},
  sortBy = 'default',
  sortDir = 'asc',
  page = 1,
  pageSize = 50,
} = {}) {
  const client = ensureClient();
  const { data, error } = await client.rpc('student_get_academic_report', {
    p_filters: filters,
    p_sort_by: sortBy,
    p_sort_dir: sortDir,
    p_page: page,
    p_page_size: pageSize,
  });
  if (error) throw new Error(error.message);
  return data;
}
