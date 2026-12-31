export type AnimalType = 'dog' | 'cat' | 'other';
export type Gender = 'male' | 'female';
export type AgeBucket = 'lt_3m' | 'm3_6' | 'm6_12' | 'y1_3' | 'gt_3y';
export type HealthStatus = 'healthy' | 'sick' | 'pregnant' | 'nursing' | 'under_treatment' | 'other';
export type HearAboutOption =
  | 'facebook'
  | 'priyopet_khulna'
  | 'jci_dhaka_north'
  | 'friend_relative'
  | 'vet_doctor'
  | 'other';
export type BookingStatus = 'Pending' | 'Confirmed' | 'Cancelled' | 'Completed';
export type SlotStatus = 'available' | 'booked' | 'blocked' | 'past';
export type PaymentStatus = 'Pending Verification' | 'Verified' | 'Rejected';

export interface PublicCampaign {
  slug: string;
  title: string;
  sponsor: string;
  organizer: string;
  venue: string;
  venueMapQuery: string;
  dates: string[];
  dailyStartTime: string;
  slotDurationMinutes: number;
  maxSlotsPerDay: number;
  dayStatus: Record<string, 'open' | 'closed'>;
  registrationOpensAt: string;
  registrationClosesAt: string;
  paymentInfo: {
    method: 'bKash';
    bkashNumber: string;
    qrUrl?: string;
    amountBdt: number;
  };
}

export interface SlotView {
  slotNumber: number;
  startTime: string;
  status: SlotStatus;
  blockReason?: string;
}

export interface SlotsForDateResult {
  date: string;
  total: number;
  remaining: number;
  slots: SlotView[];
}

export interface Appointment {
  _id: string;
  campaignId: string;
  guardianName: string;
  mobileNumber: string;
  alternateMobileNumber?: string;
  email: string;
  petName: string;
  animalType: AnimalType[];
  breed?: string;
  gender: Gender;
  age: AgeBucket;
  weight: string;
  colorMarkings: string;
  previousVaccinationInfo: string;
  currentHealthStatus: HealthStatus;
  hearAboutCampaign: HearAboutOption;
  consentAcknowledged: boolean;
  appointmentDate: string;
  appointmentTime: string;
  slotNumber: number;
  bookingStatus: BookingStatus;
  isActive?: boolean;
  notes: string;
  source: 'public' | 'admin-walkin';
  paymentMethod: 'bKash';
  paymentAmount: number;
  paymentReference: string;
  paymentConfirmedByUser: boolean;
  paymentStatus: PaymentStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  paymentRejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PageResult<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface DashboardStats {
  totalApplications: number;
  byStatus: Record<BookingStatus, number>;
  byPaymentStatus: Record<PaymentStatus, number>;
  todaysAppointments: number;
  today: string;
  dayBreakdown: { date: string; capacity: number; booked: number; blocked: number; remaining: number }[];
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'superadmin' | 'doctor' | 'receptionist' | 'manager';
}

// --- Shop / e-commerce ---

export type OrderStatus = 'Pending' | 'Approved' | 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled';

export interface CustomerUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  address: string;
  district: string;
}

export interface Category {
  _id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface ProductVariant {
  imageUrl?: string;
  _id: string;
  label: string;
  priceRegular: number;
  priceDiscounted: number;
  stock: number;
  availabilityOnly?: boolean;
  isEnabled?: boolean;
  isRetired?: boolean;
}

export interface Product {
  _id: string;
  name: string;
  slug: string;
  description: string;
  categoryId?: string;
  images: string[];
  imagePublicIds?: string[];
  imageAssets?: { url: string; publicId?: string }[];
  hasVariants: boolean;
  priceRegular?: number;
  priceDiscounted?: number;
  stock?: number;
  availabilityOnly?: boolean;
  variants: ProductVariant[];
  isEnabled: boolean;
  inventoryRevision?: number;
  catalogRevision?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CartLine {
  lineId: string;
  productId: string;
  productSlug: string;
  name: string;
  image: string;
  variantId: string | null;
  variantLabel: string | null;
  priceRegular: number;
  priceDiscounted: number;
  quantity: number;
  lineTotal: number;
  availableStock: number;
  availabilityOnly?: boolean;
  isAvailable: boolean;
  unavailableReason?: string;
}

export interface CartView {
  items: CartLine[];
  subtotal: number;
  deliveryCharge: number;
  total: number;
  quote: string;
  hasPendingCheckout?: boolean;
}

export interface OrderItem {
  productId: string;
  variantId?: string | null;
  name: string;
  image: string;
  variantLabel: string | null;
  unitPriceRegular: number;
  unitPriceDiscounted: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderStatusHistoryEntry {
  status: string;
  at: string;
  changedBy: string;
}

export interface Order {
  _id: string;
  orderNumber: string;
  customerId: string;
  items: OrderItem[];
  shippingName: string;
  shippingPhone: string;
  shippingAddress: string;
  shippingDistrict: string;
  notes: string;
  subtotal: number;
  deliveryCharge: number;
  total: number;
  orderStatus: OrderStatus;
  isActive?: boolean;
  stockRestorationStatus?: 'Pending' | 'Completed';
  stockRestorationIssue?: string;
  checkoutState?: 'Validating' | 'Reserving' | 'Aborting' | 'Aborted' | 'Committed' | 'Completed';
  checkoutFailure?: string;
  paymentReferenceNeedsReview?: boolean;
  paymentMethod: 'bKash';
  paymentAmount: number;
  paymentReference: string;
  paymentConfirmedByUser: boolean;
  paymentStatus: PaymentStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  paymentRejectionReason?: string;
  statusHistory: OrderStatusHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ShopSettings {
  _id: string;
  deliveryChargeBdt: number;
}

export interface ShopDashboardStats {
  totalProducts: number;
  totalOrders: number;
  byOrderStatus: Record<OrderStatus, number>;
  byPaymentStatus: Record<PaymentStatus, number>;
  revenue: number;
  lowStockProducts: number;
  newCustomers: number;
}
