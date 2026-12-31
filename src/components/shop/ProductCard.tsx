import { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ShoppingCart, Eye, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import {useCommerceLocale} from '@/pages/account/AccountLocale';
import {formatBdt} from '@/lib/commercialFormat';
import { b2ImageSrcSet,managedMediaUrl } from '@/lib/publicMedia';
import * as shopApi from '@/lib/api/shop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import type { Product } from '@/lib/api/types';

interface ProductCardProps {
  product: Product;
}

const ProductCard = ({ product }: ProductCardProps) => {
  const { customer, privateKey } = useCustomerAuth();
  const {locale,t}=useCommerceLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [selectedVariantId, setSelectedVariantId] = useState(product.hasVariants ? product.variants[0]?._id : undefined);
  const selectedVariant = product.hasVariants
    ? product.variants.find((v) => v._id === selectedVariantId)
    : undefined;

  const priceRegular = product.hasVariants ? selectedVariant?.priceRegular ?? 0 : product.priceRegular ?? 0;
  const priceDiscounted = product.hasVariants ? selectedVariant?.priceDiscounted ?? 0 : product.priceDiscounted ?? 0;
  const stock = product.hasVariants ? selectedVariant?.stock ?? 0 : product.stock ?? 0;
  const discountPercent = priceRegular > 0 ? Math.round(((priceRegular - priceDiscounted) / priceRegular) * 100) : 0;
  const savings = priceRegular - priceDiscounted;
  const inStock = stock > 0;
  const lowStock = inStock && stock <= 5 && !(product.hasVariants?selectedVariant:product)?.availabilityOnly;

  const addToCartMutation = useMutation({
    mutationKey: privateKey('addToCartMutation'),
    mutationFn: () => shopApi.addCartItem(product._id, selectedVariant?._id ?? null, 1),
    onSuccess: () => {
      toast.success(t('Added to cart','কার্টে যোগ করা হয়েছে'));
      queryClient.invalidateQueries({ queryKey: privateKey('cart') });
    },
    onError: (err) => toast.error(getApiErrorMessage(err,t('Could not add to the cart.','কার্টে যোগ করা যায়নি।'))),
  });

  const handleAddToCart = () => {
    if (!customer) {
      navigate('/account/login', { state: { from: location } });
      return;
    }
    addToCartMutation.mutate();
  };

  return (
    <div className="pp-product group relative bg-white rounded-xl border border-[#1a3d1a]/[0.07] shadow-[0_6px_16px_-10px_rgba(26,61,26,0.25)] hover:shadow-[0_10px_24px_-10px_rgba(26,61,26,0.3)] hover:-translate-y-1 transition-all duration-300 overflow-hidden flex flex-col">
      {/* Image */}
      <Link
        to={`/shop/${product.slug}`}
        className="relative block aspect-[4/3] overflow-hidden border-b border-[#1a3d1a]/[0.07]"
      >
        <img
          src={managedMediaUrl(product.images[0])??product.images[0]??'/placeholder.svg'}
          srcSet={b2ImageSrcSet(product.images[0])}
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 300px"
          alt={product.name}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
        />

        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1.5 items-start">
          {discountPercent > 0 && (
            <span className="pp-stamp bg-[#E86A10] text-white text-xs font-bold rounded-full px-2.5 py-1 shadow-[0_4px_12px_rgba(232,106,16,0.45)]">
              {discountPercent.toLocaleString(locale)}% {t('off','ছাড়')}
            </span>
          )}
          {lowStock && (
            <span className="bg-white/95 backdrop-blur-sm text-red-600 text-[10px] font-semibold rounded-full px-2.5 py-1 shadow-sm border border-red-100">
              {t('Only '+stock+' left','মাত্র '+stock.toLocaleString(locale)+'টি বাকি')}
            </span>
          )}
        </div>

        {/* Quick view — appears on hover */}
        <span className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/90 backdrop-blur-sm shadow-md flex items-center justify-center opacity-0 translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-300">
          <Eye className="w-4 h-4 text-[#1a3d1a]" />
        </span>

        {!inStock && (
          <span className="absolute inset-0 flex items-center justify-center bg-[#1a3d1a]/50 backdrop-blur-[1px]">
            <span className="bg-white text-[#1a3d1a] text-xs font-bold rounded-full px-4 py-1.5 shadow-md">
              {t('Out of stock','স্টক নেই')}
            </span>
          </span>
        )}
      </Link>

      {/* Content */}
      <div className="p-4 flex flex-col flex-1">
        <Link to={`/shop/${product.slug}`}>
          <h3 className="font-serif-display text-base text-[#1a3d1a] mb-1.5 line-clamp-1 group-hover:text-[#E86A10] transition-colors">
            {product.name}
          </h3>
        </Link>

        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mb-2.5">
          <span className="font-serif-display text-lg text-[#1a3d1a]">{formatBdt(priceDiscounted,locale)}</span>
          {priceRegular > priceDiscounted && (
            <span className="text-sm text-[#1a3d1a]/60 line-through">{formatBdt(priceRegular,locale)}</span>
          )}
        </div>

        {product.hasVariants && (
          <Select value={selectedVariantId} onValueChange={setSelectedVariantId}>
            <SelectTrigger className="mb-2.5 h-9 rounded-lg border-[#1a3d1a]/15 text-sm">
              <SelectValue placeholder={t('Select a size','সাইজ নির্বাচন করুন')} />
            </SelectTrigger>
            <SelectContent>
              {product.variants.map((v) => (
                <SelectItem key={v._id} value={v._id}>
                  {v.label} — {formatBdt(v.priceDiscounted,locale)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <div className="flex items-center gap-1.5 mb-3">
          <span className={`w-1.5 h-1.5 rounded-full ${inStock ? 'bg-green-600' : 'bg-destructive'}`} />
          <p className={`text-xs font-medium ${inStock ? 'text-green-700' : 'text-destructive'}`}>
            {inStock?t('In stock','স্টকে আছে'):t('Out of stock','স্টক নেই')}
          </p>
        </div>

        <Button
          disabled={!inStock || addToCartMutation.isPending}
          onClick={handleAddToCart}
          className="mt-auto w-full h-10 bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300"
        >
          {addToCartMutation.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <ShoppingCart className="w-4 h-4 mr-2" /> {t('Add to cart','কার্টে যোগ করুন')}
            </>
          )}
        </Button>
      </div>
    </div>
  );
};

export default ProductCard;
