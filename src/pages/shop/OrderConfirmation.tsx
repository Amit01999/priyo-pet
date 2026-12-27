import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, CheckCircle2, ClipboardList, CircleAlert } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import * as shopApi from '@/lib/api/shop.api';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { getOrderConfirmationMessage } from '@/lib/paymentMessages';
import { Badge } from '@/components/ui/badge';
import { ORDER_STATUS_BADGE_CLASSES, PAYMENT_STATUS_BADGE_CLASSES } from '@/lib/orderStatusBadges';
import { accountState,useCommerceLocale } from '@/pages/account/AccountLocale';

const OrderConfirmation = () => {
  const {locale,t}=useCommerceLocale();
  const { privateKey } = useCustomerAuth();
  const { id = '' } = useParams<{ id: string }>();

  const { data: order, isLoading } = useQuery({
    queryKey: privateKey('my-order', id),
    queryFn: () => shopApi.getMyOrder(id),
    enabled: Boolean(id),
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EFFDF0]">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }
  if (!order) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#EFFDF0]" role="alert">
        <p>{t('Could not load the order.','অর্ডারের তথ্য লোড করা যায়নি।')}</p>
        <Link to="/account/orders" className="underline">{t('My orders','আমার অর্ডারসমূহ')}</Link>
      </div>
    );
  }

  const message = getOrderConfirmationMessage(order,locale);
  const cancelled = order.orderStatus === 'Cancelled' || order.paymentStatus === 'Rejected';
  const StatusIcon = cancelled ? CircleAlert : order.paymentStatus === 'Verified' ? CheckCircle2 : ClipboardList;

  return (
    <div lang={locale} className="min-h-screen bg-[#EFFDF0] font-hero-inter">
      <Header />

      <section className="pt-32 pb-16 px-4">
        <div className="container mx-auto max-w-xl">
          <div className="bg-white rounded-[32px] border border-[#1a3d1a]/[0.06] shadow-[0_30px_80px_-20px_rgba(26,61,26,0.3)] p-10 md:p-12 text-center animate-hero-scale-in">
            <div className="mx-auto w-16 h-16 rounded-full bg-[#EFFDF0] flex items-center justify-center mb-6 shadow-sm">
              <StatusIcon className="w-9 h-9 text-[#1a3d1a]" />
            </div>
            <h1 className="font-serif-display text-2xl md:text-3xl text-[#1a3d1a] mb-3">{message.title}</h1>
            <p className="text-[#1a3d1a]/60 mb-7 leading-relaxed">
              {message.body}
            </p>

            {order && (
              <div className="inline-flex items-center gap-2 bg-[#1a3d1a] text-white rounded-full px-6 py-3 font-semibold shadow-md mb-6">
                {t('Order number','অর্ডার নম্বর')} {order.orderNumber}
              </div>
            )}

            <div className="flex justify-center flex-wrap gap-3 bg-[#F7FFF8] border border-[#1a3d1a]/[0.08] rounded-[16px] p-4 mb-7">
              <Badge className={ORDER_STATUS_BADGE_CLASSES[order.orderStatus]}>{accountState(order.orderStatus,locale)}</Badge>
              <Badge className={PAYMENT_STATUS_BADGE_CLASSES[order.paymentStatus]}>{accountState(order.paymentStatus,locale)}</Badge>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button asChild variant="outline" className="rounded-full border-[#1a3d1a]/20 text-[#1a3d1a]">
                <Link to="/shop">{t('Continue shopping','আরও কেনাকাটা করুন')}</Link>
              </Button>
              <Button asChild className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full">
                <Link to="/account/orders">{t('View my orders','আমার অর্ডারসমূহ দেখুন')}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default OrderConfirmation;
