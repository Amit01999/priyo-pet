import { api, type ApiSuccess } from './client';
import type { Category, Product, Order, OrderStatus, PageResult, ShopSettings, ShopDashboardStats } from './types';
import type { AdminCustomer, CustomerOrderSummary } from '../../../server/src/domain/adminCustomer';

// --- Products ---

export interface AdminListProductsParams {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  sort?: 'newest' | 'oldest' | 'name';
}

export async function listProductsAdmin(params: AdminListProductsParams = {}): Promise<PageResult<Product>> {
  const res = await api.get<ApiSuccess<PageResult<Product>>>('/admin/shop/products', { params });
  return res.data.data;
}

export async function getProductAdmin(id: string): Promise<Product> {
  const res = await api.get<ApiSuccess<Product>>(`/admin/shop/products/${id}`);
  return res.data.data;
}

export interface ProductFormInput {
  name: string;
  slug?: string;
  description?: string;
  categoryId?: string;
  images: string[];
  imagePublicIds?: string[];
  hasVariants: boolean;
  priceRegular?: number;
  priceDiscounted?: number;
  stock?: number;
  inventoryRevision?: number;
  catalogRevision?: number;
  variants: { _id?: string; label: string; priceRegular: number; priceDiscounted: number; stock?: number; isEnabled?: boolean;
    imageUrl?: string | null }[];
  isEnabled: boolean;
}

export async function createProduct(input: ProductFormInput): Promise<Product> {
  const res = await api.post<ApiSuccess<Product>>('/admin/shop/products', input);
  return res.data.data;
}

export async function updateProduct(id: string, input: Partial<ProductFormInput>): Promise<Product> {
  const res = await api.patch<ApiSuccess<Product>>(`/admin/shop/products/${id}`, input);
  return res.data.data;
}

export async function deleteProduct(id: string): Promise<void> {
  await api.delete(`/admin/shop/products/${id}`);
}

// --- Product images (Cloudinary) ---

export interface UploadedProductImage {
  url: string;
  publicId: string;
}

export async function uploadProductImage(
  file: File,
  onProgress?: (percent: number) => void
): Promise<UploadedProductImage> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await api.post<ApiSuccess<UploadedProductImage>>('/admin/shop/products/upload-image', formData, {
    onUploadProgress: (event) => {
      if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
    },
  });
  return res.data.data;
}

export async function deleteProductImage(publicId: string): Promise<void> {
  await api.delete('/admin/shop/products/upload-image', { params: { publicId } });
}

// --- Categories ---

export async function listCategoriesAdmin(): Promise<Category[]> {
  const res = await api.get<ApiSuccess<Category[]>>('/admin/shop/categories');
  return res.data.data;
}

export async function createCategory(input: { name: string; slug?: string; isActive?: boolean }): Promise<Category> {
  const res = await api.post<ApiSuccess<Category>>('/admin/shop/categories', input);
  return res.data.data;
}

export async function updateCategory(
  id: string,
  input: { name?: string; slug?: string; isActive?: boolean }
): Promise<Category> {
  const res = await api.patch<ApiSuccess<Category>>(`/admin/shop/categories/${id}`, input);
  return res.data.data;
}

export async function deleteCategory(id: string): Promise<void> {
  await api.delete(`/admin/shop/categories/${id}`);
}

// --- Orders ---

export interface AdminListOrdersParams {
  page?: number;
  limit?: number;
  search?: string;
  orderStatus?: OrderStatus;
  paymentStatus?: string;
  inventory?: 'Checkout recovery' | 'Restoration pending' | 'Restoration unresolved' | 'Restoration completed';
}

export type CheckoutReviewRow = { _id: string; createdAt: string | null; kind: 'checkout-reconciliation'; checkoutState: 'Held'; requiresReview: true };

export async function listOrdersAdmin(params: AdminListOrdersParams = {}): Promise<PageResult<Order | CheckoutReviewRow>> {
  const res = await api.get<ApiSuccess<PageResult<Order | CheckoutReviewRow>>>('/admin/shop/orders', { params });
  return res.data.data;
}

export async function getOrderAdmin(id: string): Promise<Order> {
  const res = await api.get<ApiSuccess<Order>>(`/admin/shop/orders/${id}`);
  return res.data.data;
}

export async function recoverCheckout(id: string): Promise<Order> {
  const res = await api.post<ApiSuccess<Order>>(`/admin/shop/orders/${id}/recover-checkout`);
  return res.data.data;
}

export async function updateOrderStatus(id: string, orderStatus: OrderStatus): Promise<Order> {
  const res = await api.patch<ApiSuccess<Order>>(`/admin/shop/orders/${id}/status`, { orderStatus });
  return res.data.data;
}

export async function verifyOrderPayment(id: string): Promise<Order> {
  const res = await api.patch<ApiSuccess<Order>>(`/admin/shop/orders/${id}/verify-payment`);
  return res.data.data;
}

export async function rejectOrderPayment(id: string, reason?: string): Promise<Order> {
  const res = await api.patch<ApiSuccess<Order>>(`/admin/shop/orders/${id}/reject-payment`, { reason });
  return res.data.data;
}

export async function fetchOrderInvoicePdf(id: string): Promise<Blob> {
  const res = await api.get(`/admin/shop/orders/${id}/invoice.pdf`, { responseType: 'blob' });
  return res.data as Blob;
}

// --- Customers ---

export async function listCustomersAdmin(params: { page?: number; limit?: number; search?: string } = {}): Promise<
  PageResult<AdminCustomer>
> {
  const res = await api.get<ApiSuccess<PageResult<AdminCustomer>>>('/admin/shop/customers', { params });
  return res.data.data;
}

export interface CustomerProfileWithStats {
  customer: AdminCustomer;
  stats: CustomerOrderSummary;
  recentOrders: Order[];
  orderPage: number;
  orderPages: number;
}

export async function getCustomerAdmin(id: string, page = 1): Promise<CustomerProfileWithStats> {
  const res = await api.get<ApiSuccess<CustomerProfileWithStats>>(`/admin/shop/customers/${id}`, { params: { page } });
  return res.data.data;
}

// --- Settings ---

export async function getShopSettings(): Promise<ShopSettings> {
  const res = await api.get<ApiSuccess<ShopSettings>>('/admin/shop/settings');
  return res.data.data;
}

export async function updateShopSettings(deliveryChargeBdt: number): Promise<ShopSettings> {
  const res = await api.patch<ApiSuccess<ShopSettings>>('/admin/shop/settings', { deliveryChargeBdt });
  return res.data.data;
}

// --- Dashboard ---

export async function fetchShopDashboardStats(): Promise<ShopDashboardStats> {
  const res = await api.get<ApiSuccess<ShopDashboardStats>>('/admin/shop/dashboard/stats');
  return res.data.data;
}
