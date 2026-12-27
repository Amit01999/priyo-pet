import { useQuery } from '@tanstack/react-query';
import {useState} from 'react';
import {toast} from 'sonner';
import { Loader2, ShoppingBag, Clock3, CheckCircle2, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import * as shopApi from '@/lib/api/shop.api';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { formatBdt,formatDhakaDate } from '@/lib/commercialFormat';
import { accountState,useAccountLocale } from './AccountLocale';
import {canDownloadInvoice} from '../../../server/src/domain/paymentWorkflow';

const ACCENT_STYLES = {
  primary: 'bg-[#EAF7EA] text-[#1a3d1a]',
  secondary: 'bg-[#FFF4E8] text-[#B5580A]',
  accent: 'bg-sky-50 text-sky-700',
  destructive: 'bg-red-50 text-red-600',
} as const;

const StatTile = ({
  label,
  value,
  icon: Icon,
  accent,
}: {
  label: string;
  value: string | number;
  icon: typeof ShoppingBag;
  accent: keyof typeof ACCENT_STYLES;
}) => (
  <div className="group bg-white rounded-[20px] border border-[#1a3d1a]/[0.06] shadow-[0_2px_14px_-6px_rgba(26,61,26,0.12)] hover:shadow-[0_10px_28px_-10px_rgba(26,61,26,0.22)] hover:-translate-y-0.5 transition-all duration-300 p-5 flex items-center gap-4">
    <div
      className={`w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0 transition-transform duration-300 group-hover:scale-105 ${ACCENT_STYLES[accent]}`}
    >
      <Icon className="w-5 h-5" />
    </div>
    <div className="min-w-0">
      <div className="font-serif-display text-xl text-[#1a3d1a] leading-tight">{value}</div>
      <div className="text-xs text-[#1a3d1a]/70">{label}</div>
    </div>
  </div>
);

const AccountOverview = () => {
  const [downloading,setDownloading]=useState('');
  const { customer, privateKey } = useCustomerAuth();
  const {locale,t}=useAccountLocale();
  const { data, isLoading,refetch } = useQuery({
    queryKey: privateKey('my-orders', 'overview'),
    queryFn: shopApi.getMyOrderSummary,
  });
  const recent=useQuery({
    queryKey:privateKey('my-orders','recent'),
    queryFn:()=>shopApi.listMyOrders({page:1,limit:3}),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }

  if (!data) return <div className="py-10 text-center">
    <p role="alert">{t('Could not load the account summary.','অ্যাকাউন্টের তথ্য লোড করা যায়নি।')}</p>
    <button type="button" className="mt-2 underline" onClick={()=>{void refetch();}}>{t('Retry','আবার চেষ্টা করুন')}</button>
  </div>;
  const { totalOrders, pendingOrders, completedOrders, totalSpent } = data;
  const number=new Intl.NumberFormat(locale);

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-br from-[#1a3d1a] to-[#2a5a2a] rounded-[24px] p-6 md:p-8 relative overflow-hidden">
        <div className="absolute -top-10 -right-10 w-40 h-40 bg-[#E86A10]/20 rounded-full blur-3xl" />
        <h1 className="relative font-serif-display text-2xl md:text-3xl text-white">{t('Welcome','স্বাগতম')}, {customer?.name}</h1>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile label={t('All orders','মোট অর্ডার')} value={number.format(totalOrders)} icon={ShoppingBag} accent="primary" />
        <StatTile label={t('Pending orders','অপেক্ষমাণ অর্ডার')} value={number.format(pendingOrders)} icon={Clock3} accent="secondary" />
        <StatTile label={t('Completed orders','সম্পন্ন অর্ডার')} value={number.format(completedOrders)} icon={CheckCircle2} accent="accent" />
        <StatTile label={t('Verified payments','যাচাইকৃত পেমেন্ট')} value={formatBdt(totalSpent,locale)} icon={Wallet} accent="primary" />
      </div>
      <section className="rounded-xl border border-[#1a3d1a]/10 bg-white p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-[#1a3d1a]">{t('Recent orders','সাম্প্রতিক অর্ডার')}</h2>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" asChild><Link to="/shop">{t('Browse the shop','দোকান দেখুন')}</Link></Button>
            <Button size="sm" variant="outline" asChild><Link to="/account/orders">{t('All orders','সব অর্ডার')}</Link></Button>
          </div>
        </div>
        {recent.isLoading&&<p role="status">{t('Loading recent orders…','সাম্প্রতিক অর্ডার লোড হচ্ছে…')}</p>}
        {recent.isError&&<p role="alert">{t('Could not load recent orders.','সাম্প্রতিক অর্ডার লোড করা যায়নি।')}</p>}
        {recent.data?.data.length===0&&<p className="text-sm text-muted-foreground">{t('No orders yet.','এখনো কোনো অর্ডার নেই।')}</p>}
        {!!recent.data?.data.length&&<ul className="grid gap-3 xl:grid-cols-2">
          {recent.data.data.map(order=><li key={order._id} className="grid min-w-0 gap-2 rounded-xl border p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
            <Link className="font-semibold underline-offset-2 hover:underline" to={'/account/orders/'+order._id}>
              {order.orderNumber}<span className="block text-xs font-normal text-muted-foreground">{formatDhakaDate(order.createdAt,locale)}</span>
            </Link>
              <span className="whitespace-nowrap font-semibold tabular-nums">{formatBdt(order.total,locale)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-md bg-[#e8f5f0] px-2 py-1">{accountState(order.orderStatus,locale)}</span>
              <span className="rounded-md border px-2 py-1">{accountState(order.paymentStatus,locale)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" asChild><Link to={'/account/orders/'+order._id}>
                {t('Track order and view returns','অর্ডার ও ফেরতের অবস্থা দেখুন')}</Link></Button>
              {canDownloadInvoice(order)&&<Button size="sm" variant="outline" disabled={Boolean(downloading)} onClick={async ()=>{
                setDownloading(order._id);
                try {
                  const documentUrl=URL.createObjectURL(await shopApi.fetchMyInvoicePdf(order._id));
                  const file=document.createElement('a');
                  file.href=documentUrl;file.download='invoice-'+order.orderNumber+'.pdf';file.click();
                  window.setTimeout(()=>URL.revokeObjectURL(documentUrl),1000);
                } catch {toast.error(t('Could not download the invoice.','ইনভয়েস ডাউনলোড করা যায়নি।'));}
                finally {setDownloading('');}
              }}>{t('Invoice PDF','ইনভয়েস পিডিএফ')}</Button>}
            </div>
          </li>)}
        </ul>}
      </section>
    </div>
  );
};

export default AccountOverview;
