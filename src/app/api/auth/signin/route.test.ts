import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  getAdminClient: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: mocks.createServerClient,
  getSupabaseAdminClient: mocks.getAdminClient,
}));

import { POST } from './route';

function makeRequest() {
  return new Request('http://localhost/api/auth/signin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'jane@example.com', password: 'StrongPass123!' }),
  }) as NextRequest;
}

describe('POST /api/auth/signin pending staff access', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps a pending applicant signed in for status updates while returning only the public route', async () => {
    const signOut = vi.fn();
    mocks.createServerClient.mockResolvedValue({
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({
          data: { user: { id: 'pending-user', email: 'jane@example.com', user_metadata: {} } }, error: null,
        }),
        signOut,
      },
    });
    const profileQuery = {
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: 'pending-user', email: 'jane@example.com', display_name: 'Jane Doe', role: 'CLIENT',
          account_type: 'STAFF', approval_status: 'pending', status: 'active', disabled: false,
        },
        error: null,
      }),
    };
    mocks.getAdminClient.mockReturnValue({ from: vi.fn(() => ({ select: vi.fn(() => profileQuery) })) });

    const response = await POST(makeRequest());
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.approvalStatus).toBe('pending');
    expect(payload.redirectTo).toBe('/');
    expect(payload.message).toContain('awaiting Primary Super Admin approval');
    expect(signOut).not.toHaveBeenCalled();
  });
});
