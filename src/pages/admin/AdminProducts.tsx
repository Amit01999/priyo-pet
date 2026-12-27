import { useText, useLocale } from '@/workspace/ui';
import { formatBdt } from '@/lib/commercialFormat';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Plus, Pencil, Trash2, Search, Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import EmptyState from '@/components/admin/EmptyState';
import ProductFormDialog from '@/components/admin/ProductFormDialog';
import { ENABLED_BADGE_CLASSES } from '@/components/admin/statusStyles';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { refreshCatalog } from '@/lib/shopQueries';
import type { Product } from '@/lib/api/types';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import ListPager from '@/components/ListPager';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const AdminProducts = () => {
  const t = useText(), locale = useLocale();
  const { privateKey } = useAdminAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'name'>('newest');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const { data: categories } = useQuery({ queryKey: privateKey('admin-shop-categories'), queryFn: adminShopApi.listCategoriesAdmin });
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: privateKey('admin-shop-products', search, category, sort, page),
    queryFn: () => adminShopApi.listProductsAdmin({ search: search || undefined, limit: 20, page, sort, categoryId: category === 'all' ? undefined : category }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-products') });
    void queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-dashboard-stats') });
    refreshCatalog(queryClient);
  };

  const toggleEnabledMutation = useMutation({
    mutationKey: privateKey('toggleEnabledMutation'),
    mutationFn: ({ id, isEnabled }: { id: string; isEnabled: boolean }) => adminShopApi.updateProduct(id, { isEnabled }),
    onSuccess: invalidate,
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not update product','পণ্য হালনাগাদ করা যায়নি'))),
  });

  const deleteMutation = useMutation({
    mutationKey: privateKey('deleteMutation'),
    mutationFn: (id: string) => adminShopApi.deleteProduct(id),
    onSuccess: () => {
      toast.success(t('Product deleted','পণ্য মুছে ফেলা হয়েছে'));
      invalidate();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not delete product','পণ্য মুছে ফেলা যায়নি'))),
  });

  const openCreate = () => {
    setEditingProduct(null);
    setDialogOpen(true);
  };

  const openEdit = (product: Product) => {
    setEditingProduct(product);
    setDialogOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Products','পণ্য')}
        description={t('Manage your storefront catalog','অনলাইন দোকানের পণ্য পরিচালনা করুন')}
        actions={
          <Button
            size="sm"
            className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
            onClick={openCreate}
          >
            <Plus className="w-4 h-4 mr-1.5" /> {t('Add Product','পণ্য যোগ করুন')}
          </Button>
        }
      />

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#1a3d1a]/40" />
        <Input
          placeholder={t('Search products...','পণ্য খুঁজুন…')}
          className="pl-9 h-10 rounded-xl border-[#1a3d1a]/15"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Select value={category} onValueChange={value => { setCategory(value); setPage(1); }}>
          <SelectTrigger className="w-48" aria-label={t('Product category','পণ্যের বিভাগ')}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">{t('All categories','সব বিভাগ')}</SelectItem>
            {categories?.map(item => <SelectItem value={item._id} key={item._id}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={value => { setSort(value as typeof sort); setPage(1); }}>
          <SelectTrigger className="w-40" aria-label={t('Sort products','পণ্য সাজান')}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="newest">{t('Newest','নতুন আগে')}</SelectItem><SelectItem value="oldest">{t('Oldest','পুরোনো আগে')}</SelectItem><SelectItem value="name">{t('Name','নাম')}</SelectItem></SelectContent>
        </Select>
      </div>

      <SectionCard>
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-[#1a3d1a]" />
          </div>
        ) : isError ? <p role="alert">{t("Could not load products.","পণ্যের তালিকা পাওয়া যায়নি।")} <Button variant="link" onClick={() => void refetch()}>{t('Retry','আবার চেষ্টা করুন')}</Button></p>
          : data && data.data.length > 0 ? (
          <div className="space-y-2">
            {data.data.map((product) => (
              <div
                key={product._id}
                className="flex flex-wrap items-center gap-3 p-3 border border-[#1a3d1a]/[0.06] rounded-2xl hover:border-[#1a3d1a]/[0.12] hover:bg-[#F7FFF8] transition-colors"
              >
                <img
                  src={product.images[0] ?? '/placeholder.svg'}
                  alt={product.name}
                  className="w-12 h-12 rounded-xl object-cover flex-shrink-0 border border-[#1a3d1a]/[0.06]"
                />
                <div className="flex-1 min-w-[8rem]">
                  <p className="font-medium text-[#1a3d1a] truncate">{product.name}</p>
                  <p className="text-xs text-[#1a3d1a]/50">
                    {product.hasVariants
                      ? `${product.variants.length.toLocaleString(locale)} ${t("variants","ধরন")}`
                      : `${formatBdt(product.priceDiscounted,locale)} · ${t("Stock","মজুত")} ${product.stock.toLocaleString(locale)}`}
                  </p>
                </div>
                <Badge className={product.isEnabled ? ENABLED_BADGE_CLASSES.enabled : ENABLED_BADGE_CLASSES.disabled}>
                  {product.isEnabled ? t('Enabled','সক্রিয়') : t('Disabled','নিষ্ক্রিয়')}
                </Badge>
                <Switch
                  aria-label={t("Visible on storefront","দোকানে দেখান")} checked={product.isEnabled} disabled={toggleEnabledMutation.isPending}
                  onCheckedChange={(checked) => toggleEnabledMutation.mutate({ id: product._id, isEnabled: checked })}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-[#1a3d1a]/60 hover:text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                  aria-label={t("Edit product","পণ্য সম্পাদনা")} onClick={() => openEdit(product)}
                >
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-destructive hover:bg-red-50"
                  aria-label={t("Delete product","পণ্য মুছে ফেলুন")} disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate(product._id)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState message={t('No products found.','কোনো পণ্য পাওয়া যায়নি।')} icon={Package} />
        )}
        {data && <><p className="mt-3 text-sm text-[#1a3d1a]/60">{data.total.toLocaleString(locale)} {t("products","টি পণ্য")}</p><ListPager page={data.page} pages={data.totalPages} onPage={setPage} bengali={locale==='bn-BD'} /></>}
      </SectionCard>

      <ProductFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        product={editingProduct}
        categories={categories ?? []}
      />
    </div>
  );
};

export default AdminProducts;
