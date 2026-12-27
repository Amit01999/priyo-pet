export interface AdminCustomer {
  id: string;
  name: string;
  email: string;
  phone?: string;
  address: string;
  district: string;
  isActive: boolean;
  createdAt?: string;
}

export interface CustomerOrderSummary {
  totalOrders: number;
  totalSpent: number;
  pendingOrders: number;
  completedOrders: number;
}
