export const today = '2026-12-23';
export const currentTime = '10:30';
export function offset(days: number, date = today) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const staff = {
  admin: { name: 'Nadia Islam', role: 'Administrator' },
  doctor: { name: 'Dr. Tania Rahman', role: 'Doctor' },
  reception: { name: 'Sadia Khan', role: 'Receptionist' },
  manager: { name: 'Rafi Hasan', role: 'Manager' },
};
export type Role = keyof typeof staff;
export const doctors = [staff.doctor.name, 'Dr. Arif Karim', 'Dr. Mahi Sen'];
export const roles = Object.keys(staff) as Role[];
export const screens = {
  admin: 'Practice overview',
  doctor: 'My clinic',
  reception: 'Front desk',
  manager: 'Business performance',
  clients: 'Clients',
  pets: 'Pets',
  'clients/new': 'New registration',
  appointments: 'Appointments',
  consultation: 'Consultation',
  prescriptions: 'Prescriptions',
  billing: 'Billing & POS',
  inventory: 'Inventory',
  'design-system': 'Design system',
};
export type Screen = keyof typeof screens;
export function allowed(role: Role, screen: Screen) {
  if (roles.includes(screen as Role)) return role === screen;
  if (screen === 'consultation' || screen === 'prescriptions') return role === 'doctor';
  if (screen === 'billing' || screen === 'clients/new') return role === 'reception' || role === 'admin';
  if (screen === 'inventory') return role !== 'doctor';
  return true;
}
export function resolveScreen(path: string, role: Role): Screen {
  const exact = Object.keys(screens).find((key) => key === path);
  const route = exact ?? path.split('/')[0];
  return Object.prototype.hasOwnProperty.call(screens, route) && allowed(role, route as Screen)
    ? (route as Screen)
    : role;
}
export const species = ['Cat', 'Dog', 'Rabbit', 'Bird', 'Other'];
export const reasons = ['General checkup', 'Vaccination', 'Follow-up', 'Deworming', 'Lab review'];
export const statuses = ['Scheduled', 'Arrived', 'In progress', 'Completed', 'Cancelled', 'No-show'];
export type Client = {
  id: string;
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  notes: string;
  consent: boolean;
  joined: string;
};
export type Photo = { src: string; caption: string; date: string };
export type Pet = {
  id: string;
  client: string;
  name: string;
  species: string;
  breed: string;
  gender: string;
  birth: string;
  color: string;
  chip: string;
  allergy: string;
  behavior: string;
  photos: Photo[];
  portrait?: number;
};
export type Appointment = {
  id: string;
  pet: string;
  doctor: string;
  date: string;
  time: string;
  reason: string;
  status: string;
};
export type Line = { sku: string; qty: number; unit: number };
export type Invoice = {
  id: string;
  pet: string;
  date: string;
  lines: Line[];
  discount: number;
  paid: number;
  method: string;
  reference: string;
  refund: number;
};
export type Visit = {
  weight: string;
  temperature: string;
  symptoms: string;
  diagnosis: string;
  notes: string;
  files: string[];
  care: string[];
};
export type Rx = {
  sku: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
  follow: string;
  template: string;
};
export type BatchRecord = { batch: string; expiry: string; quantity: number; held?: boolean };
export type Item = {
  additionalBatches?: BatchRecord[];
  sku: string;
  barcode: string;
  name: string;
  category: string;
  generic: string;
  price: number;
  cost: number;
  stock: number;
  reorder: number;
  supplier: string;
  batch: string;
  expiry: string;
};
export type Demo = {
  clients: Client[];
  pets: Pet[];
  appointments: Appointment[];
  invoices: Invoice[];
  visits: Record<string, Visit>;
  drafts: Record<string, Rx>;
  edits: Record<string, Rx>;
  notesInProgress: Record<string, { visit: Visit; choice: string }>;
  versions: Record<string, Rx[]>;
  items: Item[];
  returns: string[];
  closing?: number;
  closingNotes?: string;
  movements: { sku: string; type: string; delta: number; id: string; reason?: string }[];
};
export const times = Array.from(
  { length: 16 },
  (_, i) => String(9 + Math.floor(i / 2)).padStart(2, '0') + (i % 2 ? ':30' : ':00'),
);
export const occupied = (a: Appointment) => !['Cancelled', 'No-show'].includes(a.status);
export function activeVisit(appointments: Appointment[], id?: string) {
  const queue = appointments.filter(
    (a) => a.doctor === staff.doctor.name && ['In progress', 'Arrived'].includes(a.status),
  );
  // A stale deep link must never substitute the next patient in the queue.
  return id ? queue.find((a) => a.id === id) : (queue.find((a) => a.status === 'In progress') ?? queue[0]);
}
export function unavailable(doctor: string, time: string) {
  return time === '13:00' || (doctor === doctors[2] && time >= '14:00');
}
export function conflict(appointments: Appointment[], candidate: Appointment) {
  return (
    unavailable(candidate.doctor, candidate.time) ||
    appointments.some(
      (a) =>
        a.id !== candidate.id &&
        occupied(a) &&
        a.date === candidate.date &&
        a.time === candidate.time &&
        (a.doctor === candidate.doctor || a.pet === candidate.pet),
    )
  );
}
export function digits(value: string) {
  return value.replace(/[০-৯]/g, (char) => String(char.charCodeAt(0) - 0x09e6));
}
export function localPhone(value: string) {
  return digits(value)
    .replace(/[^0-9]/g, '')
    .replace(/^880/, '0');
}
export function matches(query: string, ...values: string[]) {
  const term = digits(query.trim()).toLocaleLowerCase();
  return values.some(
    (field) =>
      digits(field).toLocaleLowerCase().includes(term) ||
      (/^[+\d ()-]+$/.test(term) &&
        localPhone(term).length > 0 &&
        localPhone(field).includes(localPhone(term))),
  );
}
export function validPhoto(file: Pick<File, 'size' | 'type'>) {
  return ['image/jpeg', 'image/png'].includes(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024;
}
export const categories = ['Medicine', 'Pet supplies', 'Service'];
export const methods = ['Cash', 'bKash', 'Nagad', 'Card'];
export function amount(input: string) {
  const value = digits(input.trim());
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
export const units = (item: Item) => (item.category === 'Medicine' ? [1, 10, 100] : [1]);
export const unitName = (factor: number) => (factor === 100 ? 'Box' : factor === 10 ? 'Strip' : 'Unit');
// Stock includes every physical unit. A legacy single lot is the entire balance.
export function batches(item: Item): BatchRecord[] {
  const rest = item.additionalBatches ?? [];
  return [
    {
      batch: item.batch,
      expiry: item.expiry,
      quantity: item.stock - rest.reduce((sum, b) => sum + b.quantity, 0),
    },
    ...rest,
  ];
}
export const expiredLot = (lot: BatchRecord) => !!lot.expiry && lot.expiry <= today;
export const usableLot = (lot: BatchRecord) => !lot.held && !expiredLot(lot);
export const sellable = (item: Item) =>
  batches(item)
    .filter(usableLot)
    .reduce((total, b) => total + b.quantity, 0);
export const nearExpiry = (item: Item) =>
  batches(item).some((b) => b.quantity > 0 && usableLot(b) && b.expiry > today && b.expiry <= offset(60));
export const includesExpired = (item: Item) => batches(item).some((b) => b.quantity > 0 && expiredLot(b));
export const needsPurchase = (item: Item) => item.category !== 'Service' && sellable(item) <= item.reorder;
export function stockLabel(item: Item) {
  if (!item.stock) return 'Out of stock';
  if (!sellable(item)) return batches(item).some((b) => b.quantity && b.held) ? 'Quarantined' : 'Expired';
  if (needsPurchase(item)) return 'Low stock';
  return nearExpiry(item) ? 'Expiring soon' : 'In stock';
}
export function availability(item: Item) {
  if (sellable(item)) return 'Available';
  return stockLabel(item) === 'Expired' ? 'Unavailable · expired batch' : stockLabel(item);
}
export function deduct(item: Item, quantity: number) {
  if (!quantity) return item;
  if (quantity > sellable(item) || quantity < 0 || !Number.isInteger(quantity))
    throw Error('Invalid allocation');
  let left = quantity;
  const lots = batches(item).map((b) => {
    const take = usableLot(b) ? Math.min(b.quantity, left) : 0;
    left -= take;
    return { ...b, quantity: b.quantity - take };
  });
  return { ...item, stock: item.stock - quantity, additionalBatches: lots.slice(1) };
}
export const elapsed = (date: string, time: string) => date < today || (date === today && time < currentTime);
export const changeBlocked = (original: Appointment | undefined, next: Appointment) =>
  elapsed(next.date, next.time) &&
  (!original ||
    original.date !== next.date ||
    original.time !== next.time ||
    original.doctor !== next.doctor ||
    original.pet !== next.pet);
export function visitGroup(status: string) {
  if (status === 'In progress') return 'Current consultation';
  if (status === 'Arrived') return 'Waiting patients';
  if (status === 'Scheduled') return 'Upcoming appointments';
  if (status === 'Completed') return 'Completed visits';
  return status;
}
export function measurements(data: Demo, patient: Pet) {
  const base = patient.species === 'Dog' ? 14 : 4;
  return data.appointments
    .filter((a) => a.pet === patient.id)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
    .flatMap((a, index) => {
      const saved = data.visits[a.id]?.weight;
      // Only original sample histories have generated measurements.
      const weight = saved
        ? Number(saved)
        : a.date < today && a.status === 'Completed' && patient.portrait !== undefined
          ? Number((base + Math.sin(index + 1) * 0.27).toFixed(1))
          : 0;
      return weight > 0 ? [{ date: a.date, kg: weight }] : [];
    });
}
export function familyHistory(data: Demo, id: string) {
  const pets = data.pets.filter((p) => p.client === id);
  const bills = data.invoices
    .filter((i) => pets.some((p) => p.id === i.pet))
    .map((i) => ({ invoice: i, due: calculate(i.lines, data.items, i.discount, i.paid).due }));
  const open = bills.filter((b) => b.due > 0);
  return {
    bills,
    open,
    total: open.reduce((s, b) => s + b.due, 0),
    balances: pets.map((p) => ({
      pet: p,
      amount: open.filter((b) => b.invoice.pet === p.id).reduce((s, b) => s + b.due, 0),
    })),
  };
}
export const invoiceState = (hasLines: boolean, paid: number, due: number, invalid: boolean) =>
  !hasLines ? 'Empty' : invalid ? 'Review required' : due > 0 ? (paid ? 'Partial' : 'Unpaid') : 'Paid';
export const currentNav = (screen: Screen, to: Screen, shortcut = false) => screen === to && !shortcut;
export const samePrescription = (a: Rx, b: Rx) =>
  !!a && !!b && (Object.keys(a) as (keyof Rx)[]).every((k) => a[k] === b[k]);
export function calculate(lines: Line[], items: Item[], discount: number, paid: number) {
  let service = 0,
    product = 0;
  const quantities = new Map<string, number>();
  for (const line of lines) {
    const item = items.find((i) => i.sku === line.sku);
    if (
      !item ||
      !units(item).includes(line.unit) ||
      !Number.isInteger(line.qty) ||
      line.qty < 1 ||
      line.qty > 9999
    )
      throw new RangeError('Invalid invoice line');
    const qty = line.qty * line.unit;
    if (item.category === 'Service') service += item.price * qty;
    else {
      quantities.set(item.sku, (quantities.get(item.sku) ?? 0) + qty);
      product += item.price * qty;
    }
  }
  const short = items.find((i) => (quantities.get(i.sku) ?? 0) > sellable(i));
  const subtotal = service + product;
  const total = subtotal - discount;
  const serviceDiscount = subtotal ? Math.round((service * discount) / subtotal) : 0;
  return {
    service,
    product,
    subtotal,
    total,
    due: total - paid,
    short,
    quantities,
    serviceDiscount,
    productDiscount: discount - serviceDiscount,
  };
}
export function productSales(invoices: Invoice[], items: Item[]) {
  const rows = new Map<string, { item: Item; units: number; net: number }>();
  for (const item of items) {
    if (item.category !== 'Service') rows.set(item.sku, { item, units: 0, net: 0 });
  }
  for (const invoice of invoices) {
    const { quantities, product, productDiscount } = calculate(
      invoice.lines,
      items,
      invoice.discount,
      invoice.paid,
    );
    let gross = 0;
    let allocated = 0;
    for (const [sku, qty] of quantities) {
      const row = rows.get(sku);
      const line = row.item.price * qty;
      gross += line;
      // Cumulative rounding assigns the last poisha exactly once.
      const throughLine = Math.round((productDiscount * gross) / product);
      row.net += line - (throughLine - allocated);
      row.units += qty;
      allocated = throughLine;
      // Only the seeded single-product invoice has a refund. Return intake creates none.
      if (invoice.refund && quantities.size === 1) {
        row.net -= invoice.refund;
        row.units -= invoice.refund / row.item.price;
      }
    }
  }
  return Array.from(rows.values(), (row) => ({ ...row, profit: row.net - row.item.cost * row.units })).sort(
    (a, b) => b.units - a.units,
  );
}
export function summary(invoices: Invoice[], items: Item[]) {
  return invoices.reduce(
    (sum, invoice) => {
      const calc = calculate(invoice.lines, items, invoice.discount, invoice.paid);
      sum.verified += invoice.paid;
      sum.outstanding += calc.due;
      sum.refunds += invoice.refund;
      sum.revenue += calc.total - invoice.refund;
      sum.services += calc.service - calc.serviceDiscount;
      sum.products += calc.product - invoice.refund - calc.productDiscount;
      return sum;
    },
    { verified: 0, outstanding: 0, refunds: 0, revenue: 0, services: 0, products: 0 },
  );
}
