const keyFor = (customerId: string) => `priyopet.checkout.${customerId}`;

export function readCheckoutKey(storage: () => Storage, customerId: string) {
  try {
    return storage().getItem(keyFor(customerId));
  } catch {
    return null;
  }
}

export function writeCheckoutKey(storage: () => Storage, customerId: string, key: string | null) {
  try {
    if (key) storage().setItem(keyFor(customerId), key);
    else storage().removeItem(keyFor(customerId));
  } catch {
    // The server also exposes the customer's current in-progress checkout for recovery.
  }
}
