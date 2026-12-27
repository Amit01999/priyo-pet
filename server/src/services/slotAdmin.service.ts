import { Campaign, type CampaignDoc } from '../models/Campaign.model.js';
import { SlotBlock } from '../models/SlotBlock.model.js';
import { Appointment } from '../models/Appointment.model.js';
import type { UpdateCampaignConfigInput } from '../validators/campaign.validators.js';
import { Conflict, BadRequest, NotFound } from '../errors/httpErrors.js';
import { ERROR_CODES, type DayStatus } from '../config/constants.js';
import { assertSlotNumberInRange, assertValidCampaignDate, computeSlotTime, withCampaignSchedule } from './campaign.service.js';

export async function blockSlot(
  campaign: CampaignDoc,
  date: string,
  slotNumber: number,
  reason: string,
  blockedByAdminId: string
): Promise<void> {
  await withCampaignSchedule(String(campaign._id), async current => {
    assertValidCampaignDate(current, date);
    assertSlotNumberInRange(current, slotNumber);
    computeSlotTime(current, date, slotNumber);
    if (await Appointment.exists({ campaignId: current._id, appointmentDate: date, slotNumber, isActive: true })) {
      throw Conflict('This slot already has an active appointment. Cancel it first.', ERROR_CODES.SLOT_TAKEN);
    }
    await SlotBlock.findOneAndUpdate({ campaignId: current._id, date, slotNumber },
      { $set: { reason, blockedByAdminId } }, { upsert: true });
  });
}

export async function unblockSlot(campaignId: string, date: string, slotNumber: number): Promise<void> {
  await withCampaignSchedule(campaignId, async current => {
    assertValidCampaignDate(current, date);
    assertSlotNumberInRange(current, slotNumber);
    await SlotBlock.deleteOne({ campaignId, date, slotNumber });
  });
}

export async function setDayStatus(campaign: CampaignDoc, date: string, status: DayStatus): Promise<void> {
  await withCampaignSchedule(String(campaign._id), async current => {
    assertValidCampaignDate(current, date);
    await Campaign.updateOne({ _id: current._id }, { $set: { [`dayStatus.${date}`]: status } });
  });
}

export async function updateCampaignConfig(
  campaign: CampaignDoc,
  updates: UpdateCampaignConfigInput
): Promise<CampaignDoc> {
  return withCampaignSchedule(String(campaign._id), current => persistConfig(current, updates));
}

async function persistConfig(campaign: CampaignDoc, updates: UpdateCampaignConfigInput): Promise<CampaignDoc> {
  if (updates.slotDurationMinutes !== undefined && updates.slotDurationMinutes !== campaign.slotDurationMinutes &&
    (campaign.slotDurationLocked || await Appointment.exists({ campaignId: campaign._id }))) {
    throw Conflict(
      'Slot duration is locked because appointments already exist for this campaign.',
      ERROR_CODES.DURATION_LOCKED
    );
  }
  const proposed = { ...campaign, ...updates };
  if (proposed.registrationOpensAt >= proposed.registrationClosesAt) throw BadRequest('Registration must close after it opens');
  assertSlotNumberInRange(proposed, proposed.maxSlotsPerDay);
  computeSlotTime(proposed, proposed.dates[0], proposed.maxSlotsPerDay);

  if (updates.maxSlotsPerDay !== undefined && updates.maxSlotsPerDay < campaign.maxSlotsPerDay) {
    const overflowing = await Appointment.findOne({
      campaignId: campaign._id,
      isActive: true,
      slotNumber: { $gt: updates.maxSlotsPerDay },
    }).lean();
    if (overflowing) {
      throw Conflict(
        'Cannot reduce the daily slot limit below an already-booked slot number.',
        ERROR_CODES.CAPACITY_CONFLICT
      );
    }
    if (await SlotBlock.exists({ campaignId: campaign._id, slotNumber: { $gt: updates.maxSlotsPerDay } })) {
      throw Conflict('Unblock slots above the new daily limit before reducing capacity.', ERROR_CODES.CAPACITY_CONFLICT);
    }
  }

  const updated = await Campaign.findByIdAndUpdate(campaign._id, { $set: updates }, { new: true, runValidators: true }).lean<CampaignDoc>();
  if (!updated) throw NotFound('Campaign not found');
  return updated;
}
