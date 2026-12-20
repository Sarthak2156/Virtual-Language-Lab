import { useCallback, useEffect, useState } from 'react';
import StatusBadge from '../components/common/StatusBadge.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import {
  allocateTeacherToBatchAdmin,
  assignEnrollmentBatchAdmin,
  assignStudentBatchAdmin,
  createBatchWithTeacher,
  deleteEnrollmentAdmin,
  fetchAdminDashboardData,
  importEnrollmentRecords,
  provisionTeacherAccount,
  removeTeacherAllocationAdmin,
  resetStudentPasswordAdmin,
  reviewProfileUpdateRequestAdmin,
  setEnrollmentStatusAdmin,
  updateBatchAdmin,
  updatePracticalAdmin,
  updateUserProfileAdmin,
} from '../services/adminService.js';
import {
  ENROLLMENT_TEMPLATE_EXAMPLE,
  parseEnrollmentText,
} from '../utils/enrollmentParser.js';
import styles from './AdminDashboardView.module.css';

const NAV_ITEMS = [
  { id: 'overview', label: 'Dashboard Overview' },
  { id: 'teachers', label: 'Teacher Management' },
  { id: 'batches', label: 'Batch Management' },
  { id: 'teacher-alloc', label: 'Teacher-Batch Allocation' },
  { id: 'enrollment', label: 'Student Enrollment' },
  { id: 'student-alloc', label: 'Student Allocation' },
  { id: 'students', label: 'Student Management' },
  { id: 'assignments', label: 'Assignment Management' },
  { id: 'submissions', label: 'Submission Monitoring' },
  { id: 'progress', label: 'Academic Progress' },
  { id: 'settings', label: 'Admin Profile / Settings' },
];

export default function AdminDashboardView({ profile, onOpenProfile }) {
  const [activeSection, setActiveSection] = useState('overview');
  const [data, setData] = useState({
    teachers: [],
    students: [],
    admins: [],
    batches: [],
    teacherBatches: [],
    studentBatches: [],
    enrollments: [],
    practicals: [],
    attempts: [],
    resubmissionPermissions: [],
    profileRequests: [],
    passwordResetRequests: [],
    authStatuses: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [banner, setBanner] = useState({ type: '', text: '' });
  const [tempPasswordInfo, setTempPasswordInfo] = useState(null);
  const [reviewNotesById, setReviewNotesById] = useState({});
  const [allocConfirm, setAllocConfirm] = useState(null);
  const [selectedAllocBatchId, setSelectedAllocBatchId] = useState('all');

  // Teacher Management state
  const [teacherSearch, setTeacherSearch] = useState('');
  const [tName, setTName] = useState('');
  const [tEmail, setTEmail] = useState('');
  const [tDesig, setTDesig] = useState('');
  const [tDept, setTDept] = useState('');
  const [tMode, setTMode] = useState('invite');
  const [tPassword, setTPassword] = useState('');
  const [editingTeacher, setEditingTeacher] = useState(null);

  // Batch Management state
  const [bName, setBName] = useState('');
  const [bDept, setBDept] = useState('');
  const [bSem, setBSem] = useState('');
  const [bYear, setBYear] = useState('');
  const [bSubject, setBSubject] = useState('');
  const [bTeacherId, setBTeacherId] = useState('');
  const [editingBatch, setEditingBatch] = useState(null);

  // Teacher-Batch Allocation state
  const [allocTeacherId, setAllocTeacherId] = useState('');
  const [allocBatchId, setAllocBatchId] = useState('');
  const [allocSubject, setAllocSubject] = useState('');

  // Enrollment (CSV & Manual) state
  const [enrollTab, setEnrollTab] = useState('manual'); // 'csv' | 'manual'
  const [rawEnrollText, setRawEnrollText] = useState('');
  const [defaultEnrollBatchId, setDefaultEnrollBatchId] = useState('');
  const [previewData, setPreviewData] = useState(null);
  const [importSummary, setImportSummary] = useState(null);

  // Student Management & Filters
  const [studentSearch, setStudentSearch] = useState('');
  const [filterBatchId, setFilterBatchId] = useState('all');
  const [filterBranch, setFilterBranch] = useState('all');
  const [filterRegStatus, setFilterRegStatus] = useState('all');
  const [filterTeacherId, setFilterTeacherId] = useState('all');

  const loadAll = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetchAdminDashboardData();
      setData(res);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Unable to load Admin data.' });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Derived lookups
  const batchById = new Map(data.batches.map((b) => [b.id, b]));
  const teacherById = new Map(data.teachers.map((t) => [t.id, t]));
  const studentBatchByStudentId = new Map(
    data.studentBatches.map((sb) => [sb.student_id, sb.batch_id]),
  );
  const authStatusByUserId = new Map(
    (data.authStatuses ?? []).map((a) => [a.user_id, a]),
  );
  const enrollmentByRoll = new Map(
    data.enrollments.map((e) => [String(e.enrollment_number ?? '').trim().toUpperCase(), e]),
  );

  function findEnrollmentForStudent(student) {
    const direct = data.enrollments.find((e) => e.linked_profile_id === student.id);
    if (direct) return direct;
    const rollKey = String(student.roll_number ?? '').trim().toUpperCase();
    return rollKey ? enrollmentByRoll.get(rollKey) ?? null : null;
  }

  function getStudentRegistrationInfo(student) {
    const enr = findEnrollmentForStudent(student);
    const authRow = authStatusByUserId.get(student.id);
    const isEmailVerified = authRow ? Boolean(authRow.email_confirmed_at) : true;
    const regStatus = !enr
      ? 'Unapproved Self-Registered'
      : !isEmailVerified
        ? 'Pending Email Verification'
        : 'Registered';
    let accountStatus = 'Active';
    if (student.is_active === false) {
      accountStatus = 'Inactive';
    } else if (student.password_reset_required) {
      accountStatus = 'Password Reset Required';
    } else if (student.must_change_password) {
      accountStatus = 'Password Change Required';
    } else if (student.profile_completed === false) {
      accountStatus = 'Profile Incomplete';
    }
    return {
      enrollment: enr,
      isEmailVerified,
      regStatus,
      accountStatus,
      isActive: student.is_active !== false,
    };
  }

  const teachersForBatch = (batchId) =>
    data.teacherBatches
      .filter((tb) => tb.batch_id === batchId)
      .map((tb) => teacherById.get(tb.teacher_id))
      .filter(Boolean);

  async function handleCreateTeacher(event) {
    event.preventDefault();
    setBanner({ type: '', text: '' });
    try {
      await provisionTeacherAccount({
        fullName: tName,
        email: tEmail,
        designation: tDesig,
        department: tDept,
        isActive: true,
        mode: tMode,
        temporaryPassword: tPassword,
      });
      setTName('');
      setTEmail('');
      setTDesig('');
      setTDept('');
      setTPassword('');
      await loadAll();
      setBanner({
        type: 'success',
        text:
          tMode === 'invite'
            ? 'Teacher invitation sent and teacher profile provisioned.'
            : 'Teacher account provisioned securely.',
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  async function handleSaveTeacherEdit(event) {
    event.preventDefault();
    if (!editingTeacher) return;
    try {
      await updateUserProfileAdmin(editingTeacher.id, {
        full_name: editingTeacher.full_name,
        designation: editingTeacher.designation,
        department: editingTeacher.department,
      });
      setEditingTeacher(null);
      await loadAll();
      setBanner({ type: 'success', text: 'Teacher details updated.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  async function handleCreateBatch(event) {
    event.preventDefault();
    setBanner({ type: '', text: '' });
    try {
      await createBatchWithTeacher({
        name: bName,
        department: bDept,
        semester: bSem,
        academicYear: bYear,
        subjectCode: bSubject,
        teacherId: bTeacherId,
      });
      setBName('');
      setBDept('');
      setBSem('');
      setBYear('');
      setBSubject('');
      setBTeacherId('');
      await loadAll();
      setBanner({ type: 'success', text: 'Batch created and saved to Supabase.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  async function handleSaveBatchEdit(event) {
    event.preventDefault();
    if (!editingBatch) return;
    try {
      await updateBatchAdmin(editingBatch.id, {
        name: editingBatch.name,
        department: editingBatch.department,
        semester: editingBatch.semester,
        academic_year: editingBatch.academic_year,
        subject_code: editingBatch.subject_code,
      });
      setEditingBatch(null);
      await loadAll();
      setBanner({ type: 'success', text: 'Batch details updated.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  async function handleAllocateTeacher(event) {
    event.preventDefault();
    if (!allocTeacherId || !allocBatchId) return;
    setBanner({ type: '', text: '' });
    try {
      await allocateTeacherToBatchAdmin({
        teacherId: allocTeacherId,
        batchId: allocBatchId,
        subjectCode: allocSubject,
      });
      setAllocSubject('');
      await loadAll();
      setBanner({ type: 'success', text: 'Teacher allocated to batch.' });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  function runPreview(textToParse, batchFallbackId = defaultEnrollBatchId) {
    const parsed = parseEnrollmentText(textToParse, {
      existingEnrollments: data.enrollments,
      existingProfiles: [...data.students, ...data.teachers, ...data.admins],
      batches: data.batches,
      defaultBatchId: batchFallbackId,
    });
    setPreviewData(parsed);
    setImportSummary(null);
  }

  function handleCsvUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = String(e.target?.result ?? '');
      setRawEnrollText(content);
      runPreview(content);
    };
    reader.readAsText(file);
  }

  async function handleConfirmImport() {
    if (!previewData) return;
    setBanner({ type: '', text: '' });
    try {
      const res = await importEnrollmentRecords(previewData.rows, profile.id);
      setImportSummary({
        total: previewData.summary.total,
        ...res,
      });
      setPreviewData(null);
      setRawEnrollText('');
      await loadAll();
      setBanner({
        type: 'success',
        text: `Imported ${res.imported} student enrollment record(s).`,
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message });
    }
  }

  // Filter helpers for Student Management & Allocation
  const branches = [...new Set(data.enrollments.map((e) => e.branch).filter(Boolean))];
  const filteredEnrollments = data.enrollments.filter((enr) => {
    const q = studentSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      String(enr.full_name ?? '').toLowerCase().includes(q) ||
      String(enr.enrollment_number ?? '').toLowerCase().includes(q) ||
      String(enr.email ?? '').toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (filterBatchId !== 'all' && (enr.batch_id || 'unassigned') !== filterBatchId) {
      return false;
    }
    if (filterBranch !== 'all' && (enr.branch || '') !== filterBranch) {
      return false;
    }
    if (filterRegStatus !== 'all' && enr.status !== filterRegStatus) {
      return false;
    }
    if (filterTeacherId !== 'all') {
      const assignedTeachers = teachersForBatch(enr.batch_id).map((t) => t.id);
      if (!assignedTeachers.includes(filterTeacherId)) return false;
    }
    return true;
  });

  const filteredTeachers = data.teachers.filter((t) => {
    const q = teacherSearch.trim().toLowerCase();
    return (
      !q ||
      String(t.full_name ?? '').toLowerCase().includes(q) ||
      String(t.email ?? '').toLowerCase().includes(q)
    );
  });

  const submittedAttempts = data.attempts.filter(
    (a) => a.status === 'submitted' || a.status === 'evaluated',
  );
  const evaluatedAttempts = data.attempts.filter((a) => a.status === 'evaluated');

  return (
    <div className={styles.layout}>
      <aside className={styles.sidebar} aria-label="Admin navigation">
        <div className={styles.sidebarHeader}>
          <StatusBadge tone="info">Administrator</StatusBadge>
          <p className={styles.adminName}>{profile?.full_name || profile?.email}</p>
        </div>
        <nav className={styles.navList}>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`${styles.navButton} ${
                activeSection === item.id ? styles.navActive : ''
              }`}
              onClick={() => {
                setActiveSection(item.id);
                setBanner({ type: '', text: '' });
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      <div className={styles.content}>
        {banner.text && (
          <div
            className={
              banner.type === 'error' ? styles.errorBanner : styles.successBanner
            }
            role={banner.type === 'error' ? 'alert' : 'status'}
          >
            {banner.text}
          </div>
        )}

        {isLoading && <p className={styles.loadingText}>Loading institutional records...</p>}

        {/* 1. OVERVIEW */}
        {activeSection === 'overview' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Admin Dashboard Overview</h1>
            <p className={styles.subtitle}>
              Manage teachers, student batches, enrollments, allocations, and
              practical progress across the institute.
            </p>
            <div className={styles.statsGrid}>
              <div className={styles.statTile}>
                <span>Teachers</span>
                <strong>{data.teachers.length}</strong>
              </div>
              <div className={styles.statTile}>
                <span>Batches</span>
                <strong>{data.batches.length}</strong>
              </div>
              <div className={styles.statTile}>
                <span>Pre-Enrolled Records</span>
                <strong>{data.enrollments.length}</strong>
              </div>
              <div className={styles.statTile}>
                <span>Registered Students</span>
                <strong>{data.students.length}</strong>
              </div>
              <div className={styles.statTile}>
                <span>Submissions</span>
                <strong>{submittedAttempts.length}</strong>
              </div>
              <div className={styles.statTile}>
                <span>Evaluated</span>
                <strong>{evaluatedAttempts.length}</strong>
              </div>
            </div>
          </section>
        )}

        {/* 2. TEACHER MANAGEMENT */}
        {activeSection === 'teachers' && (
          <div className={styles.stack}>
            <section className={styles.card}>
              <h1 className={styles.title}>Create Teacher Account</h1>
              <form className={styles.formGrid} onSubmit={handleCreateTeacher}>
                <input
                  type="text"
                  required
                  className={styles.input}
                  placeholder="Teacher Full Name"
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                />
                <input
                  type="email"
                  required
                  className={styles.input}
                  placeholder="Teacher Email"
                  value={tEmail}
                  onChange={(e) => setTEmail(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Designation (optional)"
                  value={tDesig}
                  onChange={(e) => setTDesig(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Department (optional)"
                  value={tDept}
                  onChange={(e) => setTDept(e.target.value)}
                />
                <select
                  aria-label="Provisioning method"
                  className={styles.input}
                  value={tMode}
                  onChange={(e) => setTMode(e.target.value)}
                >
                  <option value="invite">Send Email Invitation (Recommended)</option>
                  <option value="password">Set Initial Password</option>
                </select>
                {tMode === 'password' && (
                  <input
                    type="password"
                    required
                    minLength={8}
                    className={styles.input}
                    placeholder="Initial Password (8+ chars)"
                    value={tPassword}
                    onChange={(e) => setTPassword(e.target.value)}
                  />
                )}
                <button type="submit" className={styles.primaryButton}>
                  Create Teacher Account
                </button>
              </form>
            </section>

            <section className={styles.card}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Registered Teachers</h2>
                <input
                  type="search"
                  className={styles.searchInput}
                  placeholder="Search teachers by name or email..."
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                />
              </div>

              {editingTeacher && (
                <form className={styles.editBox} onSubmit={handleSaveTeacherEdit}>
                  <h3>Edit Teacher: {editingTeacher.email}</h3>
                  <div className={styles.formGrid}>
                    <input
                      type="text"
                      required
                      className={styles.input}
                      value={editingTeacher.full_name}
                      onChange={(e) =>
                        setEditingTeacher({ ...editingTeacher, full_name: e.target.value })
                      }
                    />
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Designation"
                      value={editingTeacher.designation ?? ''}
                      onChange={(e) =>
                        setEditingTeacher({ ...editingTeacher, designation: e.target.value })
                      }
                    />
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Department"
                      value={editingTeacher.department ?? ''}
                      onChange={(e) =>
                        setEditingTeacher({ ...editingTeacher, department: e.target.value })
                      }
                    />
                  </div>
                  <div className={styles.rowActions}>
                    <button type="submit" className={styles.primaryButton}>
                      Save Changes
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setEditingTeacher(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Dept / Designation</th>
                      <th>Allocated Batches</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTeachers.map((teacher) => {
                      const assignedBatches = data.teacherBatches
                        .filter((tb) => tb.teacher_id === teacher.id)
                        .map((tb) => batchById.get(tb.batch_id)?.name)
                        .filter(Boolean);

                      return (
                        <tr key={teacher.id}>
                          <td>{teacher.full_name || '—'}</td>
                          <td>{teacher.email}</td>
                          <td>
                            {teacher.department || '—'}
                            {teacher.designation ? ` · ${teacher.designation}` : ''}
                          </td>
                          <td>
                            {assignedBatches.length > 0
                              ? assignedBatches.join(', ')
                              : 'None'}
                          </td>
                          <td>
                            <StatusBadge
                              tone={teacher.is_active !== false ? 'success' : 'neutral'}
                            >
                              {teacher.is_active !== false ? 'Active' : 'Inactive'}
                            </StatusBadge>
                          </td>
                          <td>
                            <div className={styles.rowActions}>
                              <button
                                type="button"
                                className={styles.smallBtn}
                                onClick={() => setEditingTeacher(teacher)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className={styles.smallBtn}
                                onClick={async () => {
                                  await updateUserProfileAdmin(teacher.id, {
                                    is_active: teacher.is_active === false,
                                  });
                                  await loadAll();
                                }}
                              >
                                {teacher.is_active !== false ? 'Deactivate' : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* 3. BATCH MANAGEMENT */}
        {activeSection === 'batches' && (
          <div className={styles.stack}>
            <section className={styles.card}>
              <h1 className={styles.title}>Create Batch</h1>
              <form className={styles.formGrid} onSubmit={handleCreateBatch}>
                <input
                  type="text"
                  required
                  className={styles.input}
                  placeholder="Batch Name (e.g., CO-A)"
                  value={bName}
                  onChange={(e) => setBName(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Branch / Programme"
                  value={bDept}
                  onChange={(e) => setBDept(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Semester (optional)"
                  value={bSem}
                  onChange={(e) => setBSem(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Academic Year (optional)"
                  value={bYear}
                  onChange={(e) => setBYear(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Subject Code (optional)"
                  value={bSubject}
                  onChange={(e) => setBSubject(e.target.value)}
                />
                <select
                  aria-label="Allocated Teacher"
                  className={styles.input}
                  value={bTeacherId}
                  onChange={(e) => setBTeacherId(e.target.value)}
                >
                  <option value="">Assign Teacher (optional)</option>
                  {data.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name || t.email}
                    </option>
                  ))}
                </select>
                <button type="submit" className={styles.primaryButton}>
                  Create Batch
                </button>
              </form>
            </section>

            <section className={styles.card}>
              <h2 className={styles.sectionTitle}>All Batches</h2>
              {editingBatch && (
                <form className={styles.editBox} onSubmit={handleSaveBatchEdit}>
                  <h3>Edit Batch: {editingBatch.name}</h3>
                  <div className={styles.formGrid}>
                    <input
                      type="text"
                      required
                      className={styles.input}
                      value={editingBatch.name}
                      onChange={(e) =>
                        setEditingBatch({ ...editingBatch, name: e.target.value })
                      }
                    />
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Branch"
                      value={editingBatch.department ?? ''}
                      onChange={(e) =>
                        setEditingBatch({ ...editingBatch, department: e.target.value })
                      }
                    />
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="Semester"
                      value={editingBatch.semester ?? ''}
                      onChange={(e) =>
                        setEditingBatch({ ...editingBatch, semester: e.target.value })
                      }
                    />
                  </div>
                  <div className={styles.rowActions}>
                    <button type="submit" className={styles.primaryButton}>
                      Save Batch
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setEditingBatch(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Batch</th>
                      <th>Branch / Sem</th>
                      <th>Allocated Teacher</th>
                      <th>Students</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.batches.map((batch) => {
                      const assignedTeachers = teachersForBatch(batch.id);
                      const studentCnt = data.studentBatches.filter(
                        (sb) => sb.batch_id === batch.id,
                      ).length;
                      const enrollCnt = data.enrollments.filter(
                        (enr) => enr.batch_id === batch.id,
                      ).length;

                      return (
                        <tr key={batch.id}>
                          <td><strong>{batch.name}</strong></td>
                          <td>
                            {batch.department || '—'} {batch.semester ? `· ${batch.semester}` : ''}
                          </td>
                          <td>
                            {assignedTeachers.length > 0
                              ? assignedTeachers.map((t) => t.full_name || t.email).join(', ')
                              : 'Unassigned'}
                          </td>
                          <td>{Math.max(studentCnt, enrollCnt)}</td>
                          <td>
                            <StatusBadge tone={batch.is_active ? 'success' : 'neutral'}>
                              {batch.is_active ? 'Active' : 'Inactive'}
                            </StatusBadge>
                          </td>
                          <td>
                            <div className={styles.rowActions}>
                              <button
                                type="button"
                                className={styles.smallBtn}
                                onClick={() => setEditingBatch(batch)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className={styles.smallBtn}
                                onClick={async () => {
                                  await updateBatchAdmin(batch.id, {
                                    is_active: !batch.is_active,
                                  });
                                  await loadAll();
                                }}
                              >
                                {batch.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* 4. TEACHER-BATCH ALLOCATION */}
        {activeSection === 'teacher-alloc' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Teacher-Batch Allocation</h1>
            <form className={styles.formGrid} onSubmit={handleAllocateTeacher}>
              <select
                aria-label="Select Teacher"
                required
                className={styles.input}
                value={allocTeacherId}
                onChange={(e) => setAllocTeacherId(e.target.value)}
              >
                <option value="">Select Teacher...</option>
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name || t.email}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select Batch"
                required
                className={styles.input}
                value={allocBatchId}
                onChange={(e) => setAllocBatchId(e.target.value)}
              >
                <option value="">Select Batch...</option>
                {data.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                className={styles.input}
                placeholder="Subject Code (optional)"
                value={allocSubject}
                onChange={(e) => setAllocSubject(e.target.value)}
              />
              <button type="submit" className={styles.primaryButton}>
                Allocate Teacher
              </button>
            </form>

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Teacher</th>
                    <th>Batch</th>
                    <th>Subject</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.teacherBatches.map((tb) => {
                    const t = teacherById.get(tb.teacher_id);
                    const b = batchById.get(tb.batch_id);
                    return (
                      <tr key={tb.id}>
                        <td>{t?.full_name || t?.email || tb.teacher_id}</td>
                        <td>{b?.name || tb.batch_id}</td>
                        <td>{tb.subject_code || 'All'}</td>
                        <td>
                          <button
                            type="button"
                            className={styles.smallBtn}
                            onClick={async () => {
                              await removeTeacherAllocationAdmin(tb.id);
                              await loadAll();
                            }}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 5. STUDENT ENROLLMENT (CSV + MANUAL TEXT ENTRY — MINIMAL ROLL + BATCH) */}
        {activeSection === 'enrollment' && (
          <div className={styles.stack}>
            <section className={styles.card}>
              <h1 className={styles.title}>Student Pre-Enrollment (Enrollment No. &amp; Batch)</h1>
              <p className={styles.subtitle}>
                Pre-enroll students using only their <strong>Enrollment Number</strong> and{' '}
                <strong>Batch</strong>. Students enter their own name, email, branch, semester,
                and password during registration and automatically receive their assigned batch.
              </p>

              <div className={styles.tabBar}>
                <button
                  type="button"
                  className={`${styles.tabButton} ${
                    enrollTab === 'manual' ? styles.tabActive : ''
                  }`}
                  onClick={() => setEnrollTab('manual')}
                >
                  Add Students Manually
                </button>
                <button
                  type="button"
                  className={`${styles.tabButton} ${
                    enrollTab === 'csv' ? styles.tabActive : ''
                  }`}
                  onClick={() => setEnrollTab('csv')}
                >
                  Upload CSV File
                </button>
              </div>

              <div className={styles.formRow}>
                <label htmlFor="default-enroll-batch" className={styles.label}>
                  Selected Active Batch (used when Batch column is blank):
                </label>
                <select
                  id="default-enroll-batch"
                  className={styles.input}
                  value={defaultEnrollBatchId}
                  onChange={(e) => setDefaultEnrollBatchId(e.target.value)}
                >
                  <option value="">Select active batch...</option>
                  {data.batches
                    .filter((b) => b.is_active !== false)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              </div>

              {enrollTab === 'csv' ? (
                <div className={styles.uploadBox}>
                  <label htmlFor="csv-upload" className={styles.label}>
                    Select Student Enrollment CSV (<code>enrollment_number,batch_id</code> or batch name)
                  </label>
                  <input
                    id="csv-upload"
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvUpload}
                  />
                </div>
              ) : (
                <div className={styles.stack}>
                  <div className={styles.templateBox}>
                    <strong>Example Format (Comma, Tab-Separated, or Enrollment No. only with dropdown):</strong>
                    <pre className={styles.pre}>{ENROLLMENT_TEMPLATE_EXAMPLE}</pre>
                    <button
                      type="button"
                      className={styles.smallBtn}
                      onClick={() => setRawEnrollText(ENROLLMENT_TEMPLATE_EXAMPLE)}
                    >
                      Load Example
                    </button>
                  </div>
                  <label htmlFor="manual-enroll-text" className={styles.label}>
                    Paste Enrollment Records (one per line)
                  </label>
                  <textarea
                    id="manual-enroll-text"
                    rows={6}
                    className={styles.textarea}
                    value={rawEnrollText}
                    onChange={(e) => setRawEnrollText(e.target.value)}
                    placeholder="246099,CO-A"
                  />
                  <div>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={() => runPreview(rawEnrollText)}
                    >
                      Validate &amp; Preview Records
                    </button>
                  </div>
                </div>
              )}
            </section>

            {previewData && (
              <section className={styles.card}>
                <h2 className={styles.sectionTitle}>
                  Import Preview — Total: {previewData.summary.total} · Valid:{' '}
                  {previewData.summary.valid} · Invalid: {previewData.summary.invalid} ·
                  Duplicates: {previewData.summary.duplicates}
                </h2>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Enrollment No.</th>
                        <th>Batch</th>
                        <th>Validation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewData.rows.map((r) => (
                        <tr
                          key={`${r.rowNumber}-${r.enrollmentNumber}`}
                          className={r.isValid ? '' : styles.invalidRow}
                        >
                          <td>{r.rowNumber}</td>
                          <td>{r.enrollmentNumber || '—'}</td>
                          <td>{r.batchName}</td>
                          <td>
                            {r.isValid ? (
                              <StatusBadge tone="success">Valid</StatusBadge>
                            ) : (
                              <span className={styles.errorText}>
                                {r.errors.join('; ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className={styles.rowActions}>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={previewData.summary.valid === 0}
                    onClick={handleConfirmImport}
                  >
                    Import {previewData.summary.valid} Valid Record(s)
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={() => setPreviewData(null)}
                  >
                    Edit Input
                  </button>
                </div>
              </section>
            )}

            {importSummary && (
              <section className={styles.card}>
                <h2 className={styles.sectionTitle}>Import Summary</h2>
                <p>
                  Total Processed: <strong>{importSummary.total}</strong> · Imported:{' '}
                  <strong>{importSummary.imported}</strong> · Rejected / Invalid:{' '}
                  <strong>{importSummary.skipped}</strong> · DB Errors:{' '}
                  <strong>{importSummary.failed.length}</strong>
                </p>
                {importSummary.failed.length > 0 && (
                  <ul className={styles.errorText}>
                    {importSummary.failed.map((item) => (
                      <li key={item.enrollmentNumber}>
                        {item.enrollmentNumber}: {item.error}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}

        {/* 6. STUDENT ALLOCATION (Batch Membership Management Only) */}
        {activeSection === 'student-alloc' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Student Batch Allocation</h1>
            <p className={styles.subtitle}>
              Assign eligible pre-enrolled students to a batch, transfer students between
              batches, or remove an allocation. Each student belongs to at most one batch.
            </p>

            <div className={styles.filterGrid}>
              <select
                aria-label="Select Batch to View"
                className={styles.input}
                value={selectedAllocBatchId}
                onChange={(e) => setSelectedAllocBatchId(e.target.value)}
              >
                <option value="all">All Batches</option>
                <option value="unassigned">Unallocated / Eligible Only</option>
                {data.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.is_active !== false ? 'Active' : 'Inactive'})
                  </option>
                ))}
              </select>
              <input
                type="search"
                className={styles.input}
                placeholder="Search by enrollment number or name..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
            </div>

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Enrollment No.</th>
                    <th>Student</th>
                    <th>Allocation Status</th>
                    <th>Assigned Batch</th>
                    <th>Allocated Teacher</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.enrollments
                    .filter((enr) => {
                      const q = studentSearch.trim().toLowerCase();
                      const linked = enr.linked_profile_id
                        ? data.students.find((s) => s.id === enr.linked_profile_id)
                        : null;
                      const effectiveBatchId =
                        (linked && studentBatchByStudentId.get(linked.id)) ||
                        enr.batch_id ||
                        '';
                      const matchesSearch =
                        !q ||
                        String(enr.enrollment_number ?? '').toLowerCase().includes(q) ||
                        String(enr.full_name ?? linked?.full_name ?? '')
                          .toLowerCase()
                          .includes(q);
                      if (!matchesSearch) return false;
                      if (selectedAllocBatchId === 'unassigned') return !effectiveBatchId;
                      if (selectedAllocBatchId !== 'all') {
                        return effectiveBatchId === selectedAllocBatchId;
                      }
                      return true;
                    })
                    .map((enr) => {
                      const linked = enr.linked_profile_id
                        ? data.students.find((s) => s.id === enr.linked_profile_id)
                        : null;
                      const effectiveBatchId =
                        (linked && studentBatchByStudentId.get(linked.id)) ||
                        enr.batch_id ||
                        '';
                      const assignedTeachers = teachersForBatch(effectiveBatchId);
                      return (
                        <tr key={enr.id}>
                          <td><strong>{enr.enrollment_number}</strong></td>
                          <td>
                            {linked?.full_name || enr.full_name || 'Pre-Enrolled (Awaiting Signup)'}
                            <div className={styles.subText}>
                              {linked?.email || enr.email || '—'}
                            </div>
                          </td>
                          <td>
                            <StatusBadge tone={effectiveBatchId ? 'success' : 'warning'}>
                              {effectiveBatchId ? 'Allocated' : 'Unallocated'}
                            </StatusBadge>
                          </td>
                          <td>
                            <select
                              aria-label={`Batch for ${enr.enrollment_number}`}
                              className={styles.input}
                              value={effectiveBatchId}
                              onChange={(e) => {
                                const nextBatchId = e.target.value;
                                const nextBatchName =
                                  batchById.get(nextBatchId)?.name || 'Unassigned';
                                setAllocConfirm({
                                  title: nextBatchId
                                    ? 'Confirm Batch Allocation'
                                    : 'Remove Batch Allocation',
                                  message: nextBatchId
                                    ? `Assign ${enr.enrollment_number} to batch ${nextBatchName}?`
                                    : `Remove batch allocation for ${enr.enrollment_number}?`,
                                  onConfirm: async () => {
                                    await assignEnrollmentBatchAdmin({
                                      enrollmentId: enr.id,
                                      linkedProfileId: enr.linked_profile_id,
                                      batchId: nextBatchId,
                                      adminId: profile.id,
                                    });
                                    setAllocConfirm(null);
                                    await loadAll();
                                  },
                                });
                              }}
                            >
                              <option value="">Unassigned</option>
                              {data.batches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            {assignedTeachers.length > 0
                              ? assignedTeachers.map((t) => t.full_name || t.email).join(', ')
                              : '—'}
                          </td>
                          <td>
                            {effectiveBatchId ? (
                              <button
                                type="button"
                                className={styles.smallBtn}
                                onClick={() =>
                                  setAllocConfirm({
                                    title: 'Remove Batch Allocation',
                                    message: `Remove batch allocation for ${enr.enrollment_number}?`,
                                    onConfirm: async () => {
                                      await assignEnrollmentBatchAdmin({
                                        enrollmentId: enr.id,
                                        linkedProfileId: enr.linked_profile_id,
                                        batchId: '',
                                        adminId: profile.id,
                                      });
                                      setAllocConfirm(null);
                                      await loadAll();
                                    },
                                  })
                                }
                              >
                                Remove Allocation
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {allocConfirm && (
              <ConfirmDialog
                isOpen
                title={allocConfirm.title}
                message={allocConfirm.message}
                confirmLabel="Confirm"
                onCancel={() => setAllocConfirm(null)}
                onConfirm={allocConfirm.onConfirm}
              />
            )}
          </section>
        )}

        {/* 7. STUDENT MANAGEMENT (Accounts, Statuses & Profile Update Requests) */}
        {activeSection === 'students' && (
          <div className={styles.stack}>
            <section className={styles.card}>
              <h1 className={styles.title}>Student Management</h1>
              <p className={styles.subtitle}>
                Manage registered student accounts, verification and activation statuses,
                pre-enrollment eligibility, and student profile update requests.
              </p>

              <div className={styles.filterGrid}>
                <input
                  type="search"
                  className={styles.input}
                  placeholder="Search by name, enrollment number, or email..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                />
                <select
                  aria-label="Filter by Registration Status"
                  className={styles.input}
                  value={filterRegStatus}
                  onChange={(e) => setFilterRegStatus(e.target.value)}
                >
                  <option value="all">All Statuses</option>
                  <option value="registered">Registered</option>
                  <option value="pending">Pre-Enrolled</option>
                  <option value="inactive">Inactive Enrollment</option>
                </select>
              </div>

              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Enrollment No.</th>
                      <th>Student Profile</th>
                      <th>Registration Status</th>
                      <th>Email Verification</th>
                      <th>Account Activity</th>
                      <th>Assigned Batch</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.students
                      .filter((st) => {
                        const q = studentSearch.trim().toLowerCase();
                        return (
                          !q ||
                          String(st.full_name ?? '').toLowerCase().includes(q) ||
                          String(st.roll_number ?? '').toLowerCase().includes(q) ||
                          String(st.email ?? '').toLowerCase().includes(q)
                        );
                      })
                      .map((st) => {
                        const info = getStudentRegistrationInfo(st);
                        const batchId =
                          studentBatchByStudentId.get(st.id) || info.enrollment?.batch_id || '';
                        const batchName = batchById.get(batchId)?.name || 'Unassigned';
                        return (
                          <tr key={st.id}>
                            <td><strong>{st.roll_number || '—'}</strong></td>
                            <td>
                              {st.full_name || '—'}
                              <div className={styles.subText}>{st.email}</div>
                              <div className={styles.subText}>
                                {st.department || '—'} {st.semester ? `· ${st.semester}` : ''}
                              </div>
                            </td>
                            <td>
                              <StatusBadge
                                tone={
                                  info.regStatus === 'Registered'
                                    ? 'success'
                                    : info.regStatus === 'Pending Email Verification'
                                      ? 'info'
                                      : 'warning'
                                }
                              >
                                {info.regStatus}
                              </StatusBadge>
                            </td>
                            <td>
                              <StatusBadge tone={info.isEmailVerified ? 'success' : 'warning'}>
                                {info.isEmailVerified ? 'Verified' : 'Pending Verification'}
                              </StatusBadge>
                            </td>
                            <td>
                              <StatusBadge tone={info.isActive ? 'success' : 'danger'}>
                                {info.accountStatus}
                              </StatusBadge>
                            </td>
                            <td>{batchName}</td>
                            <td>
                              <div className={styles.rowActions}>
                                <button
                                  type="button"
                                  className={styles.smallBtn}
                                  onClick={async () => {
                                    await updateUserProfileAdmin(st.id, {
                                      is_active: !info.isActive,
                                    });
                                    await loadAll();
                                  }}
                                >
                                  {info.isActive ? 'Deactivate' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  className={styles.smallBtn}
                                  onClick={async () => {
                                    try {
                                      const res = await resetStudentPasswordAdmin({
                                        studentId: st.id,
                                      });
                                      setTempPasswordInfo(res);
                                      await loadAll();
                                    } catch (err) {
                                      setBanner({ type: 'error', text: err.message });
                                    }
                                  }}
                                >
                                  Reset Password
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              {/* Pre-Enrolled Records (Not Yet Signed Up) */}
              {data.enrollments.some((e) => !e.linked_profile_id) && (
                <div className={styles.subSection}>
                  <h2 className={styles.sectionTitle}>
                    Pre-Enrolled Records (Awaiting Student Signup)
                  </h2>
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>Enrollment No.</th>
                          <th>Status</th>
                          <th>Assigned Batch</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.enrollments
                          .filter((e) => !e.linked_profile_id)
                          .map((enr) => (
                            <tr key={enr.id}>
                              <td><strong>{enr.enrollment_number}</strong></td>
                              <td>
                                <StatusBadge
                                  tone={enr.status === 'inactive' ? 'warning' : 'neutral'}
                                >
                                  {enr.status === 'inactive' ? 'Inactive' : 'Pre-Enrolled'}
                                </StatusBadge>
                              </td>
                              <td>{batchById.get(enr.batch_id)?.name || 'Unassigned'}</td>
                              <td>
                                <div className={styles.rowActions}>
                                  <button
                                    type="button"
                                    className={styles.smallBtn}
                                    onClick={async () => {
                                      await setEnrollmentStatusAdmin(
                                        enr.id,
                                        enr.status === 'inactive' ? 'pending' : 'inactive',
                                      );
                                      await loadAll();
                                    }}
                                  >
                                    {enr.status === 'inactive' ? 'Activate' : 'Deactivate'}
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.smallBtn}
                                    onClick={async () => {
                                      await deleteEnrollmentAdmin(enr.id);
                                      await loadAll();
                                    }}
                                  >
                                    Remove
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* Password Reset Requests Review Queue */}
            <section className={styles.card}>
              <h2 className={styles.sectionTitle}>
                Password Reset Requests ({data.passwordResetRequests?.length ?? 0})
              </h2>
              {tempPasswordInfo && (
                <div className={styles.successBanner} role="status">
                  <strong>Temporary Password Generated</strong> for{' '}
                  <strong>{tempPasswordInfo.enrollmentNumber}</strong>:{' '}
                  <code>{tempPasswordInfo.temporaryPassword}</code> — share this once with
                  the verified student. They will be forced to change it on next login.
                </div>
              )}
              {(data.passwordResetRequests ?? []).length === 0 ? (
                <p className={styles.emptyText}>No password reset requests submitted yet.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Enrollment / Identifier</th>
                        <th>Submitted</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.passwordResetRequests.map((req) => (
                        <tr key={req.id}>
                          <td>
                            <strong>{req.enrollment_number || req.identifier_submitted}</strong>
                          </td>
                          <td>{new Date(req.created_at).toLocaleString()}</td>
                          <td>
                            <StatusBadge
                              tone={req.status === 'completed' ? 'success' : 'info'}
                            >
                              {req.status}
                            </StatusBadge>
                          </td>
                          <td>
                            {req.status === 'pending' && req.student_id ? (
                              <button
                                type="button"
                                className={styles.primaryButton}
                                onClick={async () => {
                                  try {
                                    const res = await resetStudentPasswordAdmin({
                                      studentId: req.student_id,
                                      requestId: req.id,
                                    });
                                    setTempPasswordInfo(res);
                                    await loadAll();
                                  } catch (err) {
                                    setBanner({ type: 'error', text: err.message });
                                  }
                                }}
                              >
                                Generate Temp Password
                              </button>
                            ) : (
                              <span className={styles.subText}>
                                {req.completed_at
                                  ? `Reset ${new Date(req.completed_at).toLocaleDateString()}`
                                  : 'Processed'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Profile Update Requests Review Queue */}
            <section className={styles.card}>
              <h2 className={styles.sectionTitle}>
                Student Profile Update Requests ({data.profileRequests?.length ?? 0})
              </h2>
              {(data.profileRequests ?? []).length === 0 ? (
                <p className={styles.emptyText}>No profile update requests submitted yet.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Current vs Proposed</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th>Admin Decision</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.profileRequests.map((req) => {
                        const student = data.students.find((s) => s.id === req.student_id);
                        return (
                          <tr key={req.id}>
                            <td>
                              <strong>{student?.full_name || student?.email || req.student_id}</strong>
                              <div className={styles.subText}>
                                {student?.roll_number || '—'} ·{' '}
                                {new Date(req.created_at).toLocaleDateString()}
                              </div>
                            </td>
                            <td>
                              <div>
                                Current: <strong>{req.current_values?.full_name || '—'}</strong>
                              </div>
                              <div>
                                Proposed: <strong>{req.proposed_values?.full_name || '—'}</strong>
                              </div>
                            </td>
                            <td>{req.reason}</td>
                            <td>
                              <StatusBadge
                                tone={
                                  req.status === 'approved' || req.status === 'completed'
                                    ? 'success'
                                    : req.status === 'rejected'
                                      ? 'danger'
                                      : 'info'
                                }
                              >
                                {req.status}
                              </StatusBadge>
                              {req.review_note && (
                                <div className={styles.subText}>Note: {req.review_note}</div>
                              )}
                            </td>
                            <td>
                              {req.status === 'pending' ? (
                                <div className={styles.stack}>
                                  <input
                                    type="text"
                                    className={styles.input}
                                    placeholder="Review note (optional)"
                                    value={reviewNotesById[req.id] ?? ''}
                                    onChange={(e) =>
                                      setReviewNotesById((prev) => ({
                                        ...prev,
                                        [req.id]: e.target.value,
                                      }))
                                    }
                                  />
                                  <div className={styles.rowActions}>
                                    <button
                                      type="button"
                                      className={styles.primaryButton}
                                      onClick={async () => {
                                        await reviewProfileUpdateRequestAdmin({
                                          requestId: req.id,
                                          adminId: profile.id,
                                          decision: 'approved',
                                          approvedFields: ['full_name'],
                                          reviewNote: reviewNotesById[req.id] ?? '',
                                        });
                                        await loadAll();
                                      }}
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      className={styles.smallBtn}
                                      onClick={async () => {
                                        await reviewProfileUpdateRequestAdmin({
                                          requestId: req.id,
                                          adminId: profile.id,
                                          decision: 'rejected',
                                          approvedFields: [],
                                          reviewNote: reviewNotesById[req.id] ?? '',
                                        });
                                        await loadAll();
                                      }}
                                    >
                                      Reject
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <span className={styles.subText}>
                                  Reviewed{' '}
                                  {req.reviewed_at
                                    ? new Date(req.reviewed_at).toLocaleDateString()
                                    : ''}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* 8. ASSIGNMENT MANAGEMENT */}
        {activeSection === 'assignments' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Assignment Management</h1>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Practical</th>
                    <th>Subject</th>
                    <th>Evaluation</th>
                    <th>Max Marks</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.practicals.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>Practical {p.practical_number}:</strong> {p.title}
                      </td>
                      <td>{p.subject_name}</td>
                      <td>{p.evaluation_type}</td>
                      <td>{Number(p.max_marks)}</td>
                      <td>
                        <StatusBadge tone={p.is_active ? 'success' : 'neutral'}>
                          {p.is_active ? 'Active' : 'Hidden'}
                        </StatusBadge>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={styles.smallBtn}
                          onClick={async () => {
                            await updatePracticalAdmin(p.id, { is_active: !p.is_active });
                            await loadAll();
                          }}
                        >
                          {p.is_active ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 9. SUBMISSION MONITORING */}
        {activeSection === 'submissions' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Submission Monitoring</h1>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Practical</th>
                    <th>Attempt</th>
                    <th>Status</th>
                    <th>Score / Marks</th>
                  </tr>
                </thead>
                <tbody>
                  {data.attempts.map((att) => {
                    const st = data.students.find((s) => s.id === att.student_id);
                    const pr = data.practicals.find((p) => p.id === att.practical_id);
                    return (
                      <tr key={att.id}>
                        <td>{st?.full_name || st?.email || att.student_id}</td>
                        <td>{pr ? `Practical ${pr.practical_number}` : att.practical_id}</td>
                        <td>#{att.attempt_number}</td>
                        <td>
                          <StatusBadge
                            tone={att.status === 'evaluated' ? 'success' : 'info'}
                          >
                            {att.status}
                          </StatusBadge>
                        </td>
                        <td>
                          {att.teacher_marks != null
                            ? `${Number(att.teacher_marks)} / ${Number(att.max_marks)}`
                            : `${Number(att.auto_score)} / ${Number(att.auto_max_score)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 10. ACADEMIC PROGRESS */}
        {activeSection === 'progress' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Batch-Wise Academic Progress</h1>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th>Allocated Teachers</th>
                    <th>Students</th>
                    <th>Submitted Attempts</th>
                    <th>Evaluated</th>
                  </tr>
                </thead>
                <tbody>
                  {data.batches.map((b) => {
                    const stIds = new Set(
                      data.studentBatches
                        .filter((sb) => sb.batch_id === b.id)
                        .map((sb) => sb.student_id),
                    );
                    const bAttempts = data.attempts.filter((a) => stIds.has(a.student_id));
                    const bSubmitted = bAttempts.filter(
                      (a) => a.status === 'submitted' || a.status === 'evaluated',
                    ).length;
                    const bEvaluated = bAttempts.filter(
                      (a) => a.status === 'evaluated',
                    ).length;
                    const bTeachers = teachersForBatch(b.id)
                      .map((t) => t.full_name || t.email)
                      .join(', ');

                    return (
                      <tr key={b.id}>
                        <td><strong>{b.name}</strong></td>
                        <td>{bTeachers || 'Unassigned'}</td>
                        <td>{stIds.size}</td>
                        <td>{bSubmitted}</td>
                        <td>{bEvaluated}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 11. ADMIN PROFILE / SETTINGS */}
        {activeSection === 'settings' && (
          <section className={styles.card}>
            <h1 className={styles.title}>Admin Profile &amp; Security Settings</h1>
            <p className={styles.subtitle}>
              Signed in as <strong>{profile?.email}</strong>. Role and administrative
              permissions are protected by Supabase Row Level Security.
            </p>
            <div className={styles.noticeBox}>
              <strong>Security Recommendation:</strong> If you signed in with an initial
              provisioned password, change it via Supabase Auth password recovery or
              dashboard settings after first login.
            </div>
            {onOpenProfile && (
              <button
                type="button"
                className={styles.primaryButton}
                onClick={onOpenProfile}
              >
                Open Admin Profile
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
