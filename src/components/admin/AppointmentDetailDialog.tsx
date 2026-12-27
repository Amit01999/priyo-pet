import { formatBdt, formatDhakaDateTime } from '@/lib/commercialFormat';
import { useText, useLocale } from '@/workspace/ui';
import { accountState } from '@/pages/account/AccountLocale';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Trash2 } from 'lucide-react';
import type { Appointment, BookingStatus } from '@/lib/api/types';
import {
  ANIMAL_TYPE_OPTIONS,
  GENDER_OPTIONS,
  AGE_OPTIONS,
  HEALTH_STATUS_OPTIONS,
  HEAR_ABOUT_OPTIONS,
} from '@/lib/validation/campaignFormSchema';
import * as appointmentsApi from '@/lib/api/adminAppointments.api';
import { getApiErrorCode, getApiErrorMessage } from '@/lib/api/client';
import { STATUS_BADGE_CLASSES, PAYMENT_STATUS_BADGE_CLASSES } from './statusStyles';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { appointmentStatusActions, canDownloadTicket, canResolveAppointmentPayment } from '../../../server/src/domain/paymentWorkflow';

function labelFor(options: readonly { value: string; label: string }[], value?: string): string {
  return options.find((o) => o.value === value)?.label ?? value ?? '—';
}

interface AppointmentDetailDialogProps {
  slug: string;
  appointment: Appointment | null;
  onClose: () => void;
}

const AppointmentDetailDialog = ({ slug, appointment, onClose }: AppointmentDetailDialogProps) => {
  const t = useText(), locale = useLocale();
  const { privateKey } = useAdminAuth();
  const [notes, setNotes] = useState(appointment?.notes ?? '');
  const [showRejectReason, setShowRejectReason] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [downloadingTicket, setDownloadingTicket] = useState(false);
  const queryClient = useQueryClient();

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: privateKey('admin-appointments', slug) });
    queryClient.invalidateQueries({ queryKey: privateKey('admin-dashboard-stats', slug) });
  };

  const reportWorkflowError = (error: unknown, fallback: string) => {
    toast.error(getApiErrorMessage(error, fallback));
    if (['WORKFLOW_CONFLICT', 'PAYMENT_ALREADY_RESOLVED'].includes(getApiErrorCode(error) ?? '')) {
      invalidate();
      onClose();
    }
  };

  const statusMutation = useMutation({
    mutationKey: privateKey('statusMutation'),
    mutationFn: (status: BookingStatus) => appointmentsApi.updateAppointmentStatus(slug, appointment!._id, status),
    onSuccess: () => {
      toast.success(t('Status updated','অবস্থা হালনাগাদ হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => reportWorkflowError(err, t('Could not update status','অবস্থা বদলানো যায়নি')),
  });

  const notesMutation = useMutation({
    mutationKey: privateKey('notesMutation'),
    mutationFn: () => appointmentsApi.updateAppointmentNotes(slug, appointment!._id, notes),
    onSuccess: () => {
      toast.success(t('Notes saved','নোট সংরক্ষিত হয়েছে'));
      invalidate();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not save notes','নোট সংরক্ষণ করা যায়নি'))),
  });

  const verifyPaymentMutation = useMutation({
    mutationKey: privateKey('verifyPaymentMutation'),
    mutationFn: () => appointmentsApi.verifyPayment(slug, appointment!._id),
    onSuccess: () => {
      toast.success(t('Payment verified — appointment confirmed','পেমেন্ট যাচাই ও অ্যাপয়েন্টমেন্ট নিশ্চিত হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => reportWorkflowError(err, t('Could not verify payment','পেমেন্ট যাচাই করা যায়নি')),
  });

  const rejectPaymentMutation = useMutation({
    mutationKey: privateKey('rejectPaymentMutation'),
    mutationFn: () => appointmentsApi.rejectPayment(slug, appointment!._id, rejectReason || undefined),
    onSuccess: () => {
      toast.success(t('Payment rejected — appointment cancelled','পেমেন্ট প্রত্যাখ্যান ও অ্যাপয়েন্টমেন্ট বাতিল হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => reportWorkflowError(err, t('Could not reject payment','পেমেন্ট প্রত্যাখ্যান করা যায়নি')),
  });

  const deleteMutation = useMutation({
    mutationKey: privateKey('deleteMutation'),
    mutationFn: () => appointmentsApi.deleteAppointment(slug, appointment!._id),
    onSuccess: () => {
      toast.success(t('Appointment deleted','অ্যাপয়েন্টমেন্ট মুছে ফেলা হয়েছে'));
      invalidate();
      onClose();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, t('Could not delete appointment','অ্যাপয়েন্টমেন্ট মুছে ফেলা যায়নি'))),
  });

  const handleDownloadTicket = async () => {
    if (!appointment) return;
    setDownloadingTicket(true);
    try {
      const blob = await appointmentsApi.fetchTicketPdf(slug, appointment._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ticket-${appointment._id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, t('Could not download ticket','টিকিট ডাউনলোড করা যায়নি')));
    } finally {
      setDownloadingTicket(false);
    }
  };

  if (!appointment) return null;

  const rows: { label: string; value: string }[] = [
    { label: t('Guardian Name','অভিভাবকের নাম'), value: appointment.guardianName },
    { label: t('Mobile','মোবাইল'), value: appointment.mobileNumber },
    { label: t('Alternate Mobile','বিকল্প মোবাইল'), value: appointment.alternateMobileNumber || '—' },
    { label: t('Email','ইমেইল'), value: appointment.email },
    { label: t('Pet Name','পোষা প্রাণীর নাম'), value: appointment.petName },
    { label: t('Animal Type','প্রাণীর ধরন'), value: appointment.animalType.map((v) => labelFor(ANIMAL_TYPE_OPTIONS, v)).join(', ') },
    { label: t('Breed','জাত'), value: appointment.breed || '—' },
    { label: t('Gender','লিঙ্গ'), value: labelFor(GENDER_OPTIONS, appointment.gender) },
    { label: t('Age','বয়স'), value: labelFor(AGE_OPTIONS, appointment.age) },
    { label: t('Weight','ওজন'), value: appointment.weight },
    { label: t('Color/Markings','রং ও চিহ্ন'), value: appointment.colorMarkings },
    { label: t('Previous Vaccination Info','আগের টিকার তথ্য'), value: appointment.previousVaccinationInfo },
    { label: t('Current Health Status','বর্তমান স্বাস্থ্য'), value: labelFor(HEALTH_STATUS_OPTIONS, appointment.currentHealthStatus) },
    { label: t('Heard About Campaign','ক্যাম্পেইনের তথ্যের উৎস'), value: labelFor(HEAR_ABOUT_OPTIONS, appointment.hearAboutCampaign) },
    { label: t('Appointment','অ্যাপয়েন্টমেন্ট'), value: `${appointment.appointmentDate} · ${appointment.appointmentTime} (${t("Slot","স্লট")} #${appointment.slotNumber})` },
    { label: t('Source','উৎস'), value: appointment.source === 'admin-walkin' ? t('Walk-in (admin)','সরাসরি (প্রশাসন)') : t('Public form','ওয়েব ফরম') },
    { label: t('Submitted At','জমা দেওয়ার সময়'), value: formatDhakaDateTime(appointment.createdAt,locale) },
  ];

  const availableTransitions = appointmentStatusActions(appointment);
  const canReviewPayment = canResolveAppointmentPayment(appointment);
  const changing = statusMutation.isPending || verifyPaymentMutation.isPending ||
    rejectPaymentMutation.isPending || deleteMutation.isPending;

  return (
    <Dialog open={Boolean(appointment)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto rounded-[24px] border-[#1a3d1a]/[0.06]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-poppins text-[#1a3d1a]">
            {appointment.petName}
            <Badge className={STATUS_BADGE_CLASSES[appointment.bookingStatus]}>{accountState(appointment.bookingStatus,locale)}</Badge>
          </DialogTitle>
          <DialogDescription>{t('Full application details','আবেদনের বিবরণ')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2 bg-[#F7FFF8] rounded-2xl p-4 border border-[#1a3d1a]/[0.05]">
          {rows.map((row) => (
            <div key={row.label} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 text-sm">
              <span className="font-semibold text-[#1a3d1a]/50 sm:w-52 flex-shrink-0">{row.label}</span>
              <span className="text-[#1a3d1a] break-words">{row.value}</span>
            </div>
          ))}
        </div>

        <div className="border border-[#1a3d1a]/[0.06] rounded-2xl p-4 space-y-2 bg-white">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[#1a3d1a]/70">{t('Payment Information','পেমেন্টের তথ্য')}</span>
            <Badge className={PAYMENT_STATUS_BADGE_CLASSES[appointment.paymentStatus]}>
              {accountState(appointment.paymentStatus,locale)}
            </Badge>
          </div>
          <div className="space-y-1.5 text-sm">
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
              <span className="font-semibold text-[#1a3d1a]/50 sm:w-52 flex-shrink-0">{t('Method','পদ্ধতি')}</span>
              <span className="text-[#1a3d1a]">{appointment.paymentMethod}</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
              <span className="font-semibold text-[#1a3d1a]/50 sm:w-52 flex-shrink-0">{t('Amount','পরিমাণ')}</span>
              <span className="text-[#1a3d1a]">{formatBdt(appointment.paymentAmount,locale)}</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
              <span className="font-semibold text-[#1a3d1a]/50 sm:w-52 flex-shrink-0">{t('Reference Number','রেফারেন্স নম্বর')}</span>
              <span className="text-[#1a3d1a] break-words">{appointment.paymentReference}</span>
            </div>
            {appointment.verifiedAt && (
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-[#1a3d1a]/50 sm:w-52 flex-shrink-0">{t('Resolved At','সিদ্ধান্তের সময়')}</span>
                <span className="text-[#1a3d1a]">{formatDhakaDateTime(appointment.verifiedAt,locale)}</span>
              </div>
            )}
            {appointment.paymentRejectionReason && (
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-[#1a3d1a]/50 sm:w-52 flex-shrink-0">{t('Rejection Reason','প্রত্যাখ্যানের কারণ')}</span>
                <span className="text-[#1a3d1a] break-words">{appointment.paymentRejectionReason}</span>
              </div>
            )}
          </div>

          {canReviewPayment && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                size="sm"
                className="bg-[#1a3d1a] hover:bg-[#2a5a2a] rounded-full"
                disabled={changing}
                onClick={() => verifyPaymentMutation.mutate()}
              >
                {verifyPaymentMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {t('Verify Payment','পেমেন্ট যাচাই করুন')}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className="rounded-full"
                disabled={changing}
                onClick={() => setShowRejectReason((v) => !v)}
              >
                {t('Reject Payment','পেমেন্ট প্রত্যাখ্যান করুন')}
              </Button>
            </div>
          )}

          {canReviewPayment && showRejectReason && (
            <div className="pt-1 space-y-2">
              <Textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t('Reason for rejection (optional)','প্রত্যাখ্যানের কারণ (ঐচ্ছিক)')}
                disabled={changing}
                className="min-h-[60px] bg-white rounded-xl border-[#1a3d1a]/15"
              />
              <Button
                size="sm"
                variant="destructive"
                className="rounded-full"
                disabled={changing}
                onClick={() => rejectPaymentMutation.mutate()}
              >
                {rejectPaymentMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {t('Confirm Rejection','প্রত্যাখ্যান নিশ্চিত করুন')}
              </Button>
            </div>
          )}

          {canDownloadTicket(appointment) && (
            <div className="pt-1">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full border-[#1a3d1a]/15 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
                disabled={downloadingTicket || changing}
                onClick={handleDownloadTicket}
              >
                {downloadingTicket && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {t('Download Ticket PDF','টিকিটের PDF ডাউনলোড করুন')}
              </Button>
            </div>
          )}
        </div>

        <div>
          <label className="text-sm font-semibold text-[#1a3d1a]/70 mb-1.5 block">{t('Admin Notes','প্রশাসনিক নোট')}</label>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-[80px] rounded-xl border-[#1a3d1a]/15"
          />
          <Button
            size="sm"
            variant="outline"
            className="mt-2 rounded-full border-[#1a3d1a]/15 text-[#1a3d1a] hover:bg-[#1a3d1a]/5"
            disabled={notesMutation.isPending}
            onClick={() => notesMutation.mutate()}
          >
            {notesMutation.isPending && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            {t('Save Notes','নোট সংরক্ষণ করুন')}
          </Button>
        </div>

        <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {availableTransitions.map((status) => (
              <Button
                key={status}
                size="sm"
                disabled={changing}
                variant={status === 'Cancelled' ? 'destructive' : 'default'}
                className={`rounded-full ${status !== 'Cancelled' ? 'bg-[#1a3d1a] hover:bg-[#2a5a2a]' : ''}`}
                onClick={() => statusMutation.mutate(status)}
              >
                {t("Mark as","অবস্থা বদলান")} {accountState(status,locale)}
              </Button>
            ))}
          </div>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="destructive" className="rounded-full" disabled={changing}>
                {deleteMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                )}
                {t('Delete Appointment','অ্যাপয়েন্টমেন্ট মুছুন')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('Delete this appointment permanently?','এই অ্যাপয়েন্টমেন্ট স্থায়ীভাবে মুছবেন?')}</AlertDialogTitle>
                <AlertDialogDescription>
                   {locale==='bn-BD'? `${appointment.guardianName} এর পোষা প্রাণী ${appointment.petName} এর অ্যাপয়েন্টমেন্ট তালিকা, ড্যাশবোর্ড ও রপ্তানি থেকে সরবে। ${appointment.appointmentDate} তারিখের ${appointment.appointmentTime} স্লটটি আবার খালি হবে। এটি ফেরানো যাবে না।`:<>This removes {appointment.guardianName}'s appointment for {appointment.petName} completely —
                  it disappears from the list, dashboard stats, and exports, and its slot ({appointment.appointmentDate}
                  {' '}at {appointment.appointmentTime}) immediately becomes bookable by someone else. This cannot be
                  undone.</>}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('Cancel','বাতিল')}</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  disabled={changing}
                  onClick={() => deleteMutation.mutate()}
                >
                  {t('Delete Permanently','স্থায়ীভাবে মুছুন')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AppointmentDetailDialog;
