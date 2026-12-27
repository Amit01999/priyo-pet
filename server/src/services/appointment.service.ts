import { Appointment, type AppointmentDoc } from '../models/Appointment.model.js';
import { Campaign, type CampaignDoc } from '../models/Campaign.model.js';
import { SlotBlock } from '../models/SlotBlock.model.js';
import type { CreateAppointmentInput, ListAppointmentsQuery } from '../validators/appointment.validators.js';
import {
  assertDayOpen,
  assertRegistrationOpen,
  assertSlotNumberInRange,
  assertValidCampaignDate,
  computeSlotTime,
  withCampaignSchedule,
} from './campaign.service.js';
import { Conflict, NotFound, BadRequest } from '../errors/httpErrors.js';
import {
  ERROR_CODES,
  PAYMENT_AMOUNT_BDT,
  type AppointmentSource,
  type BookingStatus,
} from '../config/constants.js';
import { buildPageResult, type PageResult } from '../utils/pagination.js';
import { notificationProvider } from '../notifications/index.js';
import { notifyAfterCommit } from '../notifications/afterCommit.js';
import { appointmentStatusActions } from '../domain/paymentWorkflow.js';

const CONSENT_TEXT_VERSION = 1;

interface CreateOptions {
  source: AppointmentSource;
}

export async function createAppointment(
  campaign: CampaignDoc,
  input: CreateAppointmentInput,
  options: CreateOptions
): Promise<AppointmentDoc> {
  const saved = await withCampaignSchedule(String(campaign._id), current => insertAppointment(current, input, options));
  await notifyAfterCommit('appointment received', String(saved._id), () => notificationProvider.sendBookingConfirmation(saved));
  return saved;
}

async function insertAppointment(campaign: CampaignDoc, input: CreateAppointmentInput, options: CreateOptions): Promise<AppointmentDoc> {
  assertValidCampaignDate(campaign, input.appointmentDate);
  assertSlotNumberInRange(campaign, input.slotNumber);

  if (options.source === 'public') {
    assertRegistrationOpen(campaign);
    assertDayOpen(campaign, input.appointmentDate);
  }

  const slotTime = computeSlotTime(campaign, input.appointmentDate, input.slotNumber);
  if (options.source === 'public' && slotTime.isPast) {
    throw Conflict('That slot time has already passed', ERROR_CODES.SLOT_TIME_PASSED);
  }

  const blocked = await SlotBlock.findOne({
    campaignId: campaign._id,
    date: input.appointmentDate,
    slotNumber: input.slotNumber,
  }).lean();
  if (blocked) {
    throw Conflict('That slot is currently blocked by the organizers', ERROR_CODES.SLOT_BLOCKED);
  }

  try {
    const appointment = await Appointment.create({
      campaignId: campaign._id,
      guardianName: input.guardianName,
      mobileNumber: input.mobileNumber,
      alternateMobileNumber: input.alternateMobileNumber,
      email: input.email,
      petName: input.petName,
      animalType: input.animalType,
      breed: input.breed,
      gender: input.gender,
      age: input.age,
      weight: input.weight,
      colorMarkings: input.colorMarkings,
      previousVaccinationInfo: input.previousVaccinationInfo,
      currentHealthStatus: input.currentHealthStatus,
      hearAboutCampaign: input.hearAboutCampaign,
      consentAcknowledged: input.consentAcknowledged,
      consentTextVersion: CONSENT_TEXT_VERSION,
      appointmentDate: input.appointmentDate,
      appointmentTime: slotTime.startTime,
      slotNumber: input.slotNumber,
      bookingStatus: 'Pending',
      source: options.source,
      isActive: true,
      paymentMethod: 'bKash',
      paymentAmount: PAYMENT_AMOUNT_BDT,
      paymentReference: input.paymentReference,
      paymentConfirmedByUser: input.paymentConfirmedByUser,
      paymentStatus: 'Pending Verification',
    });

    if (!campaign.slotDurationLocked) {
      await Campaign.updateOne({ _id: campaign._id }, { $set: { slotDurationLocked: true } });
    }

    return appointment.toObject() as unknown as AppointmentDoc;
  } catch (err) {
    throw mapDuplicateKeyError(err);
  }
}

function mapDuplicateKeyError(err: unknown): Error {
  const mongoErr = err as { code?: number; keyPattern?: Record<string, number> };
  if (mongoErr?.code === 11000) {
    if (mongoErr.keyPattern && 'slotNumber' in mongoErr.keyPattern) {
      return Conflict('That slot was just booked by someone else — please choose another.', ERROR_CODES.SLOT_TAKEN);
    }
    if (mongoErr.keyPattern && 'petName' in mongoErr.keyPattern) {
      return Conflict(
        'An active appointment already exists for this pet and mobile number.',
        ERROR_CODES.DUPLICATE_APPOINTMENT
      );
    }
    if (mongoErr.keyPattern && 'paymentReference' in mongoErr.keyPattern) {
      return Conflict(
        'This bKash reference number has already been used on another active appointment.',
        ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE
      );
    }
    return Conflict('This appointment could not be booked due to a conflict.', ERROR_CODES.SLOT_TAKEN);
  }
  return err as Error;
}

export function buildAppointmentFilter(campaignId: string, query: Pick<ListAppointmentsQuery, 'status' | 'paymentStatus' | 'date' | 'search'>) {
  const filter: Record<string, unknown> = { campaignId };
  if (query.status) filter.bookingStatus = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.date) filter.appointmentDate = query.date;
  if (query.search) {
    const match = { $regex: escapeRegex(query.search), $options: 'i' };
    filter.$or = ['guardianName', 'petName', 'mobileNumber', 'alternateMobileNumber', 'email', 'breed', 'animalType', 'paymentReference']
      .map(field => ({ [field]: match }));
  }
  return filter;
}

export function appointmentSort(query: Pick<ListAppointmentsQuery, 'sortBy' | 'sortOrder'>): Record<string, 1 | -1> {
  const direction = query.sortOrder === 'asc' ? 1 : -1;
  return { [query.sortBy]: direction, _id: direction };
}

export async function listAppointments(campaignId: string, query: ListAppointmentsQuery): Promise<PageResult<AppointmentDoc>> {
  const filter = buildAppointmentFilter(campaignId, query);
  const sort = appointmentSort(query);
  const skip = (query.page - 1) * query.limit;

  const [data, total] = await Promise.all([
    Appointment.find(filter).sort(sort).skip(skip).limit(query.limit).lean<AppointmentDoc[]>(),
    Appointment.countDocuments(filter),
  ]);

  return buildPageResult(data, total, query.page, query.limit);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function appointmentFilter(campaignId: string, id: string) {
  if (!/^[a-f\d]{24}$/i.test(id)) throw NotFound('Appointment not found');
  return { campaignId, _id: id };
}

export async function getAppointmentById(campaignId: string, id: string): Promise<AppointmentDoc> {
  const appointment = await Appointment.findOne(appointmentFilter(campaignId, id)).lean<AppointmentDoc>();
  if (!appointment) throw NotFound('Appointment not found');
  return appointment;
}

export async function updateAppointmentStatus(campaignId: string, id: string, nextStatus: BookingStatus): Promise<AppointmentDoc> {
  const current = await getAppointmentById(campaignId, id);
  if (!appointmentStatusActions(current).includes(nextStatus)) {
    throw BadRequest(`Cannot move an appointment from ${current.bookingStatus} to ${nextStatus} with its current payment status`, {
      bookingStatus: [`Illegal transition: ${current.bookingStatus} -> ${nextStatus}`],
    });
  }

  const update = () => updateAppointmentWorkflow(current, {
    bookingStatus: nextStatus, isActive: nextStatus !== 'Cancelled',
  });
  const saved = current.bookingStatus === 'Cancelled'
    ? await withCampaignSchedule(campaignId, async campaign => {
      await assertReopenCapacity(campaign, current);
      return update();
    })
    : await update();
  await notifyAfterCommit('appointment status change', id, () => notificationProvider.sendStatusChange(saved, current.bookingStatus));
  return saved;
}

async function assertReopenCapacity(campaign: CampaignDoc, appointment: AppointmentDoc): Promise<void> {
  const { appointmentDate, slotNumber } = appointment;
  assertValidCampaignDate(campaign, appointmentDate);
  assertSlotNumberInRange(campaign, slotNumber);
  assertDayOpen(campaign, appointmentDate);
  if (computeSlotTime(campaign, appointmentDate, slotNumber).isPast) {
    throw Conflict('That slot time has already passed', ERROR_CODES.SLOT_TIME_PASSED);
  }
  if (await SlotBlock.exists({ campaignId: campaign._id, date: appointmentDate, slotNumber })) {
    throw Conflict('That slot is currently blocked by the organizers', ERROR_CODES.SLOT_BLOCKED);
  }
}

export async function updateAppointmentWorkflow(current: AppointmentDoc, changes: Record<string, unknown>): Promise<AppointmentDoc> {
  try {
    const saved = await Appointment.findOneAndUpdate(
      {
        ...appointmentFilter(String(current.campaignId), String(current._id)),
        bookingStatus: current.bookingStatus,
        paymentStatus: current.paymentStatus ?? { $exists: false },
        isActive: current.isActive ?? { $exists: false },
        __v: current.__v ?? { $exists: false },
      },
      { $set: changes, $inc: { __v: 1 } },
      { new: true, runValidators: true }
    ).lean<AppointmentDoc>();
    if (!saved) throw Conflict('The appointment changed. Reload it before trying again.', ERROR_CODES.WORKFLOW_CONFLICT);
    return saved;
  } catch (err) {
    throw mapDuplicateKeyError(err);
  }
}

export async function updateAppointmentNotes(campaignId: string, id: string, notes: string): Promise<AppointmentDoc> {
  const appointment = await Appointment.findOneAndUpdate(
    appointmentFilter(campaignId, id), { $set: { notes } }, { new: true }
  ).lean<AppointmentDoc>();
  if (!appointment) throw NotFound('Appointment not found');
  return appointment;
}

export async function deleteAppointment(campaignId: string, id: string): Promise<void> {
  const result = await Appointment.findOneAndDelete(appointmentFilter(campaignId, id));
  if (!result) throw NotFound('Appointment not found');
}
