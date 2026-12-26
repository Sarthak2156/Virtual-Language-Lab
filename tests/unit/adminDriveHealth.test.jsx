import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { mockInvoke, mockGetSession, mockFrom } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockGetSession: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('../../src/lib/supabaseClient.js', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: mockGetSession,
      refreshSession: vi.fn(),
    },
    functions: {
      invoke: mockInvoke,
    },
    from: mockFrom,
  },
}));

import { adminCheckDriveHealth } from '../../src/lib/api.js';
import AdminDashboardPage from '../../src/features/admin/AdminDashboardPage.jsx';
import AdminPracticalManagementPage from '../../src/features/admin/AdminPracticalManagementPage.jsx';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Admin Google Drive Health Check UI & API', () => {
  it('calls drive-health-check with active session and returns only safe status fields', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'secret-jwt-token', expires_at: 9999999999 } },
      error: null,
    });
    mockInvoke.mockResolvedValue({
      data: {
        connected: true,
        folderAccessible: true,
        folderName: 'VLL-V2-Media-Backup',
        checkedAt: '2026-12-25T17:00:00Z',
      },
      error: null,
    });

    const res = await adminCheckDriveHealth();
    expect(mockInvoke).toHaveBeenCalledWith('drive-health-check', {
      body: {},
      headers: { Authorization: 'Bearer secret-jwt-token' },
    });
    expect(res).toEqual({
      httpStatus: 200,
      connected: true,
      folderAccessible: true,
      errorCategory: null,
    });
    expect(JSON.stringify(res)).not.toContain('secret-jwt-token');
  });

  it('extracts safe 503 status and errorCategory without leaking raw errors', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'secret-jwt-token', expires_at: 9999999999 } },
      error: null,
    });
    mockInvoke.mockResolvedValue({
      data: null,
      error: {
        context: new Response(
          JSON.stringify({
            connected: false,
            folderAccessible: false,
            errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      },
    });

    const res = await adminCheckDriveHealth();
    expect(res).toEqual({
      httpStatus: 503,
      connected: false,
      folderAccessible: false,
      errorCategory: 'OAUTH_TOKEN_EXPIRED_OR_REVOKED',
    });
  });

  it('removes staging test wording from AdminDashboardPage and renders Media Storage & Google Drive Status on AdminPracticalManagementPage', async () => {
    mockFrom.mockImplementation(() => ({
      select: () => Promise.resolve({ data: [], error: null }),
    }));

    render(
      <MemoryRouter>
        <AdminDashboardPage />
      </MemoryRouter>,
    );

    await screen.findByText('Admin Dashboard');
    expect(screen.queryByText(/Staging Test/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test Google Drive Connection' })).toBeNull();

    cleanup();

    mockFrom.mockImplementation(() => ({
      select: () => ({
        order: () => Promise.resolve({ data: [], error: null }),
      }),
    }));
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'secret-jwt-token', expires_at: 9999999999 } },
      error: null,
    });
    mockInvoke.mockResolvedValue({
      data: { connected: true, folderAccessible: true },
      error: null,
    });

    render(
      <MemoryRouter>
        <AdminPracticalManagementPage />
      </MemoryRouter>,
    );

    const btn = await screen.findByRole('button', { name: 'Test Google Drive Connection' });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(screen.getByText('HTTP 200')).toBeInTheDocument();
      expect(screen.getByText('Connected: Yes')).toBeInTheDocument();
      expect(screen.getByText('Folder Accessible: Yes')).toBeInTheDocument();
    });
  });
});
