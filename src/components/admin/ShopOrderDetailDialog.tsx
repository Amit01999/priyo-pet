import { formatBdt, formatDhakaDateTime } from '@/lib/commercialFormat';
import { useText, useLocale } from '@/workspace/ui';
import { accountState } from '@/pages/account/AccountLocale';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Loader2 } from 'lucide-react';
import type { Order, OrderStatus } from '@/lib/api/types';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { api, getApiErrorCode, getApiErrorMessage } from '@/lib/api/client';
import { postgresWorkspace } from '@/lib/api/publicClient';
import WebOrderReturns from '@/components/shop/WebOrderReturns';
import { ORDER_STATUS_BADGE_CLASSES, PAYMENT_STATUS_BADGE_CLASSES } from './statusStyles';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { refreshCatalog } from '@/lib/shopQueries';
import { canDownloadInvoice, canRejectOrderPayment, canVerifyOrderPayment, orderStatusActions } from '../../../server/src/domain/paymentWorkflow';

interface ShopOrderDetailDialogProps {
  order: Order | null;
  onClose: () => void;
}

const ShopOrderDetailDialog = ({ order, onClose }: ShopOrderDetailDialogProps) => {
  const t = useText(), locale = useLocale();
  const { privateKey } = useAdminAuth();
  const [showRejectReason, setShowRejectReason] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [downloading, setDownloading] = useState(false);
  const queryClient = useQueryClient();
  const { data: review } = useQuery({
    queryKey: privateKey('admin-shop-order', order?._id),
    queryFn: () => adminShopApi.getOrderAdmin(order!._id),
    enabled: !!order && order.paymentStatus === 'Pending Verification' &&
      (!order.checkoutState || order.checkoutState === 'Completed' || order.checkoutState === 'Committed'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-orders') });
    queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-order', order?._id) });
    queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-dashboard-stats') });
    queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-products') });
    refreshCatalog(queryClient);
  };

  const reportWorkflowError = (error: unknown, fallback: string) => {
    toast.error(getApiErrorMessage(error, fallback));
    if (['WORKFLOW_CONFLICT', 'PAYMENT_ALREADY_RESOLVED'].includes(getApiErrorCode(error) ?? '')) {
      invalidate();
      onClose();
    }
  };

  const statusMutation = useMutation({
    mutationKey: privateKey('statusMutation'),
    mutationFn: (status: OrderStatus) => adminShopApi.updateOrderStatus(order!._id, status),
    onSuccess: (updated) => {
      if (updated.stockRestorationStatus === 'Pending') toast.warning(updated.stockRestorationIssue ?? t('Order cancelled. Stock restoration still needs attention.','অর্ডার বাতিল হয়েছে। মজুত ফেরতের কাজ বাকি।'));
      else toast.success(updated.orderStatus === 'Cancelled' ? t('Order cancelled and stock restored','অর্ডার বাতিল হয়েছে ও মজুত ফেরত দেওয়া হয়েছে') : t('Order status updated','অর্ডারের অবস্থা হালনাগাদ হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => reportWorkflowError(err, t('Could not update status','অবস্থা বদলানো যায়নি')),
  });

  const recoveryMutation = useMutation({
    mutationKey: privateKey('recoverCheckout'),
    mutationFn: () => adminShopApi.recoverCheckout(order!._id),
    onSuccess: () => {
      toast.success(t('Checkout recovered','চেকআউট পুনরুদ্ধার হয়েছে'));
      invalidate();
      onClose();
    },
    onError: err => {
      toast.error(getApiErrorMessage(err, t('Checkout recovery could not finish','চেকআউট পুনরুদ্ধার শেষ করা যায়নি')));
      invalidate();
      onClose();
    },
  });

  const verifyMutation = useMutation({
    mutationKey: privateKey('verifyMutation'),
    mutationFn: () => adminShopApi.verifyOrderPayment(order!._id),
    onSuccess: () => {
      toast.success(t('Payment verified — order approved','পেমেন্ট যাচাই ও অর্ডার অনুমোদন হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => reportWorkflowError(err, t('Could not verify payment','পেমেন্ট যাচাই করা যায়নি')),
  });

  const rejectMutation = useMutation({
    mutationKey: privateKey('rejectMutation'),
    mutationFn: () => adminShopApi.rejectOrderPayment(order!._id, rejectReason || undefined),
    onSuccess: (updated) => {
      if (updated.stockRestorationStatus === 'Pending') toast.warning(t('Payment rejected. Order cancelled, stock restoration pending.','পেমেন্ট প্রত্যাখ্যান ও অর্ডার বাতিল হয়েছে। মজুত ফেরত বাকি।'));
      else toast.success(t('Payment rejected — order cancelled','পেমেন্ট প্রত্যাখ্যান ও অর্ডার বাতিল হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => reportWorkflowError(err, t('Could not reject payment','পেমেন্ট প্রত্যাখ্যান করা যায়নি')),
  });

  const handleDownloadInvoice = async () => {
    if (!order) return;
    setDownloading(true);
    try {
      const blob = await adminShopApi.fetchOrderInvoicePdf(order._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoice-${order.orderNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Could not download invoice','চালান ডাউনলোড করা যায়নি')));
    } finally {
      setDownloading(false);
    }
  };

  if (!order) return null;

  const checkoutPending = order.checkoutState && order.checkoutState !== 'Completed';
  const unpublished = checkoutPending && order.checkoutState !== 'Committed';
  const availableTransitions = unpublished ? [] : orderStatusActions(order);
  const canVerify = !unpublished && canVerifyOrderPayment(order);
  const canReject = !unpublished && canRejectOrderPayment(order);
  const changing = statusMutation.isPending || verifyMutation.isPending || rejectMutation.isPending || recoveryMutation.isPending;

  return (
    <Dialog open={Boolean(order)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto rounded-[24px] border-[#1a3d1a]/[0.06]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-poppins text-[#1a3d1a]">
            {order.orderNumber}
            {unpublished ? <Badge variant="outline">{t("Checkout","চেকআউট")} {accountState(order.checkoutState??"",locale)}</Badge>
              : <Badge className={ORDER_STATUS_BADGE_CLASSES[order.orderStatus]}>{accountState(order.orderStatus,locale)}</Badge>}
          </DialogTitle>
          <DialogDescription>{t('Full order details','অর্ডারের বিবরণ')}</DialogDescription>
        </DialogHeader>

        {order.stockRestorationStatus && <p className="text-sm" role="status">
          {t("Stock restoration","মজুত ফেরত")} {accountState(order.stockRestorationStatus,locale)}{order.stockRestorationIssue && ` — ${order.stockRestorationIssue}`}
        </p>}
        {order.checkoutFailure && <p className="text-sm text-destructive">{order.checkoutFailure}</p>}

        <div className="space-y-2 text-sm bg-[#F7FFF8] rounded-2xl p-4 border border-[#1a3d1a]/[0.05]">
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
            <span className="font-semibold text-[#1a3d1a]/50 sm:w-40 flex-shrink-0">{t('Shipping Name','প্রাপকের নাম')}</span>
            <span className="text-[#1a3d1a]">{order.shippingName}</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
            <span className="font-semibold text-[#1a3d1a]/50 sm:w-40 flex-shrink-0">{t('Phone','ফোন')}</span>
            <span className="text-[#1a3d1a]">{order.shippingPhone}</span>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
            <span className="font-semibold text-[#1a3d1a]/50 sm:w-40 flex-shrink-0">{t('Address','ঠিকানা')}</span>
            <span className="text-[#1a3d1a]">
              {order.shippingAddress}, {order.shippingDistrict}
            </span>
          </div>
          {order.notes && (
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
              <span className="font-semibold text-[#1a3d1a]/50 sm:w-40 flex-shrink-0">{t('Notes','নোট')}</span>
              <span className="text-[#1a3d1a]">{order.notes}</span>
            </div>
          )}
        </div>

        <div className="border border-[#1a3d1a]/[0.06] rounded-2xl p-4 space-y-2">
          <span className="text-sm font-semibold text-[#1a3d1a]/70">{t('Items','পণ্য')}</span>
          {order.items.map((item, i) => (
            <div key={i} className="flex items-center gap-3 text-sm">
              <img
                src={item.image || '/placeholder.svg'}
                alt={item.name}
                className="w-10 h-10 rounded-lg object-cover border border-[#1a3d1a]/[0.06]"
              />
              <span className="flex-1 text-[#1a3d1a]">
                {item.name}
                {item.variantLabel ? ` (${item.variantLabel})` : ''} × {item.quantity}
              </span>
              <span className="font-semibold text-[#1a3d1a]">{formatBdt(item.lineTotal,locale)}</span>
            </div>
          ))}
          <div className="text-sm text-right pt-2 border-t border-[#1a3d1a]/[0.06] text-[#1a3d1a]/70">
            <div>{t('Subtotal','উপমোট')} · {formatBdt(order.subtotal,locale)}</div>
            <div>{t('Delivery','ডেলিভারি')} · {formatBdt(order.deliveryCharge,locale)}</div>
            <div className="font-semibold text-[#1a3d1a]">{t('Total','মোট')} · {formatBdt(order.total,locale)}</div>
          </div>
        </div>

        <div className="border border-[#1a3d1a]/[0.06] rounded-2xl p-4 space-y-2 bg-white">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[#1a3d1a]/70">{t('Payment Information','পেমেন্টের তথ্য')}</span>
            <Badge className={PAYMENT_STATUS_BADGE_CLASSES[order.paymentStatus]}>{accountState(order.paymentStatus,locale)}</Badge>
          </div>
          <div className="text-sm text-[#1a3d1a]">{t("Reference","রেফারেন্স")} · {order.paymentReference}</div>
          {review?.paymentReferenceNeedsReview && (
            <p role="status" className="text-sm text-destructive">{t('This reference also appears on another payment claim. Check the bKash statement before verifying.','অন্য একটি পেমেন্টেও এই রেফারেন্স আছে। যাচাইয়ের আগে বিকাশের বিবরণী দেখুন।')}</p>
          )}
          {order.verifiedAt && (
            <div className="text-sm text-[#1a3d1a]">{t("Resolved At","সিদ্ধান্তের সময়")} · {formatDhakaDateTime(order.verifiedAt,locale)}</div>
          )}
          {order.paymentRejectionReason && (
            <div className="text-sm text-destructive">{t("Rejection Reason","প্রত্যাখ্যানের কারণ")} · {order.paymentRejectionReason}</div>
          )}

          {(canVerify || canReject) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {canVerify && <Button
                size="sm"
                className="bg-[#1a3d1a] hover:bg-[#2a5a2a] rounded-full"
                disabled={changing}
                onClick={() => verifyMutation.mutate()}
              >
                {verifyMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {t('Verify Payment','পেমেন্ট যাচাই করুন')}
              </Button>}
              {canReject && <Button
                size="sm"
                variant="destructive"
                className="rounded-full"
                disabled={changing}
                onClick={() => setShowRejectReason((v) => !v)}
              >
                {t('Reject Payment','পেমেন্ট প্রত্যাখ্যান করুন')}
              </Button>}
            </div>
          )}

          {canReject && showRejectReason && (
            <div className="pt-1 space-y-2">
              <Textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t('Reason for rejection (optional)','প্রত্যাখ্যানের কারণ (ঐচ্ছিক)')}
                disabled={changing}
                className="min-h-[60px] bg-white rounded-xl border-[#1a3d1a]/15"
              />
              <Button
                size="sm"
                variant="destructive"
                className="rounded-full"
                disabled={changing}
                onClick={() => rejectMutation.mutate()}
              >
                {rejectMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {t('Confirm Rejection','প্রত্যাখ্যান নিশ্চিত করুন')}
              </Button>
            </div>
          )}

          {!unpublished && canDownloadInvoice(order) && (
            <div className="pt-1">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full border-[#1a3d1a]/15 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                disabled={downloading || changing}
                onClick={handleDownloadInvoice}
              >
                {downloading && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {t('Download Invoice PDF','চালানের PDF ডাউনলোড করুন')}
              </Button>
            </div>
          )}
        </div>

        {postgresWorkspace&&['Delivered','Cancelled'].includes(order.orderStatus)&&
          <WebOrderReturns key={order._id} path={'/admin/shop/orders/'+order._id+'/returns'} client={api} cacheKey={privateKey('shop-returns',order._id)}/>}
        <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-start">
          {checkoutPending && order.checkoutState !== 'Aborted' && (
            <Button variant="outline" size="sm" className="rounded-full" disabled={changing}
              onClick={() => recoveryMutation.mutate()}>
              {t('Retry checkout recovery','আবার চেকআউট পুনরুদ্ধার করুন')}
            </Button>
          )}
          {order.orderStatus === 'Cancelled' && order.stockRestorationStatus === 'Pending' && (
            <Button variant="outline" size="sm" className="rounded-full" disabled={changing}
              onClick={() => statusMutation.mutate('Cancelled')}>
              {t('Retry stock restoration','আবার মজুত ফেরত দিন')}
            </Button>
          )}
          {availableTransitions.map((status) => (
            <Button
              key={status}
              size="sm"
              disabled={changing}
              variant={status === 'Cancelled' ? 'destructive' : 'default'}
              className={`rounded-full ${status !== 'Cancelled' ? 'bg-[#1a3d1a] hover:bg-[#2a5a2a]' : ''}`}
              onClick={() => statusMutation.mutate(status)}
            >
              {t("Mark as","অবস্থা বদলান")} {accountState(status,locale)}
            </Button>
          ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ShopOrderDetailDialog;
