import { useText, useLocale } from '@/workspace/ui';
import { accountState } from '@/pages/account/AccountLocale';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, ShoppingCart } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import ListPager from '@/components/ListPager';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import EmptyState from '@/components/admin/EmptyState';
import ShopOrderDetailDialog from '@/components/admin/ShopOrderDetailDialog';
import { ORDER_STATUS_BADGE_CLASSES, PAYMENT_STATUS_BADGE_CLASSES } from '@/components/admin/statusStyles';
import * as adminShopApi from '@/lib/api/adminShop.api';
import type { Order, OrderStatus } from '@/lib/api/types';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { formatBdt, formatDhakaDate } from '@/lib/commercialFormat';

const STATUS_FILTERS: (OrderStatus | 'all')[] = ['all', 'Pending', 'Approved', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const INVENTORY_FILTERS = ['Checkout recovery', 'Restoration pending', 'Restoration unresolved', 'Restoration completed'] as const;

const inventoryLabels = {
  'Checkout recovery':'চেকআউট পুনরুদ্ধার', 'Restoration pending':'মজুত ফেরত বাকি',
  'Restoration unresolved':'মজুত ফেরত অমীমাংসিত', 'Restoration completed':'মজুত ফেরত সম্পন্ন',
};
const AdminShopOrders = () => {
  const t = useText(), locale = useLocale();
  const { privateKey } = useAdminAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<OrderStatus | 'all'>('all');
  const [inventory, setInventory] = useState<(typeof INVENTORY_FILTERS)[number] | 'all'>('all');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const params = {
    page,
    limit: 20,
    search: search || undefined,
    orderStatus: status === 'all' ? undefined : status,
    inventory: inventory === 'all' ? undefined : inventory,
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: privateKey('admin-shop-orders', params),
    queryFn: () => adminShopApi.listOrdersAdmin(params),
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('Shop Orders','দোকানের অর্ডার')} description={t('Track and fulfill customer orders','অর্ডারের অবস্থা দেখুন ও সরবরাহ পরিচালনা করুন')} />

      <SectionCard className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#1a3d1a]/40" />
          <Input
            placeholder={t('Search by order #, name, phone, reference...','অর্ডার নম্বর, নাম, ফোন বা রেফারেন্স…')}
            className="pl-9 h-10 rounded-xl border-[#1a3d1a]/15"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value as OrderStatus | 'all');
            setPage(1);
          }}
        >
          <SelectTrigger className="w-44 h-10 rounded-xl border-[#1a3d1a]/15">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s} value={s}>
                {s === 'all' ? t('All statuses','সব অবস্থা') : accountState(s,locale)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={inventory} onValueChange={value => {
          setInventory(value as typeof inventory);
          setPage(1);
        }}>
          <SelectTrigger aria-label={t('Inventory recovery filter','মজুত পুনরুদ্ধারের অবস্থা')} className="w-52 h-10 rounded-xl border-[#1a3d1a]/15"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('All stock states','মজুতের সব অবস্থা')}</SelectItem>
            {INVENTORY_FILTERS.map(state => <SelectItem key={state} value={state}>{t(state,inventoryLabels[state])}</SelectItem>)}
          </SelectContent>
        </Select>
      </SectionCard>

      <SectionCard>
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
          </div>
        ) : isError ? (
          <p role="alert" className="py-10 text-center">{t('Could not load orders.','অর্ডারের তালিকা পাওয়া যায়নি।')}</p>
        ) : data && data.data.length > 0 ? (
          <>
            <div className="space-y-2">
              {data.data.map((order) => 'kind' in order ? (
                <div key={order._id} className="flex flex-wrap items-center gap-3 rounded-2xl border p-3">
                  <div>
                    <p className="font-medium">{t('Checkout awaiting reconciliation','চেকআউটের হিসাব মিলিয়ে দেখা বাকি')}</p>
                    <p className="text-xs text-muted-foreground">{order._id} · {formatDhakaDate(order.createdAt ?? '',locale)}</p>
                  </div>
                  <Badge className="ml-auto" variant="outline">{t('Held for review','পর্যালোচনার জন্য স্থগিত')}</Badge>
                </div>
              ) : (
                <div
                  key={order._id}
                  className="flex flex-wrap items-center gap-4 p-3 border border-[#1a3d1a]/[0.06] rounded-2xl hover:border-[#1a3d1a]/[0.12] hover:bg-[#F7FFF8] transition-colors"
                >
                  <div className="min-w-[140px]">
                    <p className="font-medium text-[#1a3d1a]">{order.orderNumber}</p>
                    <p className="text-xs text-[#1a3d1a]/45">{formatDhakaDate(order.createdAt,locale)}</p>
                  </div>
                  <div className="text-sm text-[#1a3d1a]/70">{order.shippingName}</div>
                  <div className="text-sm text-[#1a3d1a]/50">{order.shippingPhone}</div>
                  <div className="font-semibold text-[#1a3d1a]">{formatBdt(order.total,locale)}</div>
                  <Badge className={PAYMENT_STATUS_BADGE_CLASSES[order.paymentStatus]}>{accountState(order.paymentStatus,locale)}</Badge>
                  {inventory === 'Checkout recovery'
                    ? <Badge variant="outline">{t('Checkout','চেকআউট')} {accountState(order.checkoutState ?? '',locale)}</Badge>
                    : <Badge className={ORDER_STATUS_BADGE_CLASSES[order.orderStatus]}>{accountState(order.orderStatus,locale)}</Badge>}
                  {order.stockRestorationStatus && <Badge variant="outline">
                    {order.stockRestorationIssue ? t('Stock unresolved','মজুত ফেরত অমীমাংসিত') :
                      t('Stock restoration','মজুত ফেরত')+' '+accountState(order.stockRestorationStatus,locale)}
                  </Badge>}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto rounded-full text-[#1a3d1a]/70 hover:text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                    onClick={() => setSelectedOrder(order)}
                  >
                    {t('View','দেখুন')}
                  </Button>
                </div>
              ))}
            </div>
            {data && <ListPager page={data.page} pages={data.totalPages} onPage={setPage} bengali={locale==='bn-BD'} />}
          </>
        ) : (
          <EmptyState message={t('No orders found.','কোনো অর্ডার পাওয়া যায়নি।')} icon={ShoppingCart} />
        )}
      </SectionCard>

      <ShopOrderDetailDialog order={selectedOrder} onClose={() => setSelectedOrder(null)} />
    </div>
  );
};

export default AdminShopOrders;
