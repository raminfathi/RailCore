import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock minimal browser globals before importing client.ts
const store = new Map<string, string>();
vi.stubGlobal('window', {
  location: { hostname: '127.0.0.1', host: '127.0.0.1:5173', protocol: 'http:' },
});
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, v),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
});

import { buildAuthHeaders, fetchJSON, setAuthSession, getStoredRole } from './client';

describe('API client auth headers and fetchJSON error handling', () => {
  beforeEach(() => {
    store.clear();
    vi.restoreAllMocks();
  });

  it('attaches X-RailCore-Role when no signed token is stored and Bearer when signed in', () => {
    expect(getStoredRole()).toBe('TECHNICIAN');
    expect(buildAuthHeaders()).toEqual({ 'X-RailCore-Role': 'TECHNICIAN' });

    setAuthSession('DISPATCHER', 'signed.hmac.token');
    expect(getStoredRole()).toBe('DISPATCHER');
    expect(buildAuthHeaders()).toEqual({ Authorization: 'Bearer signed.hmac.token' });

    setAuthSession('OBSERVER', null);
    expect(buildAuthHeaders()).toEqual({ 'X-RailCore-Role': 'OBSERVER' });
  });

  it('throws structured HTTP error on non-OK responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({ error: 'Role OBSERVER cannot execute ROUTE_CALL' }),
      }),
    );

    await expect(fetchJSON('http://127.0.0.1:8080/api/v1/routes/call')).rejects.toThrow(
      'HTTP 403: Role OBSERVER cannot execute ROUTE_CALL',
    );
  });

  it('returns parsed JSON on OK responses with auth header attached', async () => {
    setAuthSession('DISPATCHER', 'tok-123');
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: 'ok' }),
    });
    vi.stubGlobal('fetch', mockFetch);

    const res = await fetchJSON<{ status: string }>('http://127.0.0.1:8080/api/v1/health');
    expect(res).toEqual({ status: 'ok' });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8080/api/v1/health',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer tok-123' }),
      }),
    );
  });
});
