import { useText } from '@/workspace/ui';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Plus, Trash2, Pencil, FolderTree } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import EmptyState from '@/components/admin/EmptyState';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import type { Category } from '@/lib/api/types';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

const AdminCategories = () => {
  const t = useText();
  const { privateKey } = useAdminAuth();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');

  const { data: categories, isLoading, isError, refetch } = useQuery({
    queryKey: privateKey('admin-shop-categories'),
    queryFn: adminShopApi.listCategoriesAdmin,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: privateKey('admin-shop-categories') });

  const saveMutation = useMutation({
    mutationKey: privateKey('saveMutation'),
    mutationFn: () =>
      editing ? adminShopApi.updateCategory(editing._id, { name }) : adminShopApi.createCategory({ name }),
    onSuccess: () => {
      toast.success(editing ? t('Category updated','বিভাগ হালনাগাদ হয়েছে') : t('Category created','বিভাগ তৈরি হয়েছে'));
      setDialogOpen(false);
      setName('');
      setEditing(null);
      invalidate();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not save category','বিভাগ সংরক্ষণ করা যায়নি'))),
  });

  const deleteMutation = useMutation({
    mutationKey: privateKey('deleteMutation'),
    mutationFn: (id: string) => adminShopApi.deleteCategory(id),
    onSuccess: () => {
      toast.success(t('Category deleted','বিভাগ মুছে ফেলা হয়েছে'));
      invalidate();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not delete category','বিভাগ মুছে ফেলা যায়নি'))),
  });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDialogOpen(true);
  };

  const openEdit = (category: Category) => {
    setEditing(category);
    setName(category.name);
    setDialogOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Categories','বিভাগ')}
        description={t('Organize your product catalog','পণ্যের বিভাগ সাজান')}
        actions={
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button
                size="sm"
                className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
                onClick={openCreate}
              >
                <Plus className="w-4 h-4 mr-1.5" /> {t('Add Category','বিভাগ যোগ করুন')}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editing ? t('Edit Category','বিভাগ সম্পাদনা') : t('Add Category','বিভাগ যোগ করুন')}</DialogTitle>
              </DialogHeader>
              <Input
                placeholder={t('Category name','বিভাগের নাম')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-10 rounded-xl border-[#1a3d1a]/15"
              />
              <DialogFooter>
                <Button
                  disabled={saveMutation.isPending || !name.trim()}
                  onClick={() => saveMutation.mutate()}
                  className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full"
                >
                  {saveMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  {t('Save','সংরক্ষণ')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        }
      />

      <SectionCard>
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-[#1a3d1a]" />
          </div>
        ) : isError ? <p role="alert">{t('Could not load categories.','বিভাগের তালিকা পাওয়া যায়নি।')} <Button variant="link" onClick={() => void refetch()}>{t('Retry','আবার চেষ্টা করুন')}</Button></p> : categories && categories.length > 0 ? (
          <div className="space-y-2">
            {categories.map((c) => (
              <div
                key={c._id}
                className="flex items-center justify-between p-3 border border-[#1a3d1a]/[0.06] rounded-2xl hover:border-[#1a3d1a]/[0.12] hover:bg-[#F7FFF8] transition-colors"
              >
                <span className="font-medium text-[#1a3d1a]">{c.name}</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full text-[#1a3d1a]/60 hover:text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                    aria-label={t("Edit Category","বিভাগ সম্পাদনা")} onClick={() => openEdit(c)}
                  >
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="rounded-full text-destructive hover:bg-red-50"
                    aria-label={t("Delete category","বিভাগ মুছে ফেলুন")} disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(c._id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState message={t('No categories found.','কোনো বিভাগ পাওয়া যায়নি।')} icon={FolderTree} />
        )}
      </SectionCard>
    </div>
  );
};

export default AdminCategories;
