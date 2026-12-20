import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ActivityRenderer from '../../src/features/practical-engine/ActivityRenderer.jsx';
import LoginPage from '../../src/features/auth/LoginPage.jsx';
import { AuthProvider } from '../../src/features/auth/AuthContext.jsx';

describe('V2 Frontend Integration & Data-Driven Rendering', () => {
  it('renders a brand-new database-driven practical activity without hardcoded practical code', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    const newActivity = {
      id: 'act-99',
      sort_order: 1,
      activity_type: 'single_choice',
      grading_mode: 'auto',
      prompt: 'Dynamic Practical #99: Select the correct HTTP status for Unauthorized.',
      config_json: {
        options: [
          { id: 'a', text: '200 OK' },
          { id: 'b', text: '401 Unauthorized' },
        ],
      },
      max_marks: 2,
    };

    render(<ActivityRenderer activity={newActivity} value={{ selectedOptionId: '' }} onChange={onChange} />);
    expect(screen.getByText(/Dynamic Practical #99/i)).toBeInTheDocument();
    expect(screen.getByText(/Auto-graded/i)).toBeInTheDocument();

    await user.click(screen.getByLabelText('401 Unauthorized'));
    expect(onChange).toHaveBeenCalledWith({ selectedOptionId: 'b' });
  });

  it('renders unified college-branded LoginPage without public self-registration', () => {
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(screen.getByText('Virtual Language Lab')).toBeInTheDocument();
    expect(screen.getByText('Government Polytechnic, Chhatrapati Sambhajinagar')).toBeInTheDocument();
    expect(screen.getByLabelText('Enrollment Number or Email')).toBeInTheDocument();
    expect(screen.getByText(/Public self-registration is disabled/i)).toBeInTheDocument();
  });
});
