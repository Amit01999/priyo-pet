import { useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Minus, Plus, ShoppingCart, ChevronLeft } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import ProductCard from '@/components/shop/ProductCard';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import * as shopApi from '@/lib/api/shop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import {CommerceLanguage,useCommerceLocale} from '@/pages/account/AccountLocale';
import {formatBdt} from '@/lib/commercialFormat';
import {b2ImageSrcSet,managedMediaUrl} from '@/lib/publicMedia';

const ProductDetail = () => {
  const { slug = '' } = useParams<{ slug: string }>();
  return <ProductDetailPage key={slug} slug={slug}/>;
};

function ProductDetailPage({slug}:{slug:string}) {
  const {locale,t,changeLocale}=useCommerceLocale();
  const { customer, privateKey } = useCustomerAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [viewedImage, setViewedImage] = useState<number>();
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>();
  const [quantity, setQuantity] = useState(1);

  const { data, error, isError, isLoading, refetch } = useQuery({
    queryKey: ['product', slug],
    queryFn: () => shopApi.fetchProductBySlug(slug),
    enabled: Boolean(slug),
  });

  const product = data?.product;
  const related = data?.related ?? [];

  const variants = product?.hasVariants ? product.variants.filter(variant=>variant.isEnabled!==false&&!variant.isRetired) : [];
  const variant = selectedVariantId ? variants.find(candidate=>candidate._id===selectedVariantId) :
    variants.find(candidate=>candidate.stock>0)??variants[0];
  const priceRegular = product?.hasVariants ? variant?.priceRegular ?? 0 : product?.priceRegular ?? 0;
  const priceDiscounted = product?.hasVariants ? variant?.priceDiscounted ?? 0 : product?.priceDiscounted ?? 0;
  const stock = product?.hasVariants ? variant?.stock ?? 0 : product?.stock ?? 0;
  const inStock = stock > 0;
  const availabilityOnly=(product?.hasVariants?variant:product)?.availabilityOnly;
  const maximum=availabilityOnly?Number.MAX_SAFE_INTEGER:stock;
  const needsVariant = Boolean(product?.hasVariants && !variant);

  const addToCartMutation = useMutation({
    mutationKey: privateKey('addToCartMutation'),
    mutationFn: () => shopApi.addCartItem(product!._id, variant?._id ?? null, quantity),
    onSuccess: () => {
      toast.success(t('Added to cart','কার্টে যোগ করা হয়েছে'));
      queryClient.invalidateQueries({ queryKey: privateKey('cart') });
    },
    onError: (err) => toast.error(getApiErrorMessage(err,t('Could not add to the cart.','কার্টে যোগ করা যায়নি।'))),
  });

  const handleAddToCart = () => {
    if (!inStock || quantity > maximum || addToCartMutation.isPending) return;
    if (!customer) {
      navigate('/account/login', { state: { from: location } });
      return;
    }
    addToCartMutation.mutate();
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EFFDF0]">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }

  if (!product) {
    const missing = (error as {response?:{status?:number}}|undefined)?.response?.status===404;
    return (
      <div lang={locale} className="min-h-screen bg-[#EFFDF0]">
        <Header/>
        <main className="min-h-[60vh] flex flex-col items-center justify-center gap-4 px-4 pt-28 text-center">
          <p role="status" className="text-[#1a3d1a]/60">
            {isError&&!missing?t('Could not load the product.','পণ্যটি লোড করা যায়নি।'):t('Product unavailable.','পণ্যটি পাওয়া যায়নি।')}
          </p>
          {isError&&!missing&&<Button variant="outline" onClick={()=>void refetch()}>{t('Try again','আবার চেষ্টা করুন')}</Button>}
          <Link to="/shop" className="text-[#E86A10] font-semibold hover:underline">{t('Back to the shop','শপে ফিরে যান')}</Link>
        </main>
        <Footer/>
      </div>
    );
  }

  const variantImage = variant?.imageUrl ? product.images.indexOf(variant.imageUrl) : -1;
  const activeImage = viewedImage !== undefined && product.images[viewedImage] ? viewedImage : Math.max(0, variantImage);
  const photo = product.images[activeImage];

  return (
    <div lang={locale} className="min-h-screen bg-[#EFFDF0] font-hero-inter">
      <Header />

      <section className="pt-28 pb-16 px-4">
        <div className="container mx-auto max-w-6xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><Link
            to="/shop"
            className="inline-flex items-center gap-1.5 text-sm text-[#1a3d1a]/60 hover:text-[#1a3d1a] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" /> {t('Back to the shop','শপে ফিরে যান')}
          </Link><CommerceLanguage locale={locale} changeLocale={changeLocale}/></div>

          <div className="grid md:grid-cols-2 gap-10 bg-white rounded-[32px] border border-[#1a3d1a]/[0.06] shadow-[0_30px_80px_-20px_rgba(26,61,26,0.15)] p-6 md:p-10">
            {/* Gallery */}
            <div>
              <div className="aspect-square rounded-[20px] overflow-hidden bg-[#F7FFF8] mb-4">
                <img
                  src={managedMediaUrl(photo)??photo??'/placeholder.svg'}
                  srcSet={b2ImageSrcSet(photo)}
                  sizes="(max-width: 768px) 90vw, 520px"
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              </div>
              {product.images.length > 1 && (
                <div className="flex flex-wrap gap-3">
                  {product.images.map((img, i) => (
                    <button
                      key={img}
                      type="button"
                      aria-label={t('Show image','ছবি দেখুন')+' '+(i+1).toLocaleString(locale)}
                      aria-pressed={i===activeImage}
                      onClick={() => setViewedImage(i)}
                      className={`w-16 h-16 rounded-lg overflow-hidden border-2 transition-colors ${
                        i === activeImage ? 'border-[#E86A10]' : 'border-transparent'
                      }`}
                    >
                      <img src={managedMediaUrl(img)??img} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Info */}
            <div>
              <h1 className="font-serif-display text-2xl md:text-3xl text-[#1a3d1a] mb-3">{product.name}</h1>
              <p className="text-[#1a3d1a]/60 leading-relaxed mb-5">{product.description}</p>

              <div className="flex items-baseline gap-3 mb-5">
                <span className="font-serif-display text-3xl text-[#E86A10]">{needsVariant?'—':formatBdt(priceDiscounted,locale)}</span>
                {priceRegular > priceDiscounted && (
                  <span className="text-lg text-[#1a3d1a]/60 line-through">{formatBdt(priceRegular,locale)}</span>
                )}
              </div>

              {variants.length>0 && (
                <div className="mb-5">
                  <label className="text-sm font-semibold text-[#1a3d1a]/80 mb-2 block">{t('Select a size','সাইজ নির্বাচন করুন')}</label>
                  <Select
                    value={variant?._id??''}
                    onValueChange={id=>{setSelectedVariantId(id);setViewedImage(undefined);setQuantity(1);}}
                  >
                    <SelectTrigger aria-label={t('Select a size','সাইজ নির্বাচন করুন')} className="h-11 rounded-xl border-[#1a3d1a]/15">
                      <SelectValue placeholder={t('Choose an available option','একটি উপলব্ধ বিকল্প বেছে নিন')}/>
                    </SelectTrigger>
                    <SelectContent>
                      {variants.map((v) => (
                        <SelectItem key={v._id} value={v._id}>
                          {v.label} — {formatBdt(v.priceDiscounted,locale)} ({v.stock>0?v.availabilityOnly?t('In stock','স্টকে আছে'):t(v.stock+' in stock',v.stock.toLocaleString(locale)+' স্টকে আছে'):t('Out of stock','স্টক নেই')})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <p role="status" className={`text-sm font-medium mb-5 ${inStock ? 'text-green-700' : 'text-destructive'}`}>
                {needsVariant&&variants.length?t('Select an available option.','একটি উপলব্ধ বিকল্প বেছে নিন।'):
                  inStock?t('In stock','স্টকে আছে')+(availabilityOnly?'':' ('+stock.toLocaleString(locale)+')'):t('Out of stock','স্টক নেই')}
                {inStock&&quantity>maximum&&' '+t('Lower the quantity to continue.','চালিয়ে যেতে পরিমাণ কমান।')}
              </p>

              <div className="flex items-center gap-4 mb-6">
                <label className="text-sm font-semibold text-[#1a3d1a]/80">{t('Quantity','পরিমাণ')}</label>
                <div className="flex items-center border border-[#1a3d1a]/15 rounded-full">
                  <button
                    type="button"
                    aria-label={t('Decrease quantity','পরিমাণ কমান')}
                    disabled={quantity<=1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="p-2.5 text-[#1a3d1a] hover:bg-[#1a3d1a]/5 rounded-full transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-10 text-center font-semibold text-[#1a3d1a]">{quantity}</span>
                  <button
                    type="button"
                    aria-label={t('Increase quantity','পরিমাণ বাড়ান')}
                    disabled={quantity>=maximum}
                    onClick={() => setQuantity((q) => Math.min(maximum || 1, q + 1))}
                    className="p-2.5 text-[#1a3d1a] hover:bg-[#1a3d1a]/5 rounded-full transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <Button
                size="lg"
                disabled={!inStock || quantity > maximum || addToCartMutation.isPending}
                onClick={handleAddToCart}
                className="w-full bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-md transition-all duration-300 hover:scale-[1.02]"
              >
                {addToCartMutation.isPending ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <ShoppingCart className="w-4 h-4 mr-2" />
                )}
                {t('Add to cart','কার্টে যোগ করুন')}
              </Button>

              <div className="mt-8 border-t border-[#1a3d1a]/[0.08] pt-6">
                <h3 className="font-serif-display text-lg text-[#1a3d1a] mb-3">{t('Specifications','পণ্যের বিবরণ')}</h3>
                <table className="w-full text-sm">
                  <tbody>
                    <tr className="border-b border-[#1a3d1a]/[0.06]">
                      <td className="py-2 text-[#1a3d1a]/50">{t('Product','পণ্য')}</td>
                      <td className="py-2 text-[#1a3d1a]">{product.name}</td>
                    </tr>
                    {variant && (
                      <tr className="border-b border-[#1a3d1a]/[0.06]">
                        <td className="py-2 text-[#1a3d1a]/50">{t('Variant','ধরন')}</td>
                        <td className="py-2 text-[#1a3d1a]">{variant.label}</td>
                      </tr>
                    )}
                    <tr>
                      <td className="py-2 text-[#1a3d1a]/50">{t('Availability','উপলব্ধতা')}</td>
                      <td className="py-2 text-[#1a3d1a]">{inStock?t('In stock','স্টকে আছে'):t('Out of stock','স্টক নেই')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {related.length > 0 && (
            <div className="mt-16">
              <h2 className="font-serif-display text-2xl text-[#1a3d1a] mb-6">{t('Related products','সম্পর্কিত পণ্য')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {related.map((p) => (
                  <ProductCard key={p._id} product={p} />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default ProductDetail;
