import { useText } from '@/workspace/ui';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Lock, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import SlotGrid from '@/components/campaign/SlotGrid';
import { useAdminCampaign } from '@/contexts/AdminCampaignContext';
import { fetchCampaign } from '@/lib/api/publicCampaign.api';
import * as slotsApi from '@/lib/api/adminSlots.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

const AdminSlots = () => {
  const t = useText();
  const { privateKey } = useAdminAuth();
  const { selectedSlug } = useAdminCampaign();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [pendingSlot, setPendingSlot] = useState<number | null>(null);
  const [maxSlotsInput, setMaxSlotsInput] = useState('');
  const queryClient = useQueryClient();

  const { data: campaign } = useQuery({
    queryKey: ['public-campaign', selectedSlug],
    queryFn: () => fetchCampaign(selectedSlug as string),
    enabled: Boolean(selectedSlug),
  });

  const activeDate = selectedDate && campaign?.dates.includes(selectedDate) ? selectedDate : campaign?.dates[0] ?? null;

  const { data: slotsResult, isLoading, isError, refetch } = useQuery({
    queryKey: privateKey('admin-slots', selectedSlug, activeDate),
    queryFn: () => slotsApi.fetchAdminSlots(selectedSlug as string, activeDate as string),
    enabled: Boolean(selectedSlug && activeDate),
  });

  const invalidateSlots = () => {
    queryClient.invalidateQueries({ queryKey: privateKey('admin-slots', selectedSlug, activeDate) });
    queryClient.invalidateQueries({ queryKey: ['public-slots', selectedSlug, activeDate] });
    queryClient.invalidateQueries({ queryKey: privateKey('admin-dashboard-stats', selectedSlug) });
  };

  const handleBlock = async (slotNumber: number) => {
    if (!selectedSlug || !activeDate) return;
    setPendingSlot(slotNumber);
    try {
      await slotsApi.blockSlot(selectedSlug, activeDate, slotNumber, 'Blocked by admin');
      toast.success(t(`Slot #${slotNumber} blocked`,`${slotNumber} নম্বর স্লট বন্ধ হয়েছে`));
      invalidateSlots();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Could not block slot','স্লট বন্ধ করা যায়নি')));
    } finally {
      setPendingSlot(null);
    }
  };

  const handleUnblock = async (slotNumber: number) => {
    if (!selectedSlug || !activeDate) return;
    setPendingSlot(slotNumber);
    try {
      await slotsApi.unblockSlot(selectedSlug, activeDate, slotNumber);
      toast.success(t(`Slot #${slotNumber} unblocked`,`${slotNumber} নম্বর স্লট খোলা হয়েছে`));
      invalidateSlots();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Could not unblock slot','স্লট খোলা যায়নি')));
    } finally {
      setPendingSlot(null);
    }
  };

  const handleDayStatus = async (status: 'open' | 'closed') => {
    if (!selectedSlug || !activeDate) return;
    try {
      await slotsApi.updateDayStatus(selectedSlug, activeDate, status);
      toast.success(t(`Day marked ${status}`,status==="open"?"দিনটি খোলা হয়েছে":"দিনটি বন্ধ হয়েছে"));
      queryClient.invalidateQueries({ queryKey: ['public-campaign', selectedSlug] });
      invalidateSlots();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Could not update day status','দিনের অবস্থা বদলানো যায়নি')));
    }
  };

  const handleUpdateMaxSlots = async () => {
    if (!selectedSlug || !maxSlotsInput) return;
    try {
      await slotsApi.updateCampaignConfig(selectedSlug, { maxSlotsPerDay: Number(maxSlotsInput) });
      toast.success(t('Daily slot limit updated','দৈনিক স্লটের সীমা হালনাগাদ হয়েছে'));
      queryClient.invalidateQueries({ queryKey: ['public-campaign', selectedSlug] });
      invalidateSlots();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Could not update slot limit','স্লটের সীমা হালনাগাদ করা যায়নি')));
    }
  };

  if (!campaign) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }

  const dayStatus = campaign.dayStatus[activeDate ?? ''] ?? 'open';

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Slot Management','স্লট পরিচালনা')}
        description={t('Block, unblock, and manage daily booking capacity','স্লট বন্ধ বা খুলুন এবং দৈনিক বুকিংয়ের সীমা ঠিক করুন')}
        actions={
          <Select value={activeDate ?? undefined} onValueChange={setSelectedDate}>
            <SelectTrigger className="w-48 h-10 rounded-xl border-[#1a3d1a]/15">
              <SelectValue placeholder={t('Select date','তারিখ বাছাই করুন')} />
            </SelectTrigger>
            <SelectContent>
              {campaign.dates.map((date) => (
                <SelectItem key={date} value={date}>
                  {date}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <SectionCard
        title={`${activeDate} — ${slotsResult?.remaining ?? '—'} / ${slotsResult?.total ?? campaign.maxSlotsPerDay} ${t("available","ফাঁকা")}`}
        actions={
          <Button
            size="sm"
            variant={dayStatus === 'open' ? 'destructive' : 'default'}
            className={`rounded-full ${dayStatus === 'closed' ? 'bg-[#1a3d1a] hover:bg-[#2a5a2a]' : ''}`}
            onClick={() => handleDayStatus(dayStatus === 'open' ? 'closed' : 'open')}
          >
            {dayStatus === 'open' ? (
              <>
                <Lock className="w-4 h-4 mr-1.5" /> {t('Close Day','দিনটি বন্ধ করুন')}
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4 mr-1.5" /> {t('Open Day','দিনটি খুলুন')}
              </>
            )}
          </Button>
        }
      >
        {isError ? <p role="alert">{t("Could not load slot availability.","স্লটের তথ্য পাওয়া যায়নি।")} <Button variant="link" onClick={() => void refetch()}>{t('Retry','আবার চেষ্টা করুন')}</Button></p>
          : isLoading || !slotsResult ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
          </div>
        ) : (
          <SlotGrid
            mode="manage"
            slots={slotsResult.slots}
            onBlock={handleBlock}
            onUnblock={handleUnblock}
            pendingSlot={pendingSlot}
          />
        )}
      </SectionCard>

      <SectionCard title={t('Campaign Configuration','ক্যাম্পেইন সেটিংস')}>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="text-sm font-semibold text-[#1a3d1a]/70 mb-1.5 block">{t('Daily slot limit','প্রতিদিনের স্লটের সীমা')}</label>
            <Input
              type="number"
              min={1}
              placeholder={String(campaign.maxSlotsPerDay)}
              value={maxSlotsInput}
              onChange={(e) => setMaxSlotsInput(e.target.value)}
              className="w-32 h-10 rounded-xl border-[#1a3d1a]/15"
            />
          </div>
          <Button
            onClick={handleUpdateMaxSlots}
            className="h-10 bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
          >
            {t('Update','হালনাগাদ করুন')}
          </Button>
          <p className="text-xs text-[#1a3d1a]/45 w-full">
            {t(`Slot duration (${campaign.slotDurationMinutes} min) can only be changed while no appointments exist yet for this campaign.`,
              `এই ক্যাম্পেইনে কোনো অ্যাপয়েন্টমেন্ট না থাকলে স্লটের সময় (${campaign.slotDurationMinutes} মিনিট) পরিবর্তন করা যাবে।`)}
          </p>
        </div>
      </SectionCard>
    </div>
  );
};

export default AdminSlots;
