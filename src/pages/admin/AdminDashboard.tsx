import { useQuery } from '@tanstack/react-query';
import {
  Loader2,
  Users,
  Clock3,
  CheckCircle2,
  XCircle,
  CalendarCheck,
  Ban,
  Wallet,
  ShieldCheck,
  ShieldX,
  TicketCheck,
} from 'lucide-react';
import PageHeader from '@/components/admin/PageHeader';
import SectionCard from '@/components/admin/SectionCard';
import StatCard from '@/components/admin/StatCard';
import { useAdminCampaign } from '@/contexts/AdminCampaignContext';
import { fetchDashboardStats } from '@/lib/api/adminDashboard.api';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import {useLocale,useText} from '@/workspace/ui';
import {formatDhakaDate} from '@/lib/commercialFormat';

const AdminDashboard = () => {
  const t=useText(),locale=useLocale();
  const count=new Intl.NumberFormat(locale);
  const { privateKey } = useAdminAuth();
  const { selectedSlug } = useAdminCampaign();

  const { data, isLoading } = useQuery({
    queryKey: privateKey('admin-dashboard-stats', selectedSlug),
    queryFn: () => fetchDashboardStats(selectedSlug as string),
    enabled: Boolean(selectedSlug),
    refetchInterval: 30000,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
      </div>
    );
  }
  if (!selectedSlug) return <p>{t('Select a campaign to view its dashboard.','ড্যাশবোর্ড দেখতে একটি ক্যাম্পেইন নির্বাচন করুন।')}</p>;
  if (!data) return <p role="alert">{t('Could not load the campaign dashboard.','ক্যাম্পেইন ড্যাশবোর্ড লোড করা যায়নি।')}</p>;

  const remainingSlots = data.dayBreakdown.reduce((sum, day) => sum + day.remaining, 0);

  return (
    <div className="space-y-6">
      <PageHeader title={t("Dashboard","ক্যাম্পেইন ড্যাশবোর্ড")} description={t("Campaign booking activity at a glance","ক্যাম্পেইন বুকিংয়ের সারসংক্ষেপ")} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label={t("Total Applications","মোট আবেদন")} value={count.format(data.totalApplications)} icon={Users} accent="primary" />
        <StatCard label={t("Pending","অপেক্ষমাণ")} value={count.format(data.byStatus.Pending ?? 0)} icon={Clock3} accent="secondary" />
        <StatCard label={t("Approved Bookings","অনুমোদিত বুকিং")} value={count.format(data.byStatus.Confirmed ?? 0)} icon={CheckCircle2} accent="accent" />
        <StatCard label={t("Cancelled","বাতিল")} value={count.format(data.byStatus.Cancelled ?? 0)} icon={XCircle} accent="destructive" />
        <StatCard label={t("Completed","সম্পন্ন")} value={count.format(data.byStatus.Completed ?? 0)} icon={CalendarCheck} accent="primary" />
        <StatCard label={t("Today's Appointments","আজকের অ্যাপয়েন্টমেন্ট")} value={count.format(data.todaysAppointments)} icon={CalendarCheck} accent="secondary" />
        <StatCard
          label={t("Pending Verification","যাচাইয়ের অপেক্ষায়")}
          value={count.format(data.byPaymentStatus['Pending Verification'] ?? 0)}
          icon={Wallet}
          accent="secondary"
        />
        <StatCard label={t("Verified Payments","যাচাইকৃত পরিশোধ")} value={count.format(data.byPaymentStatus.Verified ?? 0)} icon={ShieldCheck} accent="accent" />
        <StatCard label={t("Rejected Payments","প্রত্যাখ্যাত পরিশোধ")} value={count.format(data.byPaymentStatus.Rejected ?? 0)} icon={ShieldX} accent="destructive" />
        <StatCard label={t("Remaining Slots","খালি সময়")} value={count.format(remainingSlots)} icon={TicketCheck} accent="primary" />
      </div>

      <SectionCard title={t("Slot Availability by Day","দিন অনুযায়ী খালি সময়")}>
        <div className="grid sm:grid-cols-2 gap-4">
          {data.dayBreakdown.map((day) => (
            <div
              key={day.date}
              className="border border-[#1a3d1a]/[0.06] rounded-2xl p-4 hover:border-[#1a3d1a]/[0.12] transition-colors"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="font-semibold text-[#1a3d1a]">{formatDhakaDate(day.date,locale)}</span>
                {day.remaining === 0 && (
                  <span className="text-xs font-semibold text-red-600 bg-red-50 rounded-full px-2.5 py-1 flex items-center gap-1">
                    <Ban className="w-3.5 h-3.5" /> {t("Full","পূর্ণ")}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 text-center text-sm">
                <div>
                  <div className="font-bold text-[#1a3d1a]">{count.format(day.capacity)}</div>
                  <div className="text-[#1a3d1a]/45 text-xs">{t("Capacity","ধারণক্ষমতা")}</div>
                </div>
                <div>
                  <div className="font-bold text-[#1a3d1a]">{count.format(day.booked)}</div>
                  <div className="text-[#1a3d1a]/45 text-xs">{t("Booked","বুক করা")}</div>
                </div>
                <div>
                  <div className="font-bold text-red-600">{count.format(day.blocked)}</div>
                  <div className="text-[#1a3d1a]/45 text-xs">{t("Blocked","বন্ধ")}</div>
                </div>
                <div>
                  <div className="font-bold text-[#E86A10]">{count.format(day.remaining)}</div>
                  <div className="text-[#1a3d1a]/45 text-xs">{t("Available","খালি")}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
};

export default AdminDashboard;
