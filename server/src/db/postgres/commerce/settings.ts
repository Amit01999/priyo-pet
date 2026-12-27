import { eq } from 'drizzle-orm';
import {
  accountFor,
  bdt,
  commerceWrite,
  poisha,
  revision,
  type CommerceRepository,
  type CommerceSession,
  type Scope,
} from './repository.js';

export const defaultSettingsId = '000000000000000000000001';
export const defaultDeliveryMinor = 6000n;

export async function shopSettings({ db, t }: Scope, lock = false) {
  const [existing] = await db.select().from(t.settings).where(eq(t.settings.slot, 1));
  if (!existing)
    await db
      .insert(t.settings)
      .values({ publicId: defaultSettingsId, deliveryMinor: defaultDeliveryMinor })
      .onConflictDoNothing();
  const query = db.select().from(t.settings).where(eq(t.settings.slot, 1));
  const [row] = await (lock ? query.for('update') : query);
  return row;
}

function view(row: Awaited<ReturnType<typeof shopSettings>>) {
  return {
    _id: row.publicId,
    deliveryChargeBdt: bdt(row.deliveryMinor),
    revision: row.revision,
    createdAt: row.createdAt || undefined,
    updatedAt: row.updatedAt || undefined,
  };
}

export function commerceSettings(repository: CommerceRepository, options: {readOnly?:boolean} = {}) {
  return {
    read: () => options.readOnly ? repository.read(async ({ db, t }) => {
      const [row] = await db.select().from(t.settings).where(eq(t.settings.slot, 1));
      return row ? view(row) : { _id: defaultSettingsId, deliveryChargeBdt: bdt(defaultDeliveryMinor), revision: 0 };
    }) : commerceWrite(repository, async (tx) => view(await shopSettings(tx))),
    update: (staff: CommerceSession, input: string | number, expected?: number) =>
      commerceWrite(repository, async (tx) => {
        await accountFor(tx, staff, 'staff');
        const minor = poisha(input);
        const recorded = await shopSettings(tx, true);
        revision(expected, recorded.revision, 'Delivery settings changed. Reload before saving.');
        const [updated] = await tx.db
          .update(tx.t.settings)
          .set({
            deliveryMinor: minor,
            updatedAt: new Date(),
            revision: recorded.revision + (minor === recorded.deliveryMinor ? 0 : 1),
          })
          .where(eq(tx.t.settings.slot, 1))
          .returning();
        return view(updated);
      }),
  };
}
