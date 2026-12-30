import { useText, useLocale } from '@/workspace/ui';
import { useEffect, useRef, useState } from 'react';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import type { Category, Product } from '@/lib/api/types';
import ProductImageUpload, { type ProductImageValue } from './ProductImageUpload';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { productInventoryEdit } from '@/lib/productInventoryEdit';
import { refreshCatalog } from '@/lib/shopQueries';
import { postgresWorkspace } from '@/lib/api/publicClient';

const productImageSchema = z.object({
  url: z.string().trim().min(1),
  publicId: z.string().trim(),
});

const variantSchema = z.object({
  _id: z.string().optional(),
  label: z.string().trim().min(1, 'Variant label is required'),
  priceRegular: z.coerce.number<string | number>().min(0),
  priceDiscounted: z.coerce.number<string | number>().min(0),
  stock: z.coerce.number<string | number>().int().min(0),
  imageUrl: z.string().nullable().optional(),
  isEnabled: z.boolean().optional(),
});

const productFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Product name is required'),
    description: z.string().trim().optional(),
    categoryId: z.string().optional(),
    images: z.array(productImageSchema),
    hasVariants: z.boolean(),
    priceRegular: z.coerce.number<string | number>().min(0).optional(),
    priceDiscounted: z.coerce.number<string | number>().min(0).optional(),
    stock: z.coerce.number<string | number>().int().min(0).optional(),
    variants: z.array(variantSchema),
    isEnabled: z.boolean(),
  })
  .refine((v) => v.hasVariants || (v.priceRegular !== undefined && v.priceDiscounted !== undefined), {
    message: 'Regular and discounted price are required',
    path: ['priceRegular'],
  })
  .refine((v) => !v.hasVariants || v.variants.length > 0, {
    message: 'At least one variant is required',
    path: ['variants'],
  });
type ProductFormValues = z.infer<typeof productFormSchema>;

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: Product | null;
  categories: Category[];
}

const fieldInputClass = 'h-10 rounded-xl border-[#1a3d1a]/15';

const ProductFormDialog = ({ open, onOpenChange, product, categories }: ProductFormDialogProps) => {
  const t = useText(), locale = useLocale();
  const saved = useRef(false);
  const [uploading, setUploading] = useState(false);
  const { privateKey } = useAdminAuth();
  const queryClient = useQueryClient();

  const translateError = (name:string,message:string) => {
    if(locale==='en-BD') return message;
    if(name==='name') return 'পণ্যের নাম লিখুন।';
    if(name.endsWith('.label')) return 'ধরনের নাম লিখুন।';
    if(name==='variants') return 'অন্তত একটি ধরন যোগ করুন।';
    if(name.endsWith('stock')) return 'মজুতের পরিমাণ শূন্য বা তার বেশি পূর্ণসংখ্যায় লিখুন।';
    return 'সঠিক মূল্য বা তথ্য দিন।';
  };
  const form = useForm<z.input<typeof productFormSchema>, unknown, ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: '',
      description: '',
      categoryId: undefined,
      images: [],
      hasVariants: false,
      priceRegular: undefined,
      priceDiscounted: undefined,
      stock: 0,
      variants: [],
      isEnabled: true,
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'variants' });

  useEffect(() => {
    if (open) {
      saved.current = false;
      setUploading(false);
      form.reset({
        name: product?.name ?? '',
        description: product?.description ?? '',
        categoryId: product?.categoryId,
        images: (product?.imageAssets ?? product?.images.map(url => ({ url, publicId: '' })) ?? [])
          .map(asset => ({ url: asset.url, publicId: asset.publicId ?? '' })),
        hasVariants: product?.hasVariants ?? false,
        priceRegular: product?.priceRegular,
        priceDiscounted: product?.priceDiscounted,
        stock: product?.stock ?? 0,
        variants: product?.variants.map((v) => ({
          _id: v._id,
          label: v.label,
          priceRegular: v.priceRegular,
          priceDiscounted: v.priceDiscounted,
          stock: v.stock,
          imageUrl: v.imageUrl ?? null,
          isEnabled: v.isEnabled ?? true,
        })) ?? [],
        isEnabled: product?.isEnabled ?? true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product]);

  const hasVariants = form.watch('hasVariants');
  const gallery = form.watch('images');

  const mutation = useMutation({
    mutationKey: privateKey('ProductFormDialog'),
    mutationFn: (values: ProductFormValues) => {
      const payload = {
        name: values.name,
        description: values.description,
        categoryId: values.categoryId,
        images: values.images.map((img) => img.url),
        hasVariants: values.hasVariants,
        priceRegular: values.priceRegular,
        priceDiscounted: values.priceDiscounted,
        stock: values.stock,
        variants: values.variants.map(variant => ({
          _id: variant._id, label: variant.label, priceRegular: variant.priceRegular,
          priceDiscounted: variant.priceDiscounted, stock: variant.stock, isEnabled: variant.isEnabled,
          imageUrl: postgresWorkspace
            ? values.images.find(image => image.url === variant.imageUrl)?.url ?? null
            : undefined,
        })),
        isEnabled: values.isEnabled,
      };
      return product ? adminShopApi.updateProduct(product._id, productInventoryEdit(product, payload)) : adminShopApi.createProduct(payload);
    },
    onSuccess: () => {
      saved.current = true;
      toast.success(product ? t('Product updated','পণ্য হালনাগাদ হয়েছে') : t('Product created','পণ্য তৈরি হয়েছে'));
      queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-products') });
      queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-dashboard-stats') });
      refreshCatalog(queryClient);
      onOpenChange(false);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not save product','পণ্য সংরক্ষণ করা যায়নি'))),
  });

  const onSubmit = form.handleSubmit(values => {
    if (!uploading && !mutation.isPending) mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={next => { if (!mutation.isPending) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto rounded-[24px] border-[#1a3d1a]/[0.06]">
        <DialogHeader>
          <DialogTitle className="font-poppins text-[#1a3d1a]">{product ? t('Edit Product','পণ্য সম্পাদনা') : t('Add Product','পণ্য যোগ করুন')}</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/70">{t('Product Name','পণ্যের নাম')}</FormLabel>
                  <FormControl>
                    <Input className={fieldInputClass} {...field} />
                  </FormControl>
                  <FormMessage translateError={translateError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/70">{t('Description','বিবরণ')}</FormLabel>
                  <FormControl>
                    <Textarea className="rounded-xl border-[#1a3d1a]/15" {...field} />
                  </FormControl>
                  <FormMessage translateError={translateError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="categoryId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/70">{t('Category','বিভাগ')}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className={fieldInputClass}>
                        <SelectValue placeholder={t('Select category','বিভাগ বাছাই করুন')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {categories.map((c) => (
                        <SelectItem key={c._id} value={c._id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage translateError={translateError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="images"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/70">{t('Product Image','পণ্যের ছবি')}</FormLabel>
                  <FormControl>
                    {/* react-hook-form's Zod-resolver typing loosens nested array-of-object
                       fields to optional properties even though productImageSchema requires
                       both; the actual form state is always fully populated. */}
                    <ProductImageUpload
                      value={field.value as ProductImageValue[]}
                      onChange={update => field.onChange(update(form.getValues('images') as ProductImageValue[]))}
                      onBusyChange={setUploading}
                      saved={saved}
                      disabled={mutation.isPending}
                    />
                  </FormControl>
                  <FormMessage translateError={translateError} />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="hasVariants"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2 space-y-0 bg-[#F7FFF8] rounded-xl px-3 py-2.5">
                  <FormControl>
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />
                  </FormControl>
                  <FormLabel className="!mt-0 text-[#1a3d1a]/80">{t('This product has variants (e.g. sizes)','পণ্যটির একাধিক ধরন আছে (যেমন আকার)')}</FormLabel>
                </FormItem>
              )}
            />

            {!hasVariants ? (
              <div className="grid grid-cols-3 gap-3">
                <FormField
                  control={form.control}
                  name="priceRegular"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[#1a3d1a]/70">{t('Regular Price','নিয়মিত মূল্য')}</FormLabel>
                      <FormControl>
                        <Input type="number" className={fieldInputClass} {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage translateError={translateError} />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="priceDiscounted"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[#1a3d1a]/70">{t('Discounted Price','ছাড়ের পর মূল্য')}</FormLabel>
                      <FormControl>
                        <Input type="number" className={fieldInputClass} {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage translateError={translateError} />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="stock"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[#1a3d1a]/70">{t('Stock','মজুত')}</FormLabel>
                      <FormControl>
                        <Input type="number" className={fieldInputClass} {...field} value={field.value ?? 0} />
                      </FormControl>
                      <FormMessage translateError={translateError} />
                    </FormItem>
                  )}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <FormLabel className="text-[#1a3d1a]/70">{t('Variants','ধরনগুলো')}</FormLabel>
                {fields.map((item, index) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 items-end bg-[#F7FFF8] rounded-xl p-3"
                  >
                    <FormField
                      control={form.control}
                      name={`variants.${index}.label`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-[#1a3d1a]/60">{t('Label','ধরনের নাম')}</FormLabel>
                          <FormControl>
                            <Input placeholder={t('Size 6','আকার ৬')} className="h-9 rounded-lg border-[#1a3d1a]/15 bg-white" {...field} />
                          </FormControl>
                          <FormMessage translateError={translateError} />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`variants.${index}.priceRegular`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-[#1a3d1a]/60">{t('Regular','নিয়মিত মূল্য')}</FormLabel>
                          <FormControl>
                            <Input type="number" className="h-9 rounded-lg border-[#1a3d1a]/15 bg-white" {...field} />
                          </FormControl>
                          <FormMessage translateError={translateError} />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`variants.${index}.priceDiscounted`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-[#1a3d1a]/60">{t('Discounted','ছাড়ের পর মূল্য')}</FormLabel>
                          <FormControl>
                            <Input type="number" className="h-9 rounded-lg border-[#1a3d1a]/15 bg-white" {...field} />
                          </FormControl>
                          <FormMessage translateError={translateError} />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`variants.${index}.stock`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs text-[#1a3d1a]/60">{t('Stock','মজুত')}</FormLabel>
                          <FormControl>
                            <Input type="number" className="h-9 rounded-lg border-[#1a3d1a]/15 bg-white" {...field} />
                          </FormControl>
                          <FormMessage translateError={translateError} />
                        </FormItem>
                      )}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="text-destructive hover:bg-red-50 rounded-full"
                      onClick={() => remove(index)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                    <FormField control={form.control} name={`variants.${index}.isEnabled`} render={({ field }) => (
                      <FormItem className="col-span-full flex items-center gap-2 space-y-0">
                        <FormControl><Checkbox checked={field.value !== false} onCheckedChange={checked => field.onChange(checked === true)} /></FormControl>
                        <FormLabel className="text-xs text-[#1a3d1a]/70">{t('Available on storefront','অনলাইন দোকানে পাওয়া যাবে')}</FormLabel>
                      </FormItem>
                    )} />
                    {postgresWorkspace && <FormField control={form.control} name={`variants.${index}.imageUrl`} render={({ field }) => (
                      <FormItem className="col-span-full">
                        <FormLabel className="text-xs">{t('Variant photo','ধরনের ছবি')}</FormLabel>
                        <FormControl>
                          <select className="block w-full rounded-md border bg-white px-2 py-1 text-sm"
                            value={gallery.some(image => image.url === field.value) ? field.value ?? '' : ''}
                            onChange={event => field.onChange(event.target.value || null)}>
                            <option value="">{t('Use the main product photo','পণ্যের প্রধান ছবি ব্যবহার করুন')}</option>
                            {gallery.map(({ url }, index) => <option key={url} value={url}>
                              {t('Gallery photo','গ্যালারির ছবি')} {(index + 1).toLocaleString(locale)}
                            </option>)}
                          </select>
                        </FormControl>
                      </FormItem>
                    )} />}
                  </div>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full border-[#1a3d1a]/15 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                  onClick={() => append({ label: '', priceRegular: 0, priceDiscounted: 0, stock: 0 })}
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" /> {t('Add Variant','ধরন যোগ করুন')}
                </Button>
              </div>
            )}

            <FormField
              control={form.control}
              name="isEnabled"
              render={({ field }) => (
                <FormItem className="flex items-center gap-2 space-y-0 bg-[#F7FFF8] rounded-xl px-3 py-2.5">
                  <FormControl>
                    <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />
                  </FormControl>
                  <FormLabel className="!mt-0 text-[#1a3d1a]/80">{t('Visible on the storefront (enabled)','অনলাইন দোকানে দেখান')}</FormLabel>
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button
                type="submit"
                disabled={mutation.isPending || uploading}
                className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
              >
                {mutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {t('Save Product','পণ্য সংরক্ষণ করুন')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};

export default ProductFormDialog;
