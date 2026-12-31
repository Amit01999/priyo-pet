import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Minus, Plus, Trash2, ShoppingBag, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import * as shopApi from '@/lib/api/shop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { formatBdt } from '@/lib/commercialFormat';

const CartContent = ({locale}:{locale?:'bn-BD'|'en-BD'}) => {
  const t=(en:string,bn:string)=>locale==='en-BD'?en:bn;
  const price=(value:number)=>locale?formatBdt(value,locale):'৳'+value;
  const { privateKey } = useCustomerAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: cart, isLoading, isError,refetch } = useQuery({
    queryKey: privateKey('cart'),
    queryFn: shopApi.fetchCart,
  });

  const invalidateCart = () => queryClient.invalidateQueries({ queryKey: privateKey('cart') });

  const updateMutation = useMutation({
    mutationKey: privateKey('updateMutation'),
    mutationFn: ({ productId, variantId, quantity }: { productId: string; variantId: string | null; quantity: number }) =>
      shopApi.updateCartItem(productId, variantId, quantity),
    onSuccess: invalidateCart,
    onError: (err) => toast.error(locale?t(getApiErrorMessage(err,'Could not update the cart'),'কার্ট আপডেট করা যায়নি'):
      getApiErrorMessage(err,'কার্ট আপডেট করা যায়নি')),
  });

  const removeMutation = useMutation({
    mutationKey: privateKey('removeMutation'),
    mutationFn: ({ productId, variantId }: { productId: string; variantId: string | null }) =>
      shopApi.removeCartItem(productId, variantId),
    onSuccess: () => {
      toast.success(t('Item removed','পণ্য সরানো হয়েছে'));
      invalidateCart();
    },
    onError: (err) => toast.error(locale?t(getApiErrorMessage(err,'Could not remove the item'),'পণ্য সরানো যায়নি'):
      getApiErrorMessage(err,'পণ্য সরানো যায়নি')),
  });

  return (
    <>
      <h1 className="font-serif-display text-2xl md:text-3xl text-[#1a3d1a] mb-8">{t('Your cart','আপনার কার্ট')}</h1>

      {isError ? (
        <div className="py-16 text-center"><p role="alert">{t('Could not load the cart.','কার্ট লোড করা যায়নি।')}</p>
          <Button className="mt-3" variant="outline" onClick={()=>{void refetch();}}>{t('Retry','আবার চেষ্টা করুন')}</Button>
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
        </div>
      ) : !cart || cart.items.length === 0 ? (
        <div className="bg-white rounded-[24px] border border-[#1a3d1a]/[0.06] shadow-sm p-12 text-center">
          <ShoppingBag className="w-12 h-12 text-[#1a3d1a]/20 mx-auto mb-4" />
          <p className="text-[#1a3d1a]/60 mb-6">{t('Your cart is empty.','আপনার কার্ট খালি।')}</p>
          <Button asChild className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full">
            <Link to="/shop">{t('Browse the shop','শপিং শুরু করুন')}</Link>
          </Button>
        </div>
      ) : (
        <div className="grid md:grid-cols-3 gap-8">
          <div className="md:col-span-2 space-y-4">
            {cart.items.map((item) => (
              <div
                key={item.lineId}
                className="bg-white rounded-[20px] border border-[#1a3d1a]/[0.06] shadow-sm p-4 flex gap-4 items-center"
              >
                <img src={item.image || '/placeholder.svg'} alt={item.name} className="w-20 h-20 rounded-xl object-cover flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <h3 className="font-serif-display text-[#1a3d1a] mb-1 truncate">{item.name}</h3>
                  {(item.isAvailable || item.availableStock > 0) && <p className="text-sm text-[#E86A10] font-semibold">{price(item.priceDiscounted)}</p>}
                  {!item.isAvailable && (
                    <p className="text-xs text-destructive mt-1">{locale==='en-BD'?
                      (item.availableStock>0?'The requested quantity is unavailable.':'This item is unavailable.'):
                      item.unavailableReason??'এই পরিমাণে স্টকে নেই'}</p>
                  )}
                  <div className="flex items-center gap-3 mt-2">
                    <div className="flex items-center border border-[#1a3d1a]/15 rounded-full">
                      <button
                        aria-label={t('Decrease quantity','পরিমাণ কমান')+' · '+item.name}
                        className="p-1.5 text-[#1a3d1a] hover:bg-[#1a3d1a]/5 rounded-full"
                        disabled={updateMutation.isPending || item.quantity <= 1}
                        onClick={() =>
                          updateMutation.mutate({
                            productId: item.productId,
                            variantId: item.variantId,
                            quantity: Math.max(1, item.quantity - 1),
                          })
                        }
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center text-sm font-semibold text-[#1a3d1a]">{locale?item.quantity.toLocaleString(locale):item.quantity}</span>
                      <button
                        aria-label={t('Increase quantity','পরিমাণ বাড়ান')+' · '+item.name}
                        className="p-1.5 text-[#1a3d1a] hover:bg-[#1a3d1a]/5 rounded-full"
                        disabled={updateMutation.isPending || (item.availabilityOnly?!item.isAvailable:item.quantity >= item.availableStock)}
                        onClick={() =>
                          updateMutation.mutate({
                            productId: item.productId,
                            variantId: item.variantId,
                            quantity: item.quantity + 1,
                          })
                        }
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      aria-label={t('Remove item','পণ্য সরান')+' · '+item.name}
                      className="text-destructive hover:text-destructive/70 transition-colors"
                      disabled={removeMutation.isPending}
                      onClick={() => removeMutation.mutate({ productId: item.productId, variantId: item.variantId })}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="font-serif-display text-lg text-[#1a3d1a] flex-shrink-0">{price(item.lineTotal)}</div>
              </div>
            ))}

            <Link to="/shop" className="inline-block text-sm text-[#1a3d1a]/60 hover:text-[#1a3d1a] mt-2">
              ← {t('Continue shopping','আরও কেনাকাটা করুন')}
            </Link>
          </div>

          <div className="bg-white rounded-[24px] border border-[#1a3d1a]/[0.06] shadow-sm p-6 h-fit space-y-3">
            <h3 className="font-serif-display text-lg text-[#1a3d1a] mb-2">{t('Order summary','অর্ডার সারাংশ')}</h3>
            <div className="flex justify-between text-sm text-[#1a3d1a]/70">
              <span>{t('Subtotal','সাবটোটাল')}</span>
              <span>{price(cart.subtotal)}</span>
            </div>
            <div className="flex justify-between text-sm text-[#1a3d1a]/70">
              <span>{t('Delivery charge','ডেলিভারি চার্জ')}</span>
              <span>{price(cart.deliveryCharge)}</span>
            </div>
            <div className="border-t border-[#1a3d1a]/[0.08] pt-3 flex justify-between font-serif-display text-lg text-[#1a3d1a]">
              <span>{t('Total','মোট')}</span>
              <span>{price(cart.total)}</span>
            </div>
            <Button
              size="lg"
              disabled={cart.items.some((i) => !i.isAvailable)}
              onClick={() => navigate('/checkout')}
              className="w-full bg-[#E86A10] hover:bg-[#d45e0d] text-white rounded-full shadow-md transition-all duration-300 hover:scale-[1.02] mt-2"
            >
              {t('Go to checkout','চেকআউট করুন')} <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
};

export default CartContent;
