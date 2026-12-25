import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AdminAuditPage from '../../src/features/admin/AdminAuditPage.jsx';

const { mockFrom, mockClient } = vi.hoisted(() => {
  const mockFrom = vi.fn();
  return {
    mockFrom,
    mockClient: { from: mockFrom },
  };
});

vi.mock('../../src/lib/supabaseClient.js', () => ({
  supabase: mockClient,
  isSupabaseConfigured: true,
}));

import { adminFetchAuditLogs } from '../../src/lib/api.js';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setupAuditMock({ auditResult, profilesResult }) {
  const auditSelectSpy = vi.fn();
  const profileSelectSpy = vi.fn();
  const profileInSpy = vi.fn();

  mockFrom.mockImplementation((table) => {
    if (table === 'audit_logs') {
      return {
        select: (cols) => {
          auditSelectSpy(cols);
          return {
            order: () => ({
              limit: async () => auditResult,
            }),
          };
        },
      };
    }
    if (table === 'profiles') {
      return {
        select: (cols) => {
          profileSelectSpy(cols);
          return {
            in: async (col, ids) => {
              profileInSpy(col, ids);
              return profilesResult;
            },
          };
        },
      };
    }
    throw new Error(`Unexpected table: ${table}`);
  });

  return { auditSelectSpy, profileSelectSpy, profileInSpy };
}

describe('Admin Audit Logs API & Page', () => {
  it('fetches audit_logs without embedding profiles and hydrates multiple rows for the same actor', async () => {
    const { auditSelectSpy, profileSelectSpy, profileInSpy } = setupAuditMock({
      auditResult: {
        data: [
          { id: 'log-1', actor_id: 'u-1', action: 'user.created', target_type: 'profile', target_id: 't-1', metadata_json: {}, created_at: '2026-12-25T10:00:00Z' },
          { id: 'log-2', actor_id: 'u-1', action: 'batch.created', target_type: 'batch', target_id: 'b-1', metadata_json: {}, created_at: '2026-12-25T09:00:00Z' },
          { id: 'log-3', actor_id: null, action: 'system.init', target_type: 'system', target_id: null, metadata_json: {}, created_at: '2026-12-25T08:00:00Z' },
          { id: 'log-4', actor_id: 'u-deleted', action: 'practical.archived', target_type: 'practical', target_id: 'p-1', metadata_json: {}, created_at: '2026-12-25T07:00:00Z' },
        ],
        error: null,
      },
      profilesResult: {
        data: [{ id: 'u-1', full_name: 'Admin One', role: 'admin' }],
        error: null,
      },
    });

    const rows = await adminFetchAuditLogs();

    expect(auditSelectSpy).toHaveBeenCalledTimes(1);
    const selectedCols = auditSelectSpy.mock.calls[0][0];
    expect(selectedCols).toContain('actor_id');
    expect(selectedCols).not.toMatch(/profiles\s*\(/i);

    expect(profileSelectSpy).toHaveBeenCalledWith('id, full_name, role');
    expect(profileInSpy).toHaveBeenCalledWith('id', ['u-1', 'u-deleted']);

    expect(rows[0].profiles).toEqual({ full_name: 'Admin One', role: 'admin' });
    expect(rows[1].profiles).toEqual({ full_name: 'Admin One', role: 'admin' });
    expect(rows[2].profiles).toBeNull();
    expect(rows[3].profiles).toBeNull();
  });

  it('skips the profiles query when there are no non-null actor IDs', async () => {
    const { profileSelectSpy } = setupAuditMock({
      auditResult: {
        data: [
          { id: 'log-1', actor_id: null, action: 'system.cron', target_type: 'system', target_id: null, metadata_json: {}, created_at: '2026-12-25T10:00:00Z' },
        ],
        error: null,
      },
      profilesResult: { data: [], error: null },
    });

    const rows = await adminFetchAuditLogs();
    expect(profileSelectSpy).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(rows[0].profiles).toBeNull();
  });

  it('preserves audit rows safely when the profile lookup fails', async () => {
    setupAuditMock({
      auditResult: {
        data: [
          { id: 'log-1', actor_id: 'u-1', action: 'user.created', target_type: 'profile', target_id: 't-1', metadata_json: {}, created_at: '2026-12-25T10:00:00Z' },
        ],
        error: null,
      },
      profilesResult: {
        data: null,
        error: { message: 'Temporary profile query error' },
      },
    });

    const rows = await adminFetchAuditLogs();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('log-1');
    expect(rows[0].profiles).toBeNull();
  });

  it('displays live actor name/role, System for null actor_id, and Deleted User for missing profiles in AdminAuditPage', async () => {
    setupAuditMock({
      auditResult: {
        data: [
          { id: 'log-1', actor_id: 'u-1', action: 'user.created', target_type: 'profile', target_id: 't-1', metadata_json: {}, created_at: '2026-12-25T10:00:00Z' },
          { id: 'log-2', actor_id: null, action: 'system.init', target_type: 'system', target_id: null, metadata_json: {}, created_at: '2026-12-25T09:00:00Z' },
          { id: 'log-3', actor_id: 'u-deleted', action: 'batch.archived', target_type: 'batch', target_id: 'b-1', metadata_json: {}, created_at: '2026-12-25T08:00:00Z' },
        ],
        error: null,
      },
      profilesResult: {
        data: [{ id: 'u-1', full_name: 'Admin One', role: 'admin' }],
        error: null,
      },
    });

    render(<AdminAuditPage />);

    expect((await screen.findAllByText('Admin One (admin)')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('System').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Deleted User').length).toBeGreaterThan(0);
  });
});
