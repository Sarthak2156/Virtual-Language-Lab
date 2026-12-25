-- V2: Fix audit/profile FK conflict during user deletion.
-- Preserve immutable audit logs and their historical actor UUIDs.

BEGIN;

-- 1. Remove audit_logs dependency on a live profile.
ALTER TABLE public.audit_logs
    DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey;

-- 2. Make audit actor UUID a historical reference only.
-- Do not modify or delete existing audit rows.

-- 3. Allow profiles to cascade when their Auth user is deleted.
ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_id_fkey;

ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_id_fkey
    FOREIGN KEY (id)
    REFERENCES auth.users(id)
    ON DELETE CASCADE;

COMMIT;
CREATE OR REPLACE FUNCTION public.delete_test_user_profile(
    p_actor_id uuid,
    p_target_user_id uuid,
    p_confirm_academic_cleanup boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_target public.profiles%rowtype;
    v_active_admins integer;
    v_attempt_count integer;
    v_eval_count integer;
    v_alloc_count integer;
    v_membership_count integer;
    v_audit_count integer;
BEGIN
    IF p_actor_id IS NULL OR p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Actor and target user IDs are required.';
    END IF;

    IF p_actor_id = p_target_user_id THEN
        RAISE EXCEPTION 'You cannot delete your own currently logged-in Admin account.';
    END IF;

    SELECT *
    INTO v_target
    FROM public.profiles
    WHERE id = p_target_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user profile not found.';
    END IF;

    IF v_target.role = 'admin' AND v_target.is_active THEN
        SELECT count(*)
        INTO v_active_admins
        FROM public.profiles
        WHERE role = 'admin'
          AND is_active = true
          AND id <> p_target_user_id;

        IF v_active_admins = 0 THEN
            RAISE EXCEPTION 'Cannot delete the last active Admin account.';
        END IF;
    END IF;

    SELECT count(*) INTO v_attempt_count
    FROM public.student_attempts
    WHERE student_id = p_target_user_id;

    SELECT count(*) INTO v_eval_count
    FROM public.evaluations
    WHERE evaluated_by = p_target_user_id;

    SELECT count(*) INTO v_alloc_count
    FROM public.teacher_subject_assignments
    WHERE teacher_id = p_target_user_id;

    SELECT count(*) INTO v_membership_count
    FROM public.student_batch_memberships
    WHERE student_id = p_target_user_id;

    SELECT count(*) INTO v_audit_count
    FROM public.audit_logs
    WHERE actor_id = p_target_user_id;

    IF (
        v_attempt_count > 0
        OR v_eval_count > 0
        OR v_alloc_count > 0
    )
    AND NOT coalesce(p_confirm_academic_cleanup, false) THEN
        RAISE EXCEPTION
          'User has academic history (% attempt(s), % evaluation(s), % allocation(s)). Confirm permanent test cleanup explicitly.',
          v_attempt_count, v_eval_count, v_alloc_count;
    END IF;

    -- Clear references before deleting academic records.
    UPDATE public.resubmission_permissions
    SET consumed_by_attempt_id = NULL
    WHERE student_id = p_target_user_id
       OR granted_by = p_target_user_id;

    DELETE FROM public.activity_rubric_scores
    WHERE evaluation_id IN (
        SELECT e.id
        FROM public.evaluations e
        LEFT JOIN public.student_attempts sa
          ON sa.id = e.attempt_id
        WHERE e.evaluated_by = p_target_user_id
           OR sa.student_id = p_target_user_id
    );

    DELETE FROM public.evaluations
    WHERE evaluated_by = p_target_user_id
       OR attempt_id IN (
           SELECT id
           FROM public.student_attempts
           WHERE student_id = p_target_user_id
       );

    DELETE FROM public.attempt_responses
    WHERE attempt_id IN (
        SELECT id
        FROM public.student_attempts
        WHERE student_id = p_target_user_id
    );

    DELETE FROM public.student_attempts
    WHERE student_id = p_target_user_id;

    DELETE FROM public.resubmission_permissions
    WHERE student_id = p_target_user_id
       OR granted_by = p_target_user_id;

    DELETE FROM public.student_batch_memberships
    WHERE student_id = p_target_user_id;

    DELETE FROM public.teacher_subject_assignments
    WHERE teacher_id = p_target_user_id;

    DELETE FROM public.notifications
    WHERE recipient_id = p_target_user_id;

    DELETE FROM public.password_reset_requests
    WHERE user_id = p_target_user_id;

    -- Audit rows remain untouched. Their actor UUID is now historical,
    -- not an FK to a live profile.
    -- Remove the profile so Auth can delete its corresponding user.
    DELETE FROM public.profiles
    WHERE id = p_target_user_id;

    -- Record the deletion under the still-existing Admin actor.
    PERFORM private.write_audit_log(
        p_actor_id,
        'user.deleted_test_account',
        'profile',
        p_target_user_id,
        jsonb_build_object(
            'role', v_target.role,
            'enrollment_number', v_target.enrollment_number,
            'deleted_attempts', v_attempt_count,
            'deleted_evaluations', v_eval_count,
            'deleted_allocations', v_alloc_count,
            'deleted_memberships', v_membership_count,
            'preserved_audit_history', v_audit_count,
            'profile_deleted', true
        )
    );

    RETURN jsonb_build_object(
        'deleted', true,
        'profileAnonymized', false,
        'profileDeleted', true,
        'preservedAuditHistory', v_audit_count,
        'role', v_target.role,
        'deletedAttempts', v_attempt_count,
        'deletedEvaluations', v_eval_count,
        'deletedAllocations', v_alloc_count,
        'deletedMemberships', v_membership_count
    );
END;
$function$;