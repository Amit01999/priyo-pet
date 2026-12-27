import { useText, useLocale } from '@/workspace/ui';
import { accountState } from '@/pages/account/AccountLocale';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, User, Users } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import EmptyState from '@/components/admin/EmptyState';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import ListPager from '@/components/ListPager';
import { formatBdt, formatDhakaDate } from '@/lib/commercialFormat';

const AdminCustomers = () => {
  const t = useText(), locale = useLocale();
  const { privateKey } = useAdminAuth();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [orderPage, setOrderPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: privateKey('admin-shop-customers', search, page),
    queryFn: () => adminShopApi.listCustomersAdmin({ search: search || undefined, page, limit: 20 }),
  });

  const { data: profile, isLoading: profileLoading, isError: profileError, refetch: reloadProfile } = useQuery({
    queryKey: privateKey('admin-shop-customer', selectedId, orderPage),
    queryFn: () => adminShopApi.getCustomerAdmin(selectedId as string, orderPage),
    enabled: Boolean(selectedId),
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('Customers','গ্রাহক')} description={t('View customer profiles and order history','গ্রাহকের তথ্য ও অর্ডারের ইতিহাস দেখুন')} />

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#1a3d1a]/40" />
        <Input
          placeholder={t('Search customers...','গ্রাহক খুঁজুন…')}
          className="pl-9 h-10 rounded-xl border-[#1a3d1a]/15"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
      </div>

      <SectionCard>
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-[#1a3d1a]" />
          </div>
        ) : isError ? <p role="alert">{t("Could not load customers.","গ্রাহকের তালিকা পাওয়া যায়নি।")} <Button variant="link" onClick={() => void refetch()}>{t('Retry','আবার চেষ্টা করুন')}</Button></p>
          : data && data.data.length > 0 ? (
          <div className="space-y-2">
            {data.data.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center gap-3 p-3 border border-[#1a3d1a]/[0.06] rounded-2xl hover:border-[#1a3d1a]/[0.12] hover:bg-[#F7FFF8] transition-colors"
              >
                <div className="w-9 h-9 rounded-full bg-[#EAF7EA] flex items-center justify-center flex-shrink-0">
                  <User className="w-4 h-4 text-[#1a3d1a]" />
                </div>
                <div className="flex-1 min-w-[8rem]">
                  <p className="font-medium text-[#1a3d1a] truncate">{c.name}</p>
                  <p className="text-xs text-[#1a3d1a]/50">{c.email}</p>
                </div>
                <p className="text-sm text-[#1a3d1a]/50">{c.phone}</p>
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-[#1a3d1a]/70 hover:text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                  onClick={() => { setSelectedId(c.id); setOrderPage(1); }}
                >
                  {t('View','দেখুন')}
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState message={t('No customers found.','কোনো গ্রাহক পাওয়া যায়নি।')} icon={Users} />
        )}
        {data && <ListPager page={data.page} pages={data.totalPages} onPage={setPage} bengali={locale==='bn-BD'} />}
      </SectionCard>

      <Dialog open={Boolean(selectedId)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-poppins text-[#1a3d1a]">{profile?.customer.name ?? t('Customer profile','গ্রাহকের তথ্য')}</DialogTitle>
            <DialogDescription>{profile?.customer.email ?? t('Profile and order history','গ্রাহকের তথ্য ও অর্ডারের ইতিহাস')}</DialogDescription>
          </DialogHeader>
          {profileLoading && <p role="status">{t('Loading customer profile…','গ্রাহকের তথ্য লোড হচ্ছে…')}</p>}
          {profileError && <p role="alert">{t("Could not load the profile.","গ্রাহকের তথ্য পাওয়া যায়নি।")} <Button variant="link" onClick={() => void reloadProfile()}>{t('Retry','আবার চেষ্টা করুন')}</Button></p>}
          {profile && (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div><dt>{t('Phone','ফোন')}</dt><dd>{profile.customer.phone || '—'}</dd></div>
                <div><dt>{t('Account','অ্যাকাউন্ট')}</dt><dd>{profile.customer.isActive ? t('Active','সক্রিয়') : t('Inactive','নিষ্ক্রিয়')}</dd></div>
                <div><dt>{t('Address','ঠিকানা')}</dt><dd>{profile.customer.address || '—'}</dd></div>
                <div><dt>{t('District','জেলা')}</dt><dd>{profile.customer.district || '—'}</dd></div>
              </dl>
              <div className="grid grid-cols-2 gap-3">
                <div className="border border-[#1a3d1a]/[0.06] rounded-2xl p-3 text-center">
                  <div className="font-bold text-xl text-[#1a3d1a]">{profile.stats.totalOrders.toLocaleString(locale)}</div>
                  <div className="text-xs text-[#1a3d1a]/50">{t('Total Orders','মোট অর্ডার')}</div>
                </div>
                <div className="border border-[#1a3d1a]/[0.06] rounded-2xl p-3 text-center">
                  <div className="font-bold text-xl text-[#1a3d1a]">{formatBdt(profile.stats.totalSpent,locale)}</div>
                  <div className="text-xs text-[#1a3d1a]/50">{t('Verified payments','যাচাইকৃত পেমেন্ট')}</div>
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-sm text-[#1a3d1a]/70 mb-2">{t('Order history','অর্ডারের ইতিহাস')}</h3>
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {profile.recentOrders.map((o) => (
                    <div key={o._id} className="flex justify-between gap-2 text-sm border-b border-[#1a3d1a]/[0.06] pb-1.5">
                      <span>{o.orderNumber}<small className="block">{formatDhakaDate(o.createdAt,locale)}</small></span>
                      <span className="text-[#1a3d1a]/70">{accountState(o.orderStatus,locale)}<small className="block">{accountState(o.paymentStatus,locale)}</small></span>
                      <span className="font-medium">{formatBdt(o.total,locale)}</span>
                    </div>
                  ))}
                </div>
                {profile.recentOrders.length === 0 && <p className="text-sm">{t('No orders on this page.','এই পাতায় কোনো অর্ডার নেই।')}</p>}
                <ListPager page={profile.orderPage} pages={profile.orderPages} onPage={setOrderPage} bengali={locale==='bn-BD'} />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminCustomers;
