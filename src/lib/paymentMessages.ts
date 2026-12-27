import { canDownloadInvoice } from '../../server/src/domain/paymentWorkflow';
import type { Order } from './api/types';

export const appointmentSubmissionMessage = {
  title: 'অ্যাপয়েন্টমেন্টের অনুরোধ জমা হয়েছে',
  body: 'পেমেন্ট যাচাই না হওয়া পর্যন্ত অ্যাপয়েন্টমেন্ট অপেক্ষমাণ থাকবে। নিচে আপনার অনুরোধ করা সময় দেখানো হয়েছে।',
  detail: 'পেমেন্ট যাচাই ও অ্যাপয়েন্টমেন্ট নিশ্চিত হওয়ার পর টিকিট পাওয়া যাবে। টিকিটের জন্য ক্লিনিকে যোগাযোগ করতে পারেন।',
};

export const orderSubmissionMessage = 'অর্ডার জমা হয়েছে। পেমেন্ট যাচাইয়ের অপেক্ষায় আছে।';

export function getOrderConfirmationMessage(order: Pick<Order, 'orderStatus' | 'paymentStatus'>,locale:'en-BD'|'bn-BD'='bn-BD') {
  const t=(en:string,bn:string)=>locale==='en-BD'?en:bn;
  if (order.orderStatus === 'Cancelled') {
    return {
      title: t('Order cancelled','অর্ডার বাতিল হয়েছে'),
      body: order.paymentStatus === 'Verified'
        ? t('Payment was verified. Check the order’s return and refund details for updates.','এই অর্ডারের পেমেন্ট যাচাই করা হয়েছিল। বাতিলের অবস্থা অর্থ ফেরতের তথ্য নয়।')
        : order.paymentStatus === 'Rejected'?t('The payment could not be verified.','পেমেন্টের তথ্য যাচাই করা যায়নি।'):
          t('This order will no longer be processed.','অর্ডারটি আর প্রক্রিয়া করা হবে না।'),
    };
  }
  if (order.paymentStatus === 'Rejected') {
    return { title:t('Payment could not be verified','পেমেন্ট যাচাই করা যায়নি'),
      body:t('Contact us for information about your order.','অর্ডারের তথ্য জানতে আমাদের সাথে যোগাযোগ করুন।') };
  }
  if (canDownloadInvoice(order)) {
    return {
      title: order.orderStatus === 'Delivered'?t('Order delivered','অর্ডার ডেলিভারি হয়েছে'):t('Payment verified','পেমেন্ট যাচাই হয়েছে'),
      body:t('The invoice is available in your order history.','এই অর্ডারের ইনভয়েস আপনার অর্ডার তালিকায় পাওয়া যাবে।'),
    };
  }
  if (order.paymentStatus === 'Verified') {
    return { title:t('Payment verified','পেমেন্ট যাচাই হয়েছে'),body:t('See your orders for the current status.','অর্ডারের অবস্থা জানতে আপনার অর্ডার তালিকা দেখুন।') };
  }
  return {title:t('Order submitted','অর্ডার জমা হয়েছে'),body:t('Payment verification is pending.','পেমেন্ট যাচাইয়ের অপেক্ষায় আছে।')};
}
