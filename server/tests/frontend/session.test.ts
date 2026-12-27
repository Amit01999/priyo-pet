import { QueryClient } from '@tanstack/react-query';
import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSessionClient } from '../../../src/lib/api/sessionClient';
import { bindPrivateCache, privateQueryKey } from '../../../src/lib/privateQueries';
import { publicApi } from '../../../src/lib/api/publicClient';

function response(config: InternalAxiosRequestConfig, data: unknown): AxiosResponse {
  return { config, data, status: 200, statusText: 'OK', headers: {} };
}

function session(id: string, token: string, domain: 'customer' | 'admin' = 'customer') {
  return { data: { [domain]: { id }, accessToken: token, sessionId: id } };
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>(done => { resolve = done; });
  return { promise, resolve };
}

function installSessionStorage() {
  const stored = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  return stored;
}

afterEach(() => vi.unstubAllGlobals());

describe('browser session and query boundaries', () => {
  it('clears the old identity data and mutations and ignores a delayed private response during account switching', async () => {
    const delayed = deferred<void>();
    const requested = deferred<void>();
    const adapter: AxiosAdapter = async config => {
      if (config.url?.endsWith('/login')) {
        const { account } = JSON.parse(config.data);
        return response(config, session(account, `${account}-token`));
      }
      if (config.url?.endsWith('/logout')) return response(config, {});
      if (config.headers.get('Authorization') === 'Bearer first-token') {
        requested.resolve();
        await delayed.promise;
        return response(config, ['private first']);
      }
      return response(config, ['private second']);
    };
    const auth = createSessionClient<{ id: string }>('customer', 'http://test.invalid/api', adapter);
    const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const unsubscribe = bindPrivateCache(cache, 'customer', auth);
    const publicKey = ['products'];
    const adminKey = privateQueryKey('admin', { user: { id: 'operator' }, generation: 1 }, 'orders');
    cache.setQueryData(publicKey, ['public']);
    cache.setQueryData(adminKey, ['admin']);
    await auth.authenticate('login', { account: 'first' });
    const cart = privateQueryKey('customer', auth.getSnapshot(), 'cart');
    cache.setQueryData(cart, ['first cached']);
    cache.getMutationCache().build(cache, { mutationKey: [...cart, 'update'] });
    const stale = cache.fetchQuery({ queryKey: cart, queryFn: () => auth.api.get('/customer/cart').then(r => r.data) });
    const settled = stale.catch(error => error);
    await requested.promise;

    await auth.logout();
    await auth.authenticate('login', { account: 'second' });
    const secondCart = privateQueryKey('customer', auth.getSnapshot(), 'cart');
    expect(cache.getQueryData(secondCart)).toBeUndefined();
    await expect(cache.fetchQuery({ queryKey: secondCart, queryFn: () => auth.api.get('/customer/cart').then(r => r.data) }))
      .resolves.toEqual(['private second']);
    delayed.resolve();
    await settled;
    expect(cache.getQueryData(cart)).toBeUndefined();
    expect(cache.getMutationCache().findAll({ mutationKey: cart })).toEqual([]);
    expect(cache.getQueryData(publicKey)).toEqual(['public']);
    expect(cache.getQueryData(adminKey)).toEqual(['admin']);
    unsubscribe();
    cache.clear();
  });

  it('coalesces restoration and a burst of 401s, then retries with the same session', async () => {
    let rotations = 0;
    const adapter: AxiosAdapter = async config => {
      if (config.url?.endsWith('/refresh')) return response(config, session('same', `token-${++rotations}`));
      if (config.headers.get('Authorization') === 'Bearer token-1') {
        throw new AxiosError('expired', 'ERR_BAD_REQUEST', config, null, { ...response(config, {}), status: 401 });
      }
      return response(config, config.headers.get('Authorization'));
    };
    const auth = createSessionClient('customer', 'http://test.invalid/api', adapter);
    await Promise.all([auth.restore(), auth.restore()]);
    expect(rotations).toBe(1);
    const results = await Promise.all([auth.api.get('/one'), auth.api.get('/two'), auth.api.get('/three')]);
    expect(results.map(result => result.data)).toEqual(Array(3).fill('Bearer token-2'));
    expect(rotations).toBe(2);
    expect(auth.getSnapshot().user?.id).toBe('same');
  });

  it('does not restore a session after logout starts, even if a refresh response arrives later', async () => {
    const gate = deferred<void>();
    const started = deferred<void>();
    const adapter: AxiosAdapter = async config => {
      if (config.url?.endsWith('/refresh')) {
        started.resolve();
        await gate.promise;
        return response(config, session('first', 'late-token'));
      }
      return response(config, {});
    };
    const auth = createSessionClient('customer', 'http://test.invalid/api', adapter);
    const restoring = auth.restore();
    await started.promise;
    const signingOut = auth.logout();
    expect(auth.getSnapshot().user).toBeNull();
    gate.resolve();
    await Promise.all([signingOut, restoring]);
    expect(auth.getSnapshot().user).toBeNull();
    expect(auth.getSnapshot().isLoading).toBe(false);
    await expect(auth.api.get('/customer/cart')).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  });

  it('clears the browser identity on a terminal unauthorized refresh', async () => {
    const adapter: AxiosAdapter = async config => {
      if (config.url?.endsWith('/login')) return response(config, session('first', 'old-token'));
      throw new AxiosError('unauthorized', 'ERR_BAD_REQUEST', config, null, { ...response(config, {}), status: 401 });
    };
    const auth = createSessionClient('customer', 'http://test.invalid/api', adapter);
    await auth.authenticate('login', {});
    await expect(auth.api.get('/customer/cart')).rejects.toMatchObject({ response: { status: 401 } });
    expect(auth.getSnapshot().user).toBeNull();
  });

  it('clears private state immediately and keeps a failed logout retry bound to the old session', async () => {
    const storage = installSessionStorage();
    const attempts: { sessionId: string; preserveCookie?: boolean }[] = [];
    let online = true;
    let refreshes = 0;
    const adapter: AxiosAdapter = async config => {
      if (config.url?.endsWith('/login')) {
        const { account } = JSON.parse(config.data);
        return response(config, session(account, `${account}-token`));
      }
      if (config.url?.endsWith('/logout')) {
        attempts.push(JSON.parse(config.data));
        if (!online) throw new AxiosError('offline', 'ERR_NETWORK', config);
        return response(config, {});
      }
      refreshes++;
      return response(config, session('first', 'old-token'));
    };
    const newClient = () => createSessionClient('customer', 'http://test.invalid/api', adapter);
    const auth = newClient();
    const cache = new QueryClient();
    const unsubscribe = bindPrivateCache(cache, 'customer', auth);
    await auth.authenticate('login', { account: 'first' });
    const cart = privateQueryKey('customer', auth.getSnapshot(), 'cart');
    cache.setQueryData(cart, ['old private data']);
    online = false;
    const logout = auth.logout();
    expect(auth.getSnapshot().user).toBeNull();
    expect(cache.getQueryData(cart)).toBeUndefined();
    await expect(logout).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    expect([...storage.values()]).toEqual(['first']);

    const offlineReload = newClient();
    await offlineReload.restore();
    expect(offlineReload.getSnapshot().user).toBeNull();
    expect([...storage.values()]).toEqual(['first']);
    online = true;
    const reloaded = newClient();
    const retry = reloaded.restore();
    await reloaded.authenticate('login', { account: 'second' });
    await retry;
    expect(attempts).toEqual([
      { sessionId: 'first' },
      { sessionId: 'first', preserveCookie: true },
      { sessionId: 'first', preserveCookie: true },
    ]);
    expect(refreshes).toBe(0);
    expect(reloaded.getSnapshot().user?.id).toBe('second');
    expect(storage.size).toBe(0);
    unsubscribe();
    cache.clear();
  });

  it('keeps an unbound pending logout local after a late restoration response and a reload', async () => {
    const storage = installSessionStorage();
    const gate = deferred<void>();
    const started = deferred<void>();
    const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async config => {
      if (config.url?.endsWith('/refresh')) {
        started.resolve();
        await gate.promise;
        return response(config, session('old', 'late-token', 'admin'));
      }
      return response(config, session('new', 'new-token', 'admin'));
    });
    const auth = createSessionClient('admin', 'http://test.invalid/api', adapter);
    const restoring = auth.restore();
    await started.promise;
    await auth.logout();
    gate.resolve();
    await restoring;
    expect(auth.getSnapshot().user).toBeNull();
    expect([...storage.values()]).toEqual(['browser']);

    const reloaded = createSessionClient('admin', 'http://test.invalid/api', adapter);
    await reloaded.restore();
    expect(adapter.mock.calls.map(([config]) => config.url)).toEqual(['/admin/auth/refresh']);
    expect(reloaded.getSnapshot().user).toBeNull();
    await reloaded.authenticate('login', {});
    expect(adapter.mock.calls.map(([config]) => config.url)).toEqual(['/admin/auth/refresh', '/admin/auth/login']);
    expect(reloaded.getSnapshot().user?.id).toBe('new');
    expect(storage.size).toBe(0);
  });

  it('uses a credential-free client for public website and catalog requests', async () => {
    const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async config => {
      expect(config.headers.has('Authorization')).toBe(false);
      expect(config.withCredentials).toBeFalsy();
      return response(config, { items: [] });
    });
    await publicApi.get('/public/shop/products', { adapter });
    await publicApi.get('/public/campaigns/campaign/slots', { adapter });
    expect(adapter).toHaveBeenCalledTimes(2);
  });
});
