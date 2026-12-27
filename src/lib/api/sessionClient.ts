import axios, { CanceledError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';

type Domain = 'admin' | 'customer';
type User = { id: string };
type SessionResponse<Member extends User> = { user: Member; accessToken: string; sessionId: string };
type SessionConfig = InternalAxiosRequestConfig & { sessionGeneration?: number; retried?: boolean };
type CookieAction = 'login' | 'register' | 'refresh' | 'mfa/challenge';
type StaffFactor =
  { kind: 'challenge'; challengeToken: string } |
  { kind: 'enrollment'; id: string; enrollmentToken: string; secret: string };

export class StaffFactorRequired extends Error {
  constructor(readonly factor: StaffFactor) {
    super('Verify the staff authenticator');
  }
}

export function createSessionClient<Member extends User>(domain: Domain, baseURL: string, adapter?: AxiosAdapter) {
  const api = axios.create({ baseURL, adapter, withCredentials: true });
  const auth = axios.create({ baseURL, adapter, withCredentials: true, timeout: 15_000 });
  const authPath = `/${domain}/auth`;
  const channelName = `priyopet:${baseURL}:${domain}`;
  const logoutStorageKey = `${channelName}:logout`;
  const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(channelName)
    : null;

  let snapshot = { user: null as Member | null, sessionId: null as string | null, generation: 0, isLoading: true };
  let token: string | null = null;
  let controller = new AbortController();
  let cookieQueue: Promise<unknown> = Promise.resolve();
  let refreshing: { generation: number; promise: Promise<void> } | undefined;
  const listeners = new Set<() => void>();

  function publish(next: typeof snapshot) {
    snapshot = next;
    listeners.forEach(listener => listener());
  }

  function clear(isLoading = false) {
    controller.abort();
    controller = new AbortController();
    token = null;
    publish({ user: null, sessionId: null, generation: snapshot.generation + 1, isLoading });
  }

  function assertCurrent(generation: number | undefined) {
    if (generation !== snapshot.generation) throw new CanceledError('Authentication session changed');
  }

  function queueCookieOperation<Result>(operation: () => Promise<Result>): Promise<Result> {
    const run = () => typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request(channelName, operation)
      : operation();
    const result = cookieQueue.then(run);
    cookieQueue = result.catch(() => undefined);
    return result;
  }

  function pendingLogout(value?: string | null): string | null {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      if (value === null) sessionStorage.removeItem(logoutStorageKey);
      else if (value !== undefined) sessionStorage.setItem(logoutStorageKey, value);
      return sessionStorage.getItem(logoutStorageKey);
    } catch {
      return null;
    }
  }

  async function cookieRequest(action: CookieAction, input: unknown) {
    const { data } = await auth.post<{ data: StaffFactor | (Record<Domain, Member> & Omit<SessionResponse<Member>, 'user'>) }>(
      `${authPath}/${action}`, input,
    );
    const result = data.data;
    if ('kind' in result) throw new StaffFactorRequired(result);
    return { user: result[domain], accessToken: result.accessToken, sessionId: result.sessionId };
  }

  function accept(data: SessionResponse<Member>, generation: number) {
    assertCurrent(generation);
    if (snapshot.sessionId && data.sessionId !== snapshot.sessionId) {
      clear();
      throw new CanceledError('Authentication session changed');
    }
    token = data.accessToken;
    publish({ ...snapshot, user: data.user, sessionId: data.sessionId, isLoading: false });
  }

  function refresh(generation: number): Promise<void> {
    if (refreshing?.generation === generation) return refreshing.promise;

    const promise = queueCookieOperation(async () => {
      assertCurrent(generation);
      const sessionId = snapshot.sessionId ?? undefined;
      const input = sessionId ? { sessionId } : {};
      let data: SessionResponse<Member>;
      try {
        data = await cookieRequest('refresh', input);
      } catch (error) {
        if (!axios.isAxiosError(error) || error.response?.data?.errorCode !== 'REFRESH_CONFLICT') throw error;
        // Fallback for browsers without Web Locks or a refresh from another client.
        await new Promise(resolve => setTimeout(resolve, 150));
        assertCurrent(generation);
        data = await cookieRequest('refresh', input);
      }
      accept(data, generation);
    }).catch(error => {
      if (snapshot.generation === generation) clear();
      throw error;
    }).finally(() => {
      if (refreshing?.promise === promise) refreshing = undefined;
    });

    refreshing = { generation, promise };
    return promise;
  }

  async function restore() {
    if (snapshot.generation !== 0 || !snapshot.isLoading) return;
    const pending = pendingLogout();
    if (pending) {
      clear();
      // A logout recorded before identity was known blocks restoration, but cannot target a cookie.
      if (pending === 'browser') return;
      await queueCookieOperation(async () => {
        await auth.post(`${authPath}/logout`, { sessionId: pending, preserveCookie: true });
        if (pendingLogout() === pending) pendingLogout(null);
      }).catch(() => undefined);
      return;
    }
    await refresh(snapshot.generation).catch(() => undefined);
  }

  async function authenticate(action: Exclude<CookieAction, 'refresh'>, input: unknown) {
    clear(true);
    const { generation } = snapshot;
    try {
      await queueCookieOperation(async () => {
        assertCurrent(generation);
        const data = await cookieRequest(action, input);
        assertCurrent(generation);
        pendingLogout(null);
        accept(data, generation);
        channel?.postMessage({ type: 'changed', sessionId: data.sessionId });
      });
    } catch (error) {
      if (snapshot.generation === generation) clear();
      throw error;
    }
  }

  async function logout() {
    const sessionId = snapshot.sessionId;
    const accessToken = token;
    pendingLogout(sessionId ?? 'browser');
    clear();
    if (!sessionId) return;
    channel?.postMessage({ type: 'logout', sessionId });
    await queueCookieOperation(async () => {
      await auth.post(`${authPath}/logout`, { sessionId }, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      });
      if (pendingLogout() === sessionId) pendingLogout(null);
      channel?.postMessage({ type: 'logout', sessionId });
    });
  }

  channel?.addEventListener('message', ({ data }) => {
    if (data?.type === 'changed' && snapshot.sessionId && snapshot.sessionId !== data.sessionId) clear();
    if (data?.type === 'logout' && (snapshot.sessionId === data.sessionId || !data.sessionId)) clear();
  });

  api.interceptors.request.use((config: SessionConfig) => {
    config.sessionGeneration ??= snapshot.generation;
    assertCurrent(config.sessionGeneration);
    if (!token) throw new CanceledError('Authentication session ended');
    config.headers.set('Authorization', `Bearer ${token}`);
    config.signal = config.signal ? AbortSignal.any([config.signal as AbortSignal, controller.signal]) : controller.signal;
    return config;
  }, error => { throw error; }, { synchronous: true });

  api.interceptors.response.use(
    response => {
      assertCurrent((response.config as SessionConfig).sessionGeneration);
      return response;
    },
    async error => {
      const config = error.config as SessionConfig | undefined;
      if (!config) throw error;
      assertCurrent(config.sessionGeneration);
      if (error.response?.status !== 401) throw error;
      if (config.retried) {
        clear();
        throw error;
      }
      config.retried = true;
      // Another request can finish refreshing before this response arrives.
      if (config.headers.get('Authorization') === `Bearer ${token}`) await refresh(config.sessionGeneration!);
      assertCurrent(config.sessionGeneration);
      return api(config);
    },
  );

  return {
    api,
    restore,
    authenticate,
    async confirmEnrollment(input: { id: string; token: string; code: string }) {
      const response = await auth.post<{ data: { recoveryCodes: string[] } }>(authPath + '/mfa/enrollment', input);
      return response.data.data.recoveryCodes;
    },
    logout,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    updateUser(user: Member, generation: number) {
      if (generation === snapshot.generation && snapshot.user?.id === user.id) publish({ ...snapshot, user });
    },
  };
}
