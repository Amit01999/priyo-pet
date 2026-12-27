import {
  type Appointment,
  type Client,
  type Demo,
  doctors,
  type Invoice,
  type Item,
  methods,
  offset,
  type Pet,
  reasons,
  times,
} from './model';
const patients = [
  ['Milo', 'Cat', 'Persian', 'Nusrat Jahan'],
  ['Bruno', 'Dog', 'Golden Retriever', 'Tanvir Hossain'],
  ['Luna', 'Cat', 'British Shorthair', 'ফারহানা আক্তার'],
  ['Coco', 'Rabbit', 'Angora', 'Imran Ali'],
  ['Max', 'Dog', 'Beagle', 'সাবিনা ইয়াসমিন'],
  ['Mimi', 'Cat', 'Siamese', 'Saif Ahmed'],
  ['Kiwi', 'Bird', 'Budgerigar', 'আরিফুল ইসলাম'],
  ['Snowy', 'Dog', 'Spitz', 'Tasnia Noor'],
  ['Biscuit', 'Cat', 'Tabby', 'Riad Karim'],
  ['Simba', 'Cat', 'Persian', 'Nusrat Jahan'],
  ['Buddy', 'Dog', 'Golden Retriever', 'তানিয়া সুলতানা'],
  ['Nala', 'Cat', 'British Shorthair', 'Rayhan Kabir'],
  ['Cloud', 'Rabbit', 'Angora', 'রোকেয়া আক্তার'],
  ['Oreo', 'Dog', 'Beagle', 'Zara Islam'],
  ['Leo', 'Cat', 'Siamese', 'সায়মা খান'],
  ['Piku', 'Bird', 'Budgerigar', 'Sadia Rahman'],
  ['Mochi', 'Dog', 'Spitz', 'Jamil Arefin'],
  ['Tiger', 'Cat', 'Tabby', 'তানিয়া সুলতানা'],
];
const products: [string, string, string, number, number, number, number][] = [
  ['Consultation', 'Service', '', 600, 0, 0, 0],
  ['Vaccination visit', 'Service', '', 850, 0, 0, 0],
  ['Checkup', 'Service', '', 450, 0, 0, 0],
  ['Felora A', 'Medicine', 'Sample Alpha', 18.5, 12, 28, 32],
  ['Vetamin B', 'Medicine', 'Sample Beta', 25, 16, 146, 105],
  ['Canora C', 'Medicine', 'Sample Gamma', 36, 18, 21, -9],
  ['Petora A', 'Medicine', 'Sample Alpha', 32, 18, 110, 45],
  ['Calmvet D', 'Medicine', 'Sample Delta', 28, 19, 0, 130],
  ['Coat brush', 'Pet supplies', '', 350, 225, 20, 0],
  ['Chicken pâté', 'Pet supplies', '', 240, 165, 5, 28],
  ['Travel bowl', 'Pet supplies', '', 425, 290, 61, 0],
  ['Soft collar', 'Pet supplies', '', 360, 200, 9, 0],
  ['Cat litter 5L', 'Pet supplies', '', 780, 540, 22, 0],
  ['Paw balm', 'Pet supplies', '', 495, 310, 45, 215],
  ['Dental chew', 'Pet supplies', '', 170, 118, 80, 120],
  ['Salmon bites', 'Pet supplies', '', 270, 173, 7, 37],
  ['Puppy kibble', 'Pet supplies', '', 1250, 930, 19, 95],
  ['Pet carrier', 'Pet supplies', '', 1850, 1150, 15, 0],
  ['Grooming comb', 'Pet supplies', '', 390, 200, 17, 0],
];
export const shopOrders = [
  { id: 'WEB-315', sku: 'PP-1011', qty: 2 },
  { id: 'WEB-316', sku: 'PP-1014', qty: 1 },
  { id: 'WEB-317', sku: 'PP-1009', qty: 4 },
];
export const pastClosings = [
  { date: offset(-1), expected: 1820000, counted: 1815000 },
  { date: offset(-2), expected: 1630000, counted: 1630000 },
];
export const careTypes = ['Vaccination', 'Deworming', 'Checkup'];
export const dueCare = (pet: Pet) =>
  pet.portrait === undefined
    ? []
    : careTypes.map((type, i) => ({ type, date: offset(2 + i * 2 + (pet.portrait % 2)) }));
export function initialDemo(): Demo {
  const clients: Client[] = [],
    pets: Pet[] = [];
  patients.forEach(([name, species, breed, guardian], index) => {
    const phone = '0100000' + (1001 + index);
    let client = clients.find((c) => c.name === guardian);
    if (!client) {
      client = {
        id: 'CL-' + (2401 + index),
        name: guardian,
        phone,
        whatsapp: phone,
        email: 'family' + index + '@example.test',
        address: ['Sonadanga', 'Khalishpur', 'Boyra'][index % 3] + ', Khulna',
        consent: index % 3 !== 1,
        notes: '',
        joined: offset(index >= 13 ? -20 : -60 - index * 6),
      };
      clients.push(client);
    }
    pets.push({
      id: 'PT-' + (1042 + index),
      name,
      species,
      breed,
      gender: index % 3 === 1 ? 'Male' : 'Female',
      client: client.id,
      birth: offset(-(((index % 5) + 2) * 365 + 40)),
      color: ['Cream', 'Golden', 'Grey', 'White', 'Tricolor', 'Seal point', 'Green', 'White', 'Brown'][
        index % 9
      ],
      chip: 'DEMO-' + (5000 + index),
      allergy: index % 6 === 0 ? 'Demo allergen X' : '',
      behavior: index % 5 === 0 ? 'Sensitive to handling' : '',
      photos: [],
      portrait: index,
    });
  });
  const appointments: Appointment[] = [];
  function book(day: number, doc: number, slot: number, patient: number, status: string) {
    const index = appointments.length;
    appointments.push({
      id: 'AP-' + (8301 + index),
      doctor: doctors[doc],
      pet: pets[patient % pets.length].id,
      time: times[slot],
      date: offset(day),
      status,
      reason: reasons[index % 5],
    });
  }
  book(0, 0, 3, 0, 'In progress');
  book(0, 0, 4, 1, 'Arrived');
  book(0, 0, 5, 2, 'Arrived');
  book(0, 0, 6, 3, 'Scheduled');
  book(0, 0, 7, 4, 'Scheduled');
  book(0, 0, 10, 5, 'Scheduled');
  book(0, 1, 2, 6, 'Completed');
  book(0, 1, 3, 7, 'In progress');
  book(0, 1, 5, 8, 'Scheduled');
  book(0, 2, 1, 10, 'No-show');
  book(0, 2, 4, 11, 'Arrived');
  book(0, 2, 6, 12, 'Cancelled');
  for (let day = 1; day <= 6; day++)
    for (let i = 0; i < 6; i++) book(day, i % 3, i + 1, (day * 3 + i) % 18, 'Scheduled');
  const items: Item[] = products.map(([name, category, generic, price, cost, stock, life], i) => ({
    sku: 'PP-' + (1000 + i),
    barcode: '90000000' + (1000 + i),
    name,
    category,
    generic,
    stock,
    price: Math.round(price * 100),
    cost: cost * 100,
    reorder: generic ? 40 : 10,
    batch: 'LOT-' + (684 + i),
    expiry: life ? offset(life) : '',
    supplier: ['Delta Pet Co.', 'Meadow Supply', 'River Vet'][i % 3],
  }));
  // The physical count includes old and held lots as well as available units.
  items[6].additionalBatches = [
    { batch: 'LOT-653', quantity: 10, expiry: offset(-3) },
    { batch: 'LOT-689', quantity: 5, expiry: offset(84), held: true },
  ];
  const invoices: Invoice[] = [];
  for (let day = 0; day < 30; day++) {
    const count = day === 0 ? 6 : 5 + Math.round(3 * Math.sin(day * 1.5) + (day % 4));
    for (let j = 0; j < count; j++) {
      const id = 'PP-26-' + (4150 - invoices.length);
      const index = (day + j) % (day > 20 ? 13 : 18);
      const product = items[8 + ((day * 3 + j) % 11)];
      const service = items[(day + j) % 3];
      const qty = 1 + ((day + j) % 3);
      const total = service.price + product.price * qty;
      invoices.push({
        id,
        pet: pets[index].id,
        date: offset(-day),
        lines: [
          { sku: service.sku, qty: 1, unit: 1 },
          { sku: product.sku, qty, unit: 1 },
        ],
        discount: 0,
        paid: total - (day < 10 && j === 0 ? 25000 : 0),
        method: methods[(day + j) % 4],
        reference: 'TX-' + id,
        refund: day === 2 && j === 1 ? product.price : 0,
      });
      if (day > 0) book(-day, j % 3, j % 8, index, 'Completed');
    }
  }
  return {
    clients,
    pets,
    appointments,
    items,
    invoices,
    visits: {},
    drafts: {},
    edits: {},
    notesInProgress: {},
    versions: {},
    returns: [],
    movements: items.slice(3).map((i) => ({ sku: i.sku, type: 'Receiving', delta: i.stock, id: i.batch })),
  };
}
