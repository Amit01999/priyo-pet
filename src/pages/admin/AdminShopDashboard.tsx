import { useQuery } from '@tanstack/react-query';
import { Loader2, Package, ShoppingCart, Clock3, ShieldCheck, ShieldX, Wallet, AlertTriangle, Users } from 'lucide-react';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import StatCard from '@/components/admin/StatCard';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { formatBdt } from '@/lib/commercialFormat';
import {accountState} from '@/pages/account/AccountLocale';
import {useLocale,useText} from '@/workspace/ui';

const AdminShopDashboard = () => {
  const locale=useLocale(),t=useText();
  const countForDisplay=new Intl.NumberFormat(locale);
  const { privateKey } = useAdminAuth();
  const { data, isLoading } = useQuery({
    queryKey: privateKey('admin-shop-dashboard-stats'),
    queryFn: adminShopApi.fetchShopDashboardStats,
    refetchInterval: 30000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }

  if (!data) return <p role="alert">{t('Could not load the shop dashboard.','দোকানের ড্যাশবোর্ড লোড করা যায়নি।')}</p>;

  return (
    <div className="space-y-6">
      <PageHeader title={t('Shop Dashboard','দোকানের ড্যাশবোর্ড')} description={t('Store performance at a glance','দোকানের কার্যক্রমের সারসংক্ষেপ')} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label={t('Total Products','মোট পণ্য')} value={countForDisplay.format(data.totalProducts)} icon={Package} accent="primary" />
        <StatCard label={t('Total Orders','মোট অর্ডার')} value={countForDisplay.format(data.totalOrders)} icon={ShoppingCart} accent="secondary" />
        <StatCard label={t('Pending Verification','যাচাইয়ের অপেক্ষায়')} value={countForDisplay.format(data.byPaymentStatus['Pending Verification']??0)}
          icon={Wallet} accent="secondary" />
        <StatCard label={t('Verified Payments','যাচাইকৃত পরিশোধ')} value={countForDisplay.format(data.byPaymentStatus.Verified??0)} icon={ShieldCheck} accent="accent" />
        <StatCard label={t('Rejected Payments','প্রত্যাখ্যাত পরিশোধ')} value={countForDisplay.format(data.byPaymentStatus.Rejected??0)} icon={ShieldX} accent="destructive" />
        <StatCard label={t('Verified Payments Total','মোট যাচাইকৃত পরিশোধ')} value={formatBdt(data.revenue,locale)} icon={Wallet} accent="primary" />
        <StatCard label={t('Low Stock Products','কম মজুতের পণ্য')} value={countForDisplay.format(data.lowStockProducts)} icon={AlertTriangle} accent="destructive" />
        <StatCard label={t('New Customers (30 days)','গত ৩০ দিনে নতুন ক্রেতা')} value={countForDisplay.format(data.newCustomers)} icon={Users} accent="accent" />
      </div>

      <SectionCard title={t('Orders by Status','অবস্থা অনুযায়ী অর্ডার')}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {Object.entries(data.byOrderStatus).map(([status, count]) => (
            <div
              key={status}
              className="border border-[#1a3d1a]/[0.06] rounded-2xl p-4 text-center hover:border-[#1a3d1a]/[0.12] transition-colors"
            >
              <div className="font-bold text-xl text-[#1a3d1a]">{countForDisplay.format(count)}</div>
              <div className="text-xs text-[#1a3d1a]/50 flex items-center justify-center gap-1 mt-1">
                <Clock3 className="w-3 h-3" /> {accountState(status,locale)}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
};

export default AdminShopDashboard;
