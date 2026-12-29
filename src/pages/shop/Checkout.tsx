import { useForm } from 'react-hook-form';
import { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, Navigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Wallet, Smartphone } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import * as shopApi from '@/lib/api/shop.api';
import { getApiErrorCode } from '@/lib/api/client';
import { customerSession } from '@/lib/api/customerClient';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { getCheckoutFailureMessage, getOrderConfirmationMessage } from '@/lib/paymentMessages';
import { managedMediaUrl } from '@/lib/publicMedia';
import { readCheckoutKey, writeCheckoutKey } from '@/lib/checkoutAttempt';
import { refreshCustomerOrders } from '@/lib/shopQueries';
import { CommerceLanguage,useCommerceLocale } from '@/pages/account/AccountLocale';
import { formatBdt } from '@/lib/commercialFormat';
import { isolatedPostgres, postgresWorkspace } from '@/lib/api/publicClient';

const inputCls =
  'h-11 rounded-xl border-[#1a3d1a]/15 bg-[#F7FFF8]/60 focus-visible:ring-[#1a3d1a]/25 focus:border-[#1a3d1a]/40 transition-colors';

const checkoutSchema = (t:(en:string,bn:string)=>string)=>z.object({
  shippingName: z.string().trim().min(2,t('Enter your name.','নাম লিখুন।')),
  shippingPhone: z.string().trim().min(11,t('Enter a valid mobile number.','সঠিক মোবাইল নম্বর দিন।')),
  shippingAddress: z.string().trim().min(5,t('Enter a complete address.','সম্পূর্ণ ঠিকানা লিখুন।')),
  shippingDistrict: z.string().trim().min(2,t('Enter your district.','জেলার নাম লিখুন।')),
  notes: z.string().trim().optional(),
  paymentReference: z.string().trim().min(4,t('Enter a valid bKash payment reference.','সঠিক বিকাশ ট্রানজেকশন আইডি দিন।')),
  paymentConfirmedByUser: z.literal(true, {
    errorMap: () => ({ message:t('Confirm your payment before submitting.','অর্ডার জমা দেওয়ার আগে পেমেন্ট নিশ্চিত করুন।') }),
  }),
});
type CheckoutValues = z.infer<ReturnType<typeof checkoutSchema>>;
const checkoutStorage = () => window.sessionStorage;

const Checkout = () => {
  const {locale,t,changeLocale}=useCommerceLocale();
  const bdt=(value:number)=>formatBdt(value,locale);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { customer, generation, privateKey } = useCustomerAuth();
  const customerId = customer?.id ?? '';
  const isCurrentCustomer = () => {
    const session = customerSession.getSnapshot();
    return session.user?.id === customerId && session.generation === generation;
  };
  const [checkoutKey, setCheckoutKey] = useState(() => readCheckoutKey(checkoutStorage, customerId));
  const [needsRecovery, setNeedsRecovery] = useState(!!checkoutKey);
  const submitting = useRef(false);
  const restored = useRef(false);
  const attestedQuote = useRef<string>();

  const { data: cart, isLoading: cartLoading, isError: cartError } = useQuery({ queryKey: privateKey('cart'), queryFn: shopApi.fetchCart });
  const { data: paymentInfo, isLoading: paymentLoading } = useQuery({ queryKey: ['shop-payment-info'], queryFn: shopApi.fetchPaymentInfo });
  const bkashNumber = paymentInfo?.bkashNumber?.trim();
  const qr=managedMediaUrl(paymentInfo?.qrUrl);

  const form = useForm<CheckoutValues>({
    resolver: zodResolver(checkoutSchema(t)),
    defaultValues: {
      shippingName: customer?.name ?? '',
      shippingPhone: customer?.phone ?? '',
      shippingAddress: customer?.address ?? '',
      shippingDistrict: customer?.district ?? '',
      notes: '',
      paymentReference: '',
      paymentConfirmedByUser: undefined,
    },
  });

  const mutation = useMutation({
    mutationKey: privateKey('Checkout'),
    mutationFn: async (payload: shopApi.CheckoutPayload | null) => {
      if (!isCurrentCustomer()) throw new Error('Customer session changed');
      if (payload) return shopApi.checkout(payload);
      try {
        return await shopApi.recoverCheckout(checkoutKey ?? undefined);
      } catch (err) {
        if (!isCurrentCustomer() || !checkoutKey || getApiErrorCode(err) !== 'NOT_FOUND') throw err;
        return shopApi.recoverCheckout();
      }
    },
    onSuccess: (order) => {
      if (!isCurrentCustomer()) return;
      writeCheckoutKey(checkoutStorage, customerId, null);
      refreshCustomerOrders(queryClient, privateKey, order._id);
      const confirmation = getOrderConfirmationMessage(order,locale);
      if (order.orderStatus === 'Cancelled' || order.paymentStatus === 'Rejected') toast.info(confirmation.title);
      else toast.success(confirmation.title, { description: confirmation.body });
      navigate(`/order-confirmation/${order._id}`, { replace: true });
    },
    onError: (err, payload) => {
      if (!isCurrentCustomer()) return;
      const code = getApiErrorCode(err);
      if (!payload && code === 'NOT_FOUND') {
        setNeedsRecovery(false);
        return;
      }
      const declined = ['OUT_OF_STOCK', 'CART_EMPTY', 'CHECKOUT_QUOTE_CHANGED', 'DUPLICATE_PAYMENT_REFERENCE', 'VALIDATION_ERROR'].includes(code ?? '');
      setNeedsRecovery(!declined);
      if (declined) {
        writeCheckoutKey(checkoutStorage, customerId, null);
        setCheckoutKey(null);
        void queryClient.invalidateQueries({ queryKey: privateKey('cart') });
        form.resetField('paymentConfirmedByUser');
        attestedQuote.current = undefined;
      }
      toast.error(getCheckoutFailureMessage(code,locale));
    },
    onSettled: () => { submitting.current = false; },
  });
  const { mutate } = mutation;

  useEffect(() => {
    if ((!checkoutKey && !cart?.hasPendingCheckout) || restored.current || submitting.current) return;
    restored.current = true;
    submitting.current = true;
    mutate(null);
  }, [checkoutKey, cart?.hasPendingCheckout, mutate]);

  const recovering = needsRecovery || Boolean(cart?.hasPendingCheckout && !restored.current);
  if (cart && cart.items.length === 0 && !recovering && !mutation.isPending && !checkoutKey && !cart.hasPendingCheckout) {
    return <Navigate to="/cart" replace />;
  }

  const onSubmit = form.handleSubmit((values) => {
    if (!bkashNumber || !cart || cart.items.some(item => !item.isAvailable) || recovering || submitting.current) return;
    if (attestedQuote.current !== cart.quote) {
      form.resetField('paymentConfirmedByUser');
      toast.error(t('Your cart total changed. Review your payment information again.','কার্টের মোট পরিবর্তন হয়েছে। পেমেন্টের তথ্য আবার যাচাই করুন।'));
      return;
    }
    submitting.current = true;
    restored.current = true;
    const key = checkoutKey ?? window.crypto.randomUUID();
    setCheckoutKey(key);
    writeCheckoutKey(checkoutStorage, customerId, key);
    mutate({
      shippingName: values.shippingName, shippingPhone: values.shippingPhone, shippingAddress: values.shippingAddress,
      shippingDistrict: values.shippingDistrict, notes: values.notes, paymentReference: values.paymentReference,
      paymentConfirmedByUser: true, checkoutKey: key, quote: cart.quote,
    });
  });

  return (
    <div lang={locale} className="min-h-screen bg-[#EFFDF0] font-hero-inter">
      <Header />

      <section className="pt-28 pb-16 px-4">
        <div className="container mx-auto max-w-4xl">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-serif-display text-2xl md:text-3xl text-[#1a3d1a]">{t('Checkout','চেকআউট')}</h1>
            <CommerceLanguage locale={locale} changeLocale={changeLocale}/>
          </div>

          {(checkoutKey || recovering || cart?.hasPendingCheckout) && (
            <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-[#1a3d1a]">
              <Button variant="outline" disabled={mutation.isPending} onClick={() => {
                if (submitting.current) return;
                submitting.current = true;
                mutate(null);
              }}>{t('Check previous order','আগের অর্ডারের অবস্থা যাচাই করুন')}</Button>
              {recovering && <span role="status">{t('Check the previous order before paying again.','নতুন পেমেন্ট করার আগে আগের অর্ডারটি যাচাই করুন।')}</span>}
            </div>
          )}

          {cartError ? (
            <p role="alert" className="py-12 text-center">{t('Could not load your cart. Try again.','কার্ট লোড করা যায়নি। আবার চেষ্টা করুন।')}</p>
          ) : cartLoading || !cart ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
            </div>
          ) : cart.items.length > 0 ? (
            <div className="grid md:grid-cols-3 gap-8">
              <div className="md:col-span-2 bg-white rounded-[24px] border border-[#1a3d1a]/[0.06] shadow-sm p-6 md:p-8">
                <Form {...form}>
                  <form onSubmit={onSubmit} className="space-y-5">
                    <h3 className="font-serif-display text-lg text-[#1a3d1a]">{t('Delivery details','শিপিং তথ্য')}</h3>

                    <FormField
                      control={form.control}
                      name="shippingName"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[#1a3d1a]/80">{t('Name','নাম')} *</FormLabel>
                          <FormControl>
                            <Input className={inputCls} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid sm:grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="shippingPhone"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[#1a3d1a]/80">{t('Mobile number','মোবাইল নম্বর')} *</FormLabel>
                            <FormControl>
                              <Input inputMode="tel" placeholder="01XXXXXXXXX" className={inputCls} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="shippingDistrict"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[#1a3d1a]/80">{t('District','জেলা')} *</FormLabel>
                            <FormControl>
                              <Input placeholder={t('Khulna','খুলনা')} className={inputCls} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <FormField
                      control={form.control}
                      name="shippingAddress"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[#1a3d1a]/80">{t('Full address','সম্পূর্ণ ঠিকানা')} *</FormLabel>
                          <FormControl>
                            <Textarea className="rounded-xl border-[#1a3d1a]/15 bg-[#F7FFF8]/60" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="notes"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[#1a3d1a]/80">{t('Notes (optional)','নোট (ঐচ্ছিক)')}</FormLabel>
                          <FormControl>
                            <Textarea className="rounded-xl border-[#1a3d1a]/15 bg-[#F7FFF8]/60" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <h3 className="font-serif-display text-lg text-[#1a3d1a] pt-3 border-t border-[#1a3d1a]/[0.08]">
                      {t('Payment','পেমেন্ট')}
                    </h3>

                    {!bkashNumber && (
                      <p role={paymentLoading ? 'status' : 'alert'}>
                        {paymentLoading?t('Loading payment details…','পেমেন্টের তথ্য লোড হচ্ছে…'):
                          t('The payment number is unavailable. Try again later.','পেমেন্টের নম্বর এখন পাওয়া যাচ্ছে না। অনুগ্রহ করে পরে চেষ্টা করুন।')}
                      </p>
                    )}
                    {bkashNumber && (
                      <div className="bg-[#E86A10]/[0.06] border border-[#E86A10]/20 rounded-[20px] p-5 flex flex-col sm:flex-row gap-5 items-center">
                        <div className="w-28 h-28 rounded-xl border border-[#1a3d1a]/10 bg-white flex-shrink-0 grid place-items-center">
                          {qr?<img src={qr} alt={t('Verified bKash merchant QR','যাচাইকৃত বিকাশ মার্চেন্ট QR')} className="h-full w-full object-contain p-2"/>:
                            <Smartphone aria-hidden="true" className="w-10 h-10 text-[#E86A10]" />}
                        </div>
                        <div className="flex-1 space-y-2 text-center sm:text-left">
                          <div className="flex items-center justify-center sm:justify-start gap-2">
                            <Wallet className="w-4 h-4 text-[#E86A10]" />
                            <span className="font-semibold text-[#1a3d1a]">{t('bKash (Send Money)','বিকাশ (Send Money)')}</span>
                          </div>
                          <div className="font-serif-display text-2xl text-[#E86A10]">{bdt(cart.total)}</div>
                          <div className="inline-flex items-center gap-2 bg-white border border-[#1a3d1a]/10 rounded-full px-4 py-1.5">
                            <Smartphone className="w-3.5 h-3.5 text-[#1a3d1a]/60" />
                            <span className="font-semibold text-[#1a3d1a] tracking-wide">{bkashNumber}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {bkashNumber && <p className="text-sm text-[#1a3d1a]/65 leading-relaxed bg-[#F7FFF8] border border-[#1a3d1a]/[0.06] rounded-[16px] p-4">
                      {(isolatedPostgres || (postgresWorkspace && import.meta.env.DEV))?t('Use a synthetic payment reference for this local checkout. Do not send money.',
                        'এই স্থানীয় চেকআউটে নমুনা পেমেন্ট রেফারেন্স ব্যবহার করুন। টাকা পাঠাবেন না।'):
                        t('Use bKash Send Money to pay '+bdt(cart.total)+', then enter the payment reference below.',
                          'বিকাশ Send Money দিয়ে '+bdt(cart.total)+' পাঠিয়ে নিচে পেমেন্ট রেফারেন্সটি লিখুন।')}
                    </p>}

                    <FormField
                      control={form.control}
                      name="paymentReference"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[#1a3d1a]/80">{t('bKash payment reference','বিকাশ রেফারেন্স নম্বর')} *</FormLabel>
                          <FormControl>
                            <Input placeholder={t('e.g. 8N7A6B5C4D','যেমন: 8N7A6B5C4D')} className={inputCls} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="paymentConfirmedByUser"
                      render={({ field }) => (
                        <FormItem>
                          <label className="flex items-start gap-3 cursor-pointer">
                            <FormControl>
                              <Checkbox
                                className="mt-0.5 border-[#1a3d1a]/40 data-[state=checked]:bg-[#1a3d1a] data-[state=checked]:border-[#1a3d1a] data-[state=checked]:text-white"
                                checked={field.value === true}
                                onCheckedChange={(checked) => {
                                  attestedQuote.current = checked === true ? cart.quote : undefined;
                                  field.onChange(checked === true);
                                }}
                              />
                            </FormControl>
                            <span className="text-[#1a3d1a]/80 text-sm leading-relaxed">
                              {(isolatedPostgres || (postgresWorkspace && import.meta.env.DEV))?t('I entered a synthetic reference for this demo.','এই ডেমোর জন্য আমি নমুনা রেফারেন্স লিখেছি।'):
                                t('I confirm that I sent '+bdt(cart.total)+' to the bKash number above.','আমি উল্লিখিত বিকাশ নম্বরে '+bdt(cart.total)+' পাঠিয়েছি।')} *
                            </span>
                          </label>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <Button
                      type="submit"
                      size="lg"
                      disabled={mutation.isPending || recovering || !bkashNumber || cart.items.some(item => !item.isAvailable)}
                      className="w-full bg-[#E86A10] hover:bg-[#d45e0d] text-white rounded-full shadow-md transition-all duration-300 hover:scale-[1.02]"
                    >
                      {mutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                      {t('Submit order','অর্ডার জমা দিন')}
                    </Button>
                  </form>
                </Form>
              </div>

              <div className="bg-white rounded-[24px] border border-[#1a3d1a]/[0.06] shadow-sm p-6 h-fit space-y-3">
                <h3 className="font-serif-display text-lg text-[#1a3d1a] mb-2">{t('Order summary','অর্ডার সারাংশ')}</h3>
                {cart.items.map((item) => (
                  <div key={item.lineId} className="flex justify-between text-sm text-[#1a3d1a]/70">
                    <span className="truncate pr-2">
                      {item.name} × {item.quantity}
                      {item.unavailableReason && <span className="block text-destructive">{t('Requested item or quantity is unavailable.',item.unavailableReason)}</span>}
                    </span>
                    <span className="flex-shrink-0">{bdt(item.lineTotal)}</span>
                  </div>
                ))}
                <div className="border-t border-[#1a3d1a]/[0.08] pt-3 flex justify-between text-sm text-[#1a3d1a]/70">
                  <span>{t('Subtotal','সাবটোটাল')}</span>
                  <span>{bdt(cart.subtotal)}</span>
                </div>
                <div className="flex justify-between text-sm text-[#1a3d1a]/70">
                  <span>{t('Delivery charge','ডেলিভারি চার্জ')}</span>
                  <span>{bdt(cart.deliveryCharge)}</span>
                </div>
                <div className="border-t border-[#1a3d1a]/[0.08] pt-3 flex justify-between font-serif-display text-lg text-[#1a3d1a]">
                  <span>{t('Total','মোট')}</span>
                  <span>{bdt(cart.total)}</span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default Checkout;
