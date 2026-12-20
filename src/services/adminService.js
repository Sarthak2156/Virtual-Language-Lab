import { isSupabaseConfigured, supabase } from '../lib/supabaseClient.js';
import { formatEdgeFunctionError } from '../utils/edgeFunctionError.js';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    );
  }
}

/**
 * Fetch complete institutional dataset for the Admin Dashboard.
 * Protected by private.is_admin() RLS policies.
 * @returns {Promise<object>}
 */
export async function fetchAdminDashboardData() {
  ensureConfigured();

  const allResults = await Promise.all([
    supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false }),
    supabase
      .from('batches')
      .select('*')
      .order('name', { ascending: true }),
    supabase
      .from('teacher_batches')
      .select('id, teacher_id, batch_id, subject_code, created_at'),
    supabase
      .from('student_batches')
      .select('id, student_id, batch_id, assigned_by, created_at'),
    supabase
      .from('student_enrollments')
      .select('*')
      .order('created_at', { ascending: false }),
    supabase
      .from('practicals')
      .select('*')
      .order('practical_number', { ascending: true }),
    supabase
      .from('practical_attempts')
      .select('*')
      .order('updated_at', { ascending: false }),
    supabase
      .from('resubmission_permissions')
      .select('*'),
    supabase
      .from('profile_update_requests')
      .select('*')
      .order('created_at', { ascending: false }),
    supabase
      .from('password_reset_requests')
      .select('*')
      .order('created_at', { ascending: false }),
    supabase.rpc('admin_get_student_auth_status'),
  ]);

  const [
    profilesRes,
    batchesRes,
    teacherBatchesRes,
    studentBatchesRes,
    enrollmentsRes,
    practicalsRes,
    attemptsRes,
    resubRes,
    profileReqRes,
    resetReqRes,
    authStatusRes,
  ] = allResults;

  const firstError = [
    profilesRes.error,
    batchesRes.error,
    teacherBatchesRes.error,
    studentBatchesRes.error,
    enrollmentsRes.error,
    practicalsRes.error,
    attemptsRes.error,
    resubRes.error,
  ].find(Boolean);

  if (firstError) {
    throw new Error(firstError.message || 'Unable to load Admin Dashboard data.');
  }

  const allProfiles = profilesRes.data ?? [];
  return {
    teachers: allProfiles.filter((p) => p.role === 'teacher'),
    students: allProfiles.filter((p) => p.role === 'student'),
    admins: allProfiles.filter((p) => p.role === 'admin'),
    batches: batchesRes.data ?? [],
    teacherBatches: teacherBatchesRes.data ?? [],
    studentBatches: studentBatchesRes.data ?? [],
    enrollments: enrollmentsRes.data ?? [],
    practicals: practicalsRes.data ?? [],
    attempts: attemptsRes.data ?? [],
    resubmissionPermissions: resubRes.data ?? [],
    profileRequests: profileReqRes.error ? [] : profileReqRes.data ?? [],
    passwordResetRequests: resetReqRes.error ? [] : resetReqRes.data ?? [],
    authStatuses: authStatusRes.error ? [] : authStatusRes.data ?? [],
  };
}

/**
 * Approve or reject a student profile update request (Admin only).
 */
export async function reviewProfileUpdateRequestAdmin({
  requestId,
  adminId,
  decision,
  approvedFields = ['full_name'],
  reviewNote = '',
  expiresHours = 72,
}) {
  ensureConfigured();
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new Error('Decision must be "approved" or "rejected".');
  }
  const now = new Date();
  const expiresAt =
    decision === 'approved'
      ? new Date(now.getTime() + Math.max(1, Number(expiresHours) || 72) * 3600 * 1000).toISOString()
      : null;

  const { data, error } = await supabase
    .from('profile_update_requests')
    .update({
      status: decision,
      approved_fields: decision === 'approved' ? approvedFields : [],
      reviewed_by: adminId,
      review_note: String(reviewNote ?? '').trim() || null,
      reviewed_at: now.toISOString(),
      permission_expires_at: expiresAt,
    })
    .eq('id', requestId)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not review profile update request.');
  }
  return data;
}

/**
 * Provision a Teacher account securely via the admin-provision-teacher Edge Function.
 * Never exposes service-role keys in the browser.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function provisionTeacherAccount({
  fullName,
  email,
  designation,
  department,
  isActive = true,
  mode = 'invite',
  temporaryPassword = '',
}) {
  ensureConfigured();
  const { data, error } = await supabase.functions.invoke('admin-provision-teacher', {
    body: {
      fullName,
      email,
      designation,
      department,
      isActive,
      mode,
      temporaryPassword,
    },
  });

  if (error) {
    throw new Error(await formatEdgeFunctionError(error, 'admin-provision-teacher'));
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  return data;
}

/**
 * Reset a student's password securely via admin-reset-student-password Edge Function.
 */
export async function resetStudentPasswordAdmin({ studentId, requestId = '', reviewNote = '' }) {
  ensureConfigured();
  const { data, error } = await supabase.functions.invoke('admin-reset-student-password', {
    body: { studentId, requestId, reviewNote },
  });

  if (error) {
    throw new Error(await formatEdgeFunctionError(error, 'admin-reset-student-password'));
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  return data;
}

/**
 * Update permitted teacher profile fields or activation status as Admin.
 */
export async function updateUserProfileAdmin(profileId, updates) {
  ensureConfigured();
  const payload = {};
  if (updates.full_name !== undefined) payload.full_name = String(updates.full_name).trim();
  if (updates.designation !== undefined) payload.designation = String(updates.designation).trim() || null;
  if (updates.department !== undefined) payload.department = String(updates.department).trim() || null;
  if (updates.semester !== undefined) payload.semester = String(updates.semester).trim() || null;
  if (updates.is_active !== undefined) payload.is_active = Boolean(updates.is_active);

  const { data, error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', profileId)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update user profile.');
  }
  return data;
}

/**
 * Create a new batch and optionally allocate an initial teacher.
 */
export async function createBatchWithTeacher({
  name,
  department,
  semester,
  academicYear,
  subjectCode,
  isActive = true,
  teacherId = '',
}) {
  ensureConfigured();
  const cleanName = String(name ?? '').trim();
  if (!cleanName) {
    throw new Error('Batch name is required.');
  }

  const { data: batch, error } = await supabase
    .from('batches')
    .insert({
      name: cleanName,
      department: String(department ?? '').trim() || null,
      semester: String(semester ?? '').trim() || null,
      academic_year: String(academicYear ?? '').trim() || null,
      subject_code: String(subjectCode ?? '').trim() || null,
      is_active: Boolean(isActive),
    })
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not create batch.');
  }

  if (teacherId) {
    await allocateTeacherToBatchAdmin({
      teacherId,
      batchId: batch.id,
      subjectCode: subjectCode || null,
    });
  }

  return batch;
}

export async function updateBatchAdmin(batchId, updates) {
  ensureConfigured();
  const payload = {};
  if (updates.name !== undefined) payload.name = String(updates.name).trim();
  if (updates.department !== undefined) payload.department = String(updates.department).trim() || null;
  if (updates.semester !== undefined) payload.semester = String(updates.semester).trim() || null;
  if (updates.academic_year !== undefined) payload.academic_year = String(updates.academic_year).trim() || null;
  if (updates.subject_code !== undefined) payload.subject_code = String(updates.subject_code).trim() || null;
  if (updates.is_active !== undefined) payload.is_active = Boolean(updates.is_active);

  const { data, error } = await supabase
    .from('batches')
    .update(payload)
    .eq('id', batchId)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update batch.');
  }
  return data;
}

export async function allocateTeacherToBatchAdmin({ teacherId, batchId, subjectCode = null }) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('teacher_batches')
    .upsert(
      {
        teacher_id: teacherId,
        batch_id: batchId,
        subject_code: subjectCode || null,
      },
      { onConflict: 'teacher_id,batch_id' },
    )
    .select('id, teacher_id, batch_id, subject_code')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not allocate teacher to batch.');
  }
  return data;
}

export async function removeTeacherAllocationAdmin(allocationId) {
  ensureConfigured();
  const { error } = await supabase
    .from('teacher_batches')
    .delete()
    .eq('id', allocationId);

  if (error) {
    throw new Error(error.message || 'Could not remove teacher allocation.');
  }
}

/**
 * Import validated pre-enrollment records into public.student_enrollments.
 * Never overwrites existing profiles or duplicates.
 * @param {Array<object>} validRows
 * @param {string} adminId
 * @returns {Promise<{ imported: number, skipped: number, failed: Array<object> }>}
 */
export async function importEnrollmentRecords(validRows, adminId) {
  ensureConfigured();
  let imported = 0;
  let skipped = 0;
  const failed = [];

  for (const row of validRows) {
    if (!row.isValid) {
      skipped += 1;
      continue;
    }

    const { error } = await supabase.from('student_enrollments').insert({
      enrollment_number: row.enrollmentNumber.trim().toUpperCase(),
      batch_id: row.batchId,
      status: 'pending',
      created_by: adminId || null,
    });

    if (error) {
      failed.push({
        enrollmentNumber: row.enrollmentNumber,
        error: error.message || 'Database insert failed',
      });
    } else {
      imported += 1;
    }
  }

  return { imported, skipped, failed };
}

/**
 * Activate or deactivate an unused pre-enrollment record ('pending' <-> 'inactive').
 */
export async function setEnrollmentStatusAdmin(enrollmentId, status) {
  ensureConfigured();
  if (status !== 'pending' && status !== 'inactive') {
    throw new Error('Status must be "pending" or "inactive".');
  }
  const { data, error } = await supabase
    .from('student_enrollments')
    .update({ status })
    .eq('id', enrollmentId)
    .is('linked_profile_id', null)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update pre-enrollment status.');
  }
  return data;
}

/**
 * Remove an unused pre-enrollment record (only when not yet claimed by a student).
 */
export async function deleteEnrollmentAdmin(enrollmentId) {
  ensureConfigured();
  const { error } = await supabase
    .from('student_enrollments')
    .delete()
    .eq('id', enrollmentId)
    .is('linked_profile_id', null);

  if (error) {
    throw new Error(error.message || 'Could not remove unused pre-enrollment record.');
  }
}

/**
 * Assign or reassign a pre-enrollment record (and its linked student_batches row if registered).
 */
export async function assignEnrollmentBatchAdmin({
  enrollmentId,
  linkedProfileId,
  batchId,
  adminId,
}) {
  ensureConfigured();
  const { error } = await supabase
    .from('student_enrollments')
    .update({ batch_id: batchId || null })
    .eq('id', enrollmentId);

  if (error) {
    throw new Error(error.message || 'Could not update enrollment batch.');
  }

  if (linkedProfileId) {
    await assignStudentBatchAdmin({
      studentId: linkedProfileId,
      batchId,
      adminId,
    });
  }
}

/**
 * Assign or reassign a registered student to a batch via student_batches.
 */
export async function assignStudentBatchAdmin({ studentId, batchId, adminId }) {
  ensureConfigured();
  if (!batchId) {
    const { error } = await supabase
      .from('student_batches')
      .delete()
      .eq('student_id', studentId);
    if (error) {
      throw new Error(error.message || 'Could not remove student batch.');
    }
    return;
  }

  const { error } = await supabase
    .from('student_batches')
    .upsert(
      {
        student_id: studentId,
        batch_id: batchId,
        assigned_by: adminId || null,
      },
      { onConflict: 'student_id' },
    );

  if (error) {
    throw new Error(error.message || 'Could not assign student to batch.');
  }

  // Keep linked enrollment record in sync if one exists
  await supabase
    .from('student_enrollments')
    .update({ batch_id: batchId })
    .eq('linked_profile_id', studentId);
}

/**
 * Toggle practical active status or update practical metadata.
 */
export async function updatePracticalAdmin(practicalId, updates) {
  ensureConfigured();
  const { data, error } = await supabase
    .from('practicals')
    .update(updates)
    .eq('id', practicalId)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update practical.');
  }
  return data;
}
