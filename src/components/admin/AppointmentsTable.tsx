import { useText, useLocale } from '@/workspace/ui';
import { accountState } from '@/pages/account/AccountLocale';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Eye } from 'lucide-react';
import type { Appointment } from '@/lib/api/types';
import EmptyState from './EmptyState';
import { STATUS_BADGE_CLASSES, PAYMENT_STATUS_BADGE_CLASSES } from './statusStyles';
import { formatDhakaDate } from '@/lib/commercialFormat';

interface AppointmentsTableProps {
  appointments: Appointment[];
  onView: (appointment: Appointment) => void;
}

const AppointmentsTable = ({ appointments, onView }: AppointmentsTableProps) => {
  const t = useText(), locale = useLocale();
  if (appointments.length === 0) {
    return <EmptyState message={t("No applications found.","কোনো আবেদন পাওয়া যায়নি।")} />;
  }

  return (
    <div className="overflow-x-auto -mx-1">
      <Table className="whitespace-nowrap">
        <TableHeader>
          <TableRow className="hover:bg-transparent border-[#1a3d1a]/[0.06]">
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Applicant Name','আবেদনকারীর নাম')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Phone','ফোন')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Pet Name','পোষা প্রাণীর নাম')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Date','তারিখ')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Time','সময়')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Status','অবস্থা')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Payment','পেমেন্ট')}</TableHead>
            <TableHead className="text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Submitted','জমা দেওয়ার তারিখ')}</TableHead>
            <TableHead className="text-right text-[#1a3d1a]/50 font-semibold text-xs uppercase tracking-wide">{t('Actions','পদক্ষেপ')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {appointments.map((appointment) => (
            <TableRow key={appointment._id} className="border-[#1a3d1a]/[0.05] hover:bg-[#F7FFF8] transition-colors">
              <TableCell className="font-medium text-[#1a3d1a]">{appointment.guardianName}</TableCell>
              <TableCell className="text-[#1a3d1a]/70">{appointment.mobileNumber}</TableCell>
              <TableCell className="text-[#1a3d1a]/70">{appointment.petName}</TableCell>
              <TableCell className="text-[#1a3d1a]/70">{appointment.appointmentDate}</TableCell>
              <TableCell className="text-[#1a3d1a]/70">{appointment.appointmentTime}</TableCell>
              <TableCell>
                <Badge className={STATUS_BADGE_CLASSES[appointment.bookingStatus]}>{accountState(appointment.bookingStatus,locale)}</Badge>
              </TableCell>
              <TableCell>
                <Badge className={PAYMENT_STATUS_BADGE_CLASSES[appointment.paymentStatus]}>
                  {accountState(appointment.paymentStatus,locale)}
                </Badge>
              </TableCell>
              <TableCell className="text-[#1a3d1a]/45 text-sm">
                {formatDhakaDate(appointment.createdAt,locale)}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-[#1a3d1a]/70 hover:text-[#1a3d1a] hover:bg-[#1a3d1a]/5 rounded-full"
                  onClick={() => onView(appointment)}
                >
                  <Eye className="w-4 h-4 mr-1.5" /> {t('View','দেখুন')}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};

export default AppointmentsTable;
