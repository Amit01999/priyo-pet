import type { QueryClient } from '@tanstack/react-query';

type Domain = 'admin' | 'customer';

interface PrivateSession {
  generation: number;
  user: { id: string } | null;
}

interface SessionSource {
  getSnapshot: () => PrivateSession;
  subscribe: (listener: () => void) => () => void;
}

export function privateQueryKey(domain: Domain, session: PrivateSession, ...key: unknown[]) {
  return ['private', domain, session.user?.id ?? null, session.generation, ...key] as const;
}

export function bindPrivateCache(client: QueryClient, domain: Domain, session: SessionSource) {
  let previous = session.getSnapshot();
  return session.subscribe(() => {
    const next = session.getSnapshot();
    if (next.generation !== previous.generation || next.user?.id !== previous.user?.id) {
      const key = privateQueryKey(domain, previous);
      const filters = { queryKey: key };
      void client.cancelQueries(filters);
      client.removeQueries(filters);
      const mutations = client.getMutationCache();
      mutations.findAll({ mutationKey: key }).forEach(mutation => mutations.remove(mutation));
    }
    previous = next;
  });
}
