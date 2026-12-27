import { Customer, type CustomerDoc } from '../models/Customer.model.js';
import { getCustomerOrderSummary, listOrdersForCustomer } from './order.service.js';
import { NotFound } from '../errors/httpErrors.js';
import { buildPageResult, type PageResult } from '../utils/pagination.js';
import type { AdminCustomer } from '../domain/adminCustomer.js';

function customerView(customer: CustomerDoc): AdminCustomer {
  return {
    id: String(customer._id), name: customer.name, email: customer.email, phone: customer.phone ?? undefined,
    address: customer.address ?? '', district: customer.district ?? '', isActive: customer.isActive === true,
    createdAt: customer.createdAt?.toISOString(),
  };
}


export async function listCustomersAdmin(query: {
  page: number;
  limit: number;
  search?: string;
}): Promise<PageResult<AdminCustomer>> {
  const filter: Record<string, unknown> = {};
  if (query.search) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { email: { $regex: escaped, $options: 'i' } },
      { phone: { $regex: escaped, $options: 'i' } },
    ];
  }
  const skip = (query.page - 1) * query.limit;
  const [data, total] = await Promise.all([
    Customer.find(filter).select('name email phone address district isActive createdAt').sort({ createdAt: -1, _id: -1 }).skip(skip).limit(query.limit).lean<CustomerDoc[]>(),
    Customer.countDocuments(filter),
  ]);
  return buildPageResult(data.map(customerView), total, query.page, query.limit);
}

export async function getCustomerProfileWithStats(id: string, historyPage = 1) {
  const customer = await Customer.findById(id).select('name email phone address district isActive createdAt').lean<CustomerDoc>();
  if (!customer) throw NotFound('Customer not found');

  const [stats, orders] = await Promise.all([
    getCustomerOrderSummary(id),
    listOrdersForCustomer(id, { page: historyPage, limit: 10 }),
  ]);

  return {
    customer: customerView(customer),
    stats,
    recentOrders: orders.data,
    orderPage: orders.page,
    orderPages: orders.totalPages,
  };
}
