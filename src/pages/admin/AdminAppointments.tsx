import { useText, useLocale } from '@/workspace/ui';
import { accountState } from '@/pages/account/AccountLocale';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Loader2, Search, Download } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import ListPager from '@/components/ListPager';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import AppointmentsTable from '@/components/admin/AppointmentsTable';
import AppointmentDetailDialog from '@/components/admin/AppointmentDetailDialog';
import { useAdminCampaign } from '@/contexts/AdminCampaignContext';
import * as appointmentsApi from '@/lib/api/adminAppointments.api';
import type { Appointment, BookingStatus, PaymentStatus } from '@/lib/api/types';
import { getApiErrorMessage } from '@/lib/api/client';
import { useAdminAuth } from '@/contexts/AdminAuthContext';

const STATUS_FILTERS: (BookingStatus | 'all')[] = ['all', 'Pending', 'Confirmed', 'Cancelled', 'Completed'];
const PAYMENT_STATUS_FILTERS: (PaymentStatus | 'all')[] = ['all', 'Pending Verification', 'Verified', 'Rejected'];

const AdminAppointments = () => {
  const t = useText(), locale = useLocale();
  const { privateKey } = useAdminAuth();
  const { selectedSlug } = useAdminCampaign();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<BookingStatus | 'all'>('all');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | 'all'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [exporting, setExporting] = useState(false);
  const queryClient = useQueryClient();

  const filters = {
    search: search || undefined,
    status: status === 'all' ? undefined : status,
    paymentStatus: paymentStatus === 'all' ? undefined : paymentStatus,
    date: dateFilter || undefined,
  };
  const params = { ...filters, page, limit: 20 };

  const { data, isLoading, isError } = useQuery({
    queryKey: privateKey('admin-appointments', selectedSlug, params),
    queryFn: () => appointmentsApi.listAppointments(selectedSlug as string, params),
    enabled: Boolean(selectedSlug),
  });

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!selectedSlug) return;
    setExporting(true);
    try {
      const blob = await appointmentsApi.exportAppointmentsUrl(selectedSlug, format, filters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `appointments-${selectedSlug}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Export failed','ফাইল রপ্তানি করা যায়নি')));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Applications','আবেদন')}
        description={t('Review and manage campaign appointment submissions','ক্যাম্পেইনের অ্যাপয়েন্টমেন্টের আবেদন দেখুন ও পরিচালনা করুন')}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={exporting}
              onClick={() => handleExport('csv')}
              className="rounded-full border-[#1a3d1a]/15 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
            >
              <Download className="w-4 h-4 mr-1.5" /> CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={exporting}
              onClick={() => handleExport('xlsx')}
              className="rounded-full border-[#1a3d1a]/15 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
            >
              <Download className="w-4 h-4 mr-1.5" /> Excel
            </Button>
          </>
        }
      />

      <SectionCard className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#1a3d1a]/40" />
          <Input
            placeholder={t('Search by name, phone, pet, or payment reference...','নাম, ফোন, পোষা প্রাণী বা পেমেন্ট রেফারেন্স…')}
            className="pl-9 h-10 rounded-xl border-[#1a3d1a]/15"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value as BookingStatus | 'all');
            setPage(1);
          }}
        >
          <SelectTrigger className="w-40 h-10 rounded-xl border-[#1a3d1a]/15">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s} value={s}>
                {s === 'all' ? t('All statuses','সব অবস্থা') : accountState(s,locale)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={paymentStatus}
          onValueChange={(value) => {
            setPaymentStatus(value as PaymentStatus | 'all');
            setPage(1);
          }}
        >
          <SelectTrigger className="w-48 h-10 rounded-xl border-[#1a3d1a]/15">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAYMENT_STATUS_FILTERS.map((s) => (
              <SelectItem key={s} value={s}>
                {s === 'all' ? t('All payment statuses','পেমেন্টের সব অবস্থা') : accountState(s,locale)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          className="w-44 h-10 rounded-xl border-[#1a3d1a]/15"
          value={dateFilter}
          onChange={(e) => {
            setDateFilter(e.target.value);
            setPage(1);
          }}
        />
      </SectionCard>

      <SectionCard>
        {isError ? <p role="alert">{t('Could not load appointments.','অ্যাপয়েন্টমেন্ট পাওয়া যায়নি।')}</p> : isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
          </div>
        ) : (
          <>
            <AppointmentsTable appointments={data?.data ?? []} onView={setSelectedAppointment} />
            {data && <ListPager page={data.page} pages={data.totalPages} onPage={setPage} bengali={locale==='bn-BD'} />}
          </>
        )}
      </SectionCard>

      {selectedSlug && (
        <AppointmentDetailDialog
          slug={selectedSlug}
          appointment={selectedAppointment}
          onClose={() => {
            setSelectedAppointment(null);
            queryClient.invalidateQueries({ queryKey: privateKey('admin-appointments', selectedSlug) });
          }}
        />
      )}
    </div>
  );
};

export default AdminAppointments;
