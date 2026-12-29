import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, Store } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import ProductCard from '@/components/shop/ProductCard';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import * as shopApi from '@/lib/api/shop.api';
import ListPager from '@/components/ListPager';
import { Checkbox } from '@/components/ui/checkbox';
import {CommerceLanguage,useCommerceLocale} from '@/pages/account/AccountLocale';
import { managedMediaUrl,usePublicEditorial } from '@/lib/publicMedia';

const Shop = () => {
  const {locale,t,changeLocale}=useCommerceLocale();
  const editorial=usePublicEditorial().data;
  const categoryImages=new Map(editorial?.placements.filter(row=>row.kind==='category').map(row=>[row.id,managedMediaUrl(row.image)]));
  const [search, setSearch] = useState('');
  const [categorySlug, setCategorySlug] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'name'>('newest');
  const min = minPrice === '' ? undefined : Number(minPrice);
  const max = maxPrice === '' ? undefined : Number(maxPrice);
  const valid = [min, max].every(v => v === undefined || Number.isFinite(v) && v >= 0) && (min === undefined || max === undefined || min <= max);

  const { data: categories } = useQuery({
    queryKey: ['shop-categories'],
    queryFn: shopApi.listCategories,
  });

  const { data: productsResult, isLoading, isError,refetch } = useQuery({
    queryKey: ['shop-products', search, categorySlug, page, min, max, inStockOnly, sort],
    enabled: valid,
    queryFn: () =>
      shopApi.listProducts({
        search: search || undefined,
        categorySlug: categorySlug === 'all' ? undefined : categorySlug,
        page, minPrice: min, maxPrice: max, inStockOnly, sort,
        limit: 24,
      }),
  });

  return (
    <div lang={locale} className="min-h-screen bg-[#EFFDF0] font-hero-inter">
      <Header />

      <section className="pt-32 pb-16 px-4">
        <div className="container mx-auto">
          <div className="text-center mb-12 animate-fade-up">
            <span className="inline-flex items-center gap-1.5 bg-white border border-[#1a3d1a]/10 shadow-sm rounded-full px-4 py-1.5 text-xs font-semibold text-[#1a3d1a] mb-6">
              <Store className="w-3.5 h-3.5 text-[#E86A10]" />
              {t('Pet supplies','পোষা প্রাণীর সরঞ্জাম')}
            </span>
            <h1 className="font-serif-display text-[#1a3d1a] tracking-tight leading-[1.12] text-[clamp(28px,4vw,48px)] mb-5">
              {t('For your pets','আপনার পোষা প্রাণীর জন্য')} <span className="text-[#E86A10]">{t('everyday essentials','প্রিয় জিনিসপত্র')}</span>
            </h1>
            <p className="text-[#1a3d1a]/60 text-base md:text-lg max-w-2xl mx-auto leading-relaxed">
              {t('Browse pet supplies and order from home.','পোষা প্রাণীর সরঞ্জাম ঘরে বসে অর্ডার করুন।')}
            </p>
            <div className="mt-4"><CommerceLanguage locale={locale} changeLocale={changeLocale}/></div>
          </div>

          <div className="flex flex-wrap gap-3 bg-white rounded-2xl border border-[#1a3d1a]/[0.06] shadow-sm p-4 mb-10 max-w-3xl mx-auto">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#1a3d1a]/40" />
              <Input
                aria-label={t('Search products','পণ্য খুঁজুন')}
                placeholder={t('Search products…','পণ্য খুঁজুন…')}
                className="pl-9 h-11 rounded-xl border-[#1a3d1a]/15"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <Select value={categorySlug} onValueChange={value => { setCategorySlug(value); setPage(1); }}>
              <SelectTrigger aria-label={t('Category','ক্যাটাগরি')} className="w-48 max-w-full h-11 rounded-xl border-[#1a3d1a]/15">
                <SelectValue placeholder={t('All categories','সব ক্যাটাগরি')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('All categories','সব ক্যাটাগরি')}</SelectItem>
                {categories?.map((c) => (
                  <SelectItem key={c.slug} value={c.slug}>
                    <span className="inline-flex items-center gap-2">{categoryImages.get(c._id)&&<img src={categoryImages.get(c._id)}
                      alt="" width={24} height={24} className="h-6 w-6 rounded object-cover"/>}{c.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex basis-full flex-wrap items-center gap-3">
              <Input className="w-28 rounded-xl" type="number" min="0" aria-label={t('Minimum price','সর্বনিম্ন দাম')} placeholder={t('Min ৳','সর্বনিম্ন ৳')} value={minPrice}
                onChange={e => { setMinPrice(e.target.value); setPage(1); }} />
              <Input className="w-28 rounded-xl" type="number" min="0" aria-label={t('Maximum price','সর্বোচ্চ দাম')} placeholder={t('Max ৳','সর্বোচ্চ ৳')} value={maxPrice}
                onChange={e => { setMaxPrice(e.target.value); setPage(1); }} />
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={inStockOnly} onCheckedChange={value => { setInStockOnly(value === true); setPage(1); }} /> {t('In stock','স্টকে আছে')}</label>
              <Select value={sort} onValueChange={value => { setSort(value as typeof sort); setPage(1); }}>
                <SelectTrigger aria-label={t('Sort products','পণ্যের ক্রম')} className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="newest">{t('Newest first','নতুন আগে')}</SelectItem><SelectItem value="oldest">{t('Oldest first','পুরোনো আগে')}</SelectItem><SelectItem value="name">{t('By name','নাম অনুযায়ী')}</SelectItem></SelectContent>
              </Select>
            </div>
          </div>

          {!valid ? <p role="alert" className="text-center text-destructive">{t('Enter a valid price range.','সঠিক মূল্যসীমা দিন।')}</p> : isError ?
            <div className="text-center"><p role="alert">{t('Could not load products.','পণ্য লোড করা যায়নি।')}</p>
              <button type="button" className="mt-2 underline" onClick={()=>void refetch()}>{t('Retry','আবার চেষ্টা করুন')}</button></div> : isLoading ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
            </div>
          ) : productsResult && productsResult.data.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {productsResult.data.map((product) => (
                <ProductCard key={`${product._id}:${product.variants.map(variant => variant._id).join(',')}`} product={product} />
              ))}
            </div>
          ) : (
            <p className="text-center text-[#1a3d1a]/70 py-24">{t('No products match these filters.','এই ফিল্টারে কোনো পণ্য পাওয়া যায়নি।')}</p>
          )}
          {valid && productsResult && <><p className="mt-3 text-center text-sm text-[#1a3d1a]/60">{t('Products found','পাওয়া পণ্য')} {productsResult.total.toLocaleString(locale)}</p>
            <ListPager page={productsResult.page} pages={productsResult.totalPages} onPage={setPage} bengali={locale==='bn-BD'} /></>}
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default Shop;
