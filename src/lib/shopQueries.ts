import type { QueryClient, QueryKey } from '@tanstack/react-query';

export function refreshCatalog(client: QueryClient) {
  void client.invalidateQueries({ queryKey: ['shop-products'] });
  void client.invalidateQueries({ queryKey: ['product'] });
}

export function refreshCustomerOrders(client: QueryClient, privateKey: (...parts: unknown[]) => QueryKey, orderId: string) {
  void client.invalidateQueries({ queryKey: privateKey('cart') });
  void client.invalidateQueries({ queryKey: privateKey('my-orders') });
  void client.invalidateQueries({ queryKey: privateKey('my-order', orderId) });
  refreshCatalog(client);
}
