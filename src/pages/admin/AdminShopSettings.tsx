import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import * as adminShopApi from '@/lib/api/adminShop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { parseDeliveryCharge } from '@/lib/commercialFormat';
import {useText} from '@/workspace/ui';

const AdminShopSettings = ({embedded=false}:{embedded?:boolean}) => {
  const t=useText();
  const { privateKey } = useAdminAuth();
  const { privateKey: customerKey } = useCustomerAuth();
  const queryClient = useQueryClient();
  const [deliveryCharge, setDeliveryCharge] = useState('');

  const { data, isLoading, isError, refetch } = useQuery({ queryKey: privateKey('admin-shop-settings'), queryFn: adminShopApi.getShopSettings });
  const amount = parseDeliveryCharge(deliveryCharge);
  const valid = amount !== undefined;

  useEffect(() => {
    if (data) setDeliveryCharge(String(data.deliveryChargeBdt));
  }, [data]);

  const mutation = useMutation({
    mutationKey: privateKey('AdminShopSettings'),
    mutationFn: (charge: number) => adminShopApi.updateShopSettings(charge),
    onSuccess: (settings) => {
      toast.success(t('Settings updated','সেটিংস সংরক্ষণ করা হয়েছে'));
      queryClient.setQueryData(privateKey('admin-shop-settings'), settings);
      void queryClient.invalidateQueries({ queryKey: ['shop-payment-info'] });
      void queryClient.invalidateQueries({ queryKey: customerKey('cart') });
    },
    onError: (err) => toast.error(t(getApiErrorMessage(err,'Could not update settings'),'সেটিংস সংরক্ষণ করা যায়নি।')),
  });

  return (
    <div className="space-y-6 max-w-md">
      {embedded?<h3 className="font-semibold">{t('Shop delivery charge','দোকানের ডেলিভারি চার্জ')}</h3>:
        <PageHeader title={t('Shop Settings','দোকানের সেটিংস')} description={t('Store-wide configuration','দোকানের সাধারণ সেটিংস')} />}

      <SectionCard>
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="w-6 h-6 animate-spin text-[#1a3d1a]" />
          </div>
        ) : isError ? <p role="alert">{t('Could not load settings.','সেটিংস লোড করা যায়নি।')}{' '}
          <Button variant="link" onClick={() => void refetch()}>{t('Retry','আবার চেষ্টা করুন')}</Button></p> : (
          <div className="space-y-4">
            <div>
              <label htmlFor="delivery-charge" className="text-sm font-semibold text-[#1a3d1a]/70 mb-1.5 block">
                {t('Delivery charge (BDT)','ডেলিভারি চার্জ (টাকা)')}</label>
              <Input
                type="number"
                id="delivery-charge"
                step="any"
                aria-invalid={!valid}
                value={deliveryCharge}
                onChange={(e) => setDeliveryCharge(e.target.value)}
                min={0}
                className="h-10 rounded-xl border-[#1a3d1a]/15"
              />
            </div>
            <Button
              disabled={mutation.isPending || !valid || !data}
              className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
              onClick={() => { if (amount !== undefined) mutation.mutate(amount); }}
            >
              {mutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
              {t('Save','সংরক্ষণ করুন')}
            </Button>
          </div>
        )}
      </SectionCard>
    </div>
  );
};

export default AdminShopSettings;
