import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Eye, Download, XCircle, PackageOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import * as shopApi from '@/lib/api/shop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { PAYMENT_STATUS_BADGE_CLASSES, ORDER_STATUS_BADGE_CLASSES } from '@/lib/orderStatusBadges';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { refreshCustomerOrders } from '@/lib/shopQueries';
import ListPager from '@/components/ListPager';
import { formatBdt, formatDhakaDate } from '@/lib/commercialFormat';
import { canCustomerCancelOrder, canDownloadInvoice } from '../../../server/src/domain/paymentWorkflow';
import { accountState,useAccountLocale } from './AccountLocale';

const AccountOrders = () => {
  const { privateKey } = useCustomerAuth();
  const {locale,t}=useAccountLocale();
  const queryClient = useQueryClient();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const { data, isLoading,refetch } = useQuery({
    queryKey: privateKey('my-orders', page),
    queryFn: () => shopApi.listMyOrders({ limit: 20, page }),
  });

  const cancelMutation = useMutation({
    mutationKey: privateKey('cancelMutation'),
    mutationFn: (id: string) => shopApi.cancelMyOrder(id),
    onSuccess: (_order, id) => {
      toast.success(t('Order cancelled','অর্ডার বাতিল করা হয়েছে'));
      refreshCustomerOrders(queryClient, privateKey, id);
    },
    onError: (err) => toast.error(t(getApiErrorMessage(err,'Could not cancel order'),'অর্ডার বাতিল করা যায়নি')),
  });

  const handleDownloadInvoice = async (id: string, orderNumber: string) => {
    setDownloadingId(id);
    try {
      const blob = await shopApi.fetchMyInvoicePdf(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoice-${orderNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(t(getApiErrorMessage(err,'Could not download the invoice'),'ইনভয়েস ডাউনলোড করা যায়নি'));
    } finally {
      setDownloadingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }

  if (!data) return <div className="py-10 text-center">
    <p role="alert">{t('Could not load orders.','অর্ডার তালিকা লোড করা যায়নি।')}</p>
    <Button variant="outline" className="mt-2" onClick={()=>{void refetch();}}>{t('Retry','আবার চেষ্টা করুন')}</Button>
  </div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif-display text-2xl text-[#1a3d1a]">{t('My orders','আমার অর্ডার')}</h1>
      </div>

      {data.data.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 bg-white rounded-[20px] border border-[#1a3d1a]/[0.06]">
          <div className="w-12 h-12 rounded-full bg-[#EFFDF0] flex items-center justify-center">
            <PackageOpen className="w-5 h-5 text-[#1a3d1a]/40" />
          </div>
          <p className="text-[#1a3d1a]/70 text-sm">{t('No orders yet.','এখনো কোনো অর্ডার নেই।')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {data.data.map((order) => (
            <div
              key={order._id}
              className="bg-white rounded-[20px] border border-[#1a3d1a]/[0.06] shadow-[0_2px_14px_-6px_rgba(26,61,26,0.1)] hover:border-[#1a3d1a]/[0.12] transition-colors p-5 flex flex-wrap items-center gap-4 justify-between"
            >
              <div>
                <div className="font-serif-display text-[#1a3d1a]">{order.orderNumber}</div>
                <div className="text-xs text-[#1a3d1a]/60">{formatDhakaDate(order.createdAt,locale)}</div>
              </div>
              <div className="text-sm text-[#1a3d1a]/60">{order.items.length.toLocaleString(locale)} {t('line items','টি পণ্য')}</div>
              <div className="font-semibold text-[#E86A10]">{formatBdt(order.total,locale)}</div>
              <Badge className={PAYMENT_STATUS_BADGE_CLASSES[order.paymentStatus]}>{accountState(order.paymentStatus,locale)}</Badge>
              <Badge className={ORDER_STATUS_BADGE_CLASSES[order.orderStatus]}>
                {accountState(order.orderStatus,locale)}
              </Badge>
              <div className="flex gap-2 ml-auto">
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="rounded-full border-[#1a3d1a]/20 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                >
                  <Link to={`/account/orders/${order._id}`}>
                    <Eye className="w-3.5 h-3.5 mr-1.5" /> {t('View details','বিস্তারিত')}
                  </Link>
                </Button>
                {canDownloadInvoice(order) && (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={t('Download invoice','ইনভয়েস ডাউনলোড করুন')}
                    disabled={downloadingId === order._id}
                    onClick={() => handleDownloadInvoice(order._id, order.orderNumber)}
                    className="rounded-full border-[#1a3d1a]/20 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                  >
                    {downloadingId === order._id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                  </Button>
                )}
                {canCustomerCancelOrder(order) && (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="rounded-full"
                    disabled={cancelMutation.isPending}
                    onClick={() => {if(window.confirm(t('Cancel this order?','অর্ডারটি বাতিল করবেন?')))cancelMutation.mutate(order._id);}}
                  >
                    <XCircle className="w-3.5 h-3.5 mr-1.5" /> {t('Cancel','বাতিল করুন')}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ListPager page={data.page} pages={data.totalPages} onPage={setPage} bengali={locale==='bn-BD'} />
    </div>
  );
};

export default AccountOrders;
