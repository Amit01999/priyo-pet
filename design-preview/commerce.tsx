import {
  ArrowUpDown,
  Boxes,
  ChevronRight,
  CreditCard,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { usePortal } from './context';
import {
  type Invoice,
  type Line,
  amount,
  offset,
  availability,
  batches,
  deduct,
  expiredLot,
  includesExpired,
  needsPurchase,
  stockLabel,
  usableLot,
  invoiceState,
  calculate,
  categories,
  matches,
  methods,
  nearExpiry,
  sellable,
  today,
  unitName,
  units,
} from './model';
import {
  Action,
  Alert,
  Badge,
  Confirm,
  DataTable,
  Detail,
  Empty,
  Field,
  Find,
  IconButton,
  Layer,
  Page,
  Pager,
  Panel,
  Select,
  Tabs,
} from './ui';
const narrow = () => window.matchMedia('(max-width: 1100px)');
function watchWidth(change: () => void) {
  const media = narrow();
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}
export function Inventory() {
  const { data, t, n, role, open, money, day } = usePortal();
  const [query, setQuery] = useState('');
  const [category, categoryChange] = useState('All categories');
  const [supplier, supplierChange] = useState('All suppliers');
  const [filter, setFilter] = useState(new URLSearchParams(location.search).get('filter') ?? 'All stock');
  const [page, setPage] = useState(0);
  const [sort, order] = useState(0);
  const cost = role === 'manager' || role === 'admin';
  const items = data.items.filter((i) => i.category !== 'Service');
  const counts = ['All stock', 'Low stock', 'Expiring soon', 'Expired', 'Out of stock', 'Quarantined'];
  function subset(key: string) {
    return items.filter(
      (i) =>
        key === 'All stock' ||
        (key === 'Expiring soon'
          ? nearExpiry(i)
          : key === 'Low stock'
            ? needsPurchase(i)
            : key === 'Expired'
              ? includesExpired(i)
              : key === 'Quarantined'
                ? batches(i).some((b) => b.held && b.quantity)
                : stockLabel(i) === key),
    );
  }
  const shown = subset(filter).filter(
    (i) =>
      (category === 'All categories' || category === i.category) &&
      (supplier === 'All suppliers' || i.supplier === supplier) &&
      matches(query, i.name, i.generic, i.barcode, i.sku),
  );
  if (sort) shown.sort((a, b) => (sellable(a) - sellable(b)) * sort);
  return (
    <>
      <Page
        title={t('Pharmacy & inventory')}
        sub={n(items.length) + ' ' + t('Products') + ' · ' + t('Expiry window · 60 days')}
      >
        {cost && (
          <>
            <Action
              tone="outline"
              onClick={() => open({ type: 'batch', id: items[0].sku, date: 'Adjustment' })}
            >
              <ArrowUpDown />
              {t('Adjust stock')}
            </Action>
            <Action onClick={() => open({ type: 'batch', id: items[0].sku, date: 'Receiving' })}>
              <Plus />
              {t('Receive purchase')}
            </Action>
          </>
        )}
      </Page>
      <Panel>
        <div className="filterStrip">
          {counts.map((key) => (
            <button
              key={key}
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key);
                setPage(0);
              }}
            >
              {t(key)} <b>{n(subset(key).length)}</b>
            </button>
          ))}
        </div>
        <div className="filters between">
          <Find
            hint={t('Product, generic, SKU or barcode')}
            value={query}
            change={(v) => {
              setQuery(v);
              setPage(0);
            }}
          />
          <Select
            label="Categories"
            options={['All categories', ...categories.slice(0, 2)]}
            value={category}
            change={(v) => {
              categoryChange(v);
              setPage(0);
            }}
          />
          {cost && (
            <Select
              label="Suppliers"
              value={supplier}
              options={['All suppliers', ...new Set(items.map((i) => i.supplier))]}
              change={(v) => {
                supplierChange(v);
                setPage(0);
              }}
            />
          )}
          <IconButton label={t('Sort by stock')} onClick={() => order(sort === 1 ? -1 : 1)}>
            <ArrowUpDown />
          </IconButton>
        </div>
        <DataTable
          headers={[
            'Product',
            'SKU',
            'Available for sale',
            'Expiry',
            ...(cost ? ['Cost'] : []),
            'Price',
            'Status',
            '',
          ]}
          rows={shown.slice(page * 8, page * 8 + 8).map((i) => [
            <button className="row textLink" onClick={() => open({ type: 'batch', id: i.sku })}>
              <span className="tile mint">
                <Package />
              </span>
              <span>
                <strong>{i.name}</strong>
                <small>{i.generic || t(i.category)}</small>
              </span>
            </button>,
            i.sku,
            <div>
              <b>
                {n(sellable(i))} {t(sellable(i) === 1 ? 'Unit' : 'units')}
              </b>
              <small>
                {t('Physical')} · {n(i.stock)}
              </small>
              <small>
                {t('Reorder')} · {n(i.reorder)}
              </small>
            </div>,
            <div>
              {day(i.expiry)}
              <small>
                {i.batch}
                {batches(i).length > 1 ? ' + ' + n(batches(i).length - 1) : ''}
              </small>
            </div>,
            ...(cost ? [money(i.cost)] : []),
            money(i.price),
            <div>
              <Badge label={stockLabel(i)} />
              {nearExpiry(i) && stockLabel(i) !== 'Expiring soon' && <small>{t('Expiring soon')}</small>}
              {includesExpired(i) && sellable(i) > 0 && <small>{t('Expired batch')}</small>}
            </div>,
            <IconButton
              label={t('Batch details') + ' ' + i.name}
              onClick={() => open({ type: 'batch', id: i.sku })}
            >
              <ChevronRight />
            </IconButton>,
          ])}
        />
        <Pager count={shown.length} page={page} size={8} setPage={setPage} />
      </Panel>
    </>
  );
}
export function Batch() {
  const { overlay, t, n, day, data, role, money, open, setData, notify } = usePortal();
  const [sku, setSku] = useState(overlay.id);
  const [tab, change] = useState(overlay.date ?? 'Movement');
  const [quantity, setQuantity] = useState('1');
  const item = data.items.find((i) => i.sku === sku);
  const cost = role === 'manager' || role === 'admin';
  const [unit, setUnit] = useState(1);
  const [reason, setReason] = useState('');
  const lots = batches(item);
  const delta = Number(quantity) * unit;
  const valid =
    Number.isInteger(Number(quantity)) &&
    Math.abs(delta) <= 100000 &&
    delta !== 0 &&
    lots[0].quantity + delta >= 0 &&
    (tab !== 'Receiving' || delta > 0) &&
    usableLot(lots[0]);
  return (
    <Layer title={t('Batch details')} side close={() => open(null)}>
      <div className="stack">
        <div className="between">
          <h2>{item.name}</h2>
          <Badge label={stockLabel(item)} />
        </div>
        <Select
          label="Product"
          value={sku}
          change={(v) => {
            setSku(v);
            setUnit(1);
            setReason('');
            setQuantity('1');
          }}
          options={data.items.filter((i) => i.category !== 'Service').map((i) => [i.sku, i.name])}
        />
        <div>
          <Detail label="SKU">
            {sku} · {item.barcode}
          </Detail>
          <div className="lotSummary">
            {[
              ['Physical', item.stock],
              ['Available for sale', sellable(item)],
              ['Reorder', item.reorder],
            ].map(([label, qty]) => (
              <div key={label}>
                <small>{t(String(label))}</small>
                <strong>
                  {n(Number(qty))} {t(Number(qty) === 1 ? 'Unit' : 'units')}
                </strong>
              </div>
            ))}
          </div>
          <h3>{t('Batch breakdown')}</h3>
          {lots.map((b) => (
            <div key={b.batch} className="between line">
              <div>
                <strong>{b.batch}</strong>
                <small>
                  {t('Expiry')} · {day(b.expiry)}
                </small>
              </div>
              <span>
                {n(b.quantity)} {t(b.quantity === 1 ? 'Unit' : 'units')}
              </span>
              <Badge
                label={
                  expiredLot(b)
                    ? 'Expired'
                    : b.held
                      ? 'Quarantined'
                      : !b.quantity
                        ? 'Out of stock'
                        : b.expiry && b.expiry <= offset(60)
                          ? 'Expiring soon'
                          : 'Available for sale'
                }
              />
            </div>
          ))}
          <small>{t('Available stock excludes expired and held units.')}</small>
          <Detail label="Selling units">
            {units(item)
              .map((u) => t(unitName(u)))
              .join(' · ')}
          </Detail>
          {cost && <Detail label="Purchase unit">{t(item.generic ? 'Box' : 'Unit')}</Detail>}
          <Detail label="Price">{money(item.price)}</Detail>
          {cost && (
            <>
              <Detail label="Cost">{money(item.cost)}</Detail>
              <Detail label={'Supplier'}>{item.supplier}</Detail>
            </>
          )}
        </div>
        {item.generic && (
          <div className="conversion">
            <Boxes />
            {t('1 box = 10 strips = 100 units')}
          </div>
        )}
        {cost && <Tabs options={['Movement', 'Receiving', 'Adjustment']} value={tab} change={change} />}
        {tab === 'Movement' ? (
          <>
            {data.movements
              .filter((m) => m.sku === sku)
              .map((m, i) => (
                <Detail key={i} label={m.type}>
                  {m.id} · {n(m.delta)} {t(m.delta === 1 ? 'Unit' : 'units')}
                  {m.reason && <small>{m.reason}</small>}
                </Detail>
              ))}
            <Detail label={'Opening balance'}>
              {n(
                item.stock - data.movements.filter((m) => m.sku === sku).reduce((sum, m) => sum + m.delta, 0),
              )}
            </Detail>
          </>
        ) : (
          <>
            <Detail label="Batch">{item.batch}</Detail>
            <Field label={t('Quantity change')}>
              <input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            <Select
              label="Unit"
              options={units(item).map((u) => [String(u), t(unitName(u))])}
              value={String(unit)}
              change={(s) => setUnit(+s)}
            />
            {tab === 'Adjustment' && (
              <Field label={t('Adjustment reason')}>
                <input required value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            )}
            {valid ? (
              <Detail label={'After adjustment'}>{n(item.stock + delta)}</Detail>
            ) : (
              <Alert danger>{t('Check quantity and batch eligibility')}</Alert>
            )}
            <Action
              disabled={!valid || (tab === 'Adjustment' && !reason.trim())}
              onClick={() => {
                setData({
                  ...data,
                  items: data.items.map((i) => (i === item ? { ...i, stock: i.stock + delta } : i)),
                  movements: [
                    {
                      sku,
                      delta,
                      id: item.batch,
                      type: tab,
                      reason: tab === 'Adjustment' ? reason.trim() : undefined,
                    },
                    ...data.movements,
                  ],
                });
                change('Movement');
                setReason('');
                notify('Demo stock updated');
              }}
            >
              {t('Apply in demo')}
            </Action>
          </>
        )}
      </div>
    </Layer>
  );
}
export function Totals({ invoice }: { invoice: Invoice }) {
  const { data, money } = usePortal();
  const { subtotal, total, due } = calculate(invoice.lines, data.items, invoice.discount, invoice.paid);
  return (
    <div className="totals">
      <Detail label={'Subtotal'}>{money(subtotal, true)}</Detail>
      <Detail label={'Discount'}>{money(invoice.discount, true)}</Detail>
      <Detail label={'Grand total'}>{money(total, true)}</Detail>
      <Detail label={'Paid'}>{money(invoice.paid, true)}</Detail>
      <Detail label="Outstanding">{money(due, true)}</Detail>
      {invoice.refund > 0 && <Detail label={'Refunds'}>{money(invoice.refund)}</Detail>}
    </div>
  );
}
export function InvoicePreview({
  invoice,
  receipt = false,
  close,
}: {
  invoice: Invoice;
  receipt?: boolean;
  close: () => void;
}) {
  const { t, day, pet, client, money, data, n } = usePortal();
  return (
    <Layer title={t(receipt ? 'Receipt preview' : 'Invoice preview')} close={close}>
      <div className={'paper ' + (receipt ? 'thermal' : '')}>
        <img src="/logo1.png" alt="PriyoPet" />
        <h2>
          {invoice.id} · {t('Demo')}
        </h2>
        <Detail label="Date">{day(invoice.date)}</Detail>
        <Badge
          label={invoiceState(
            true,
            invoice.paid,
            calculate(invoice.lines, data.items, invoice.discount, invoice.paid).due,
            false,
          )}
        />
        <Detail label="Client">
          {client(pet(invoice.pet)).name} · {pet(invoice.pet).name}
        </Detail>
        {invoice.lines.map((l, k) => {
          const i = data.items.find((i) => i.sku === l.sku);
          return (
            <Detail key={k} label={t(i.name) + ' × ' + n(l.qty) + ' ' + t(unitName(l.unit))}>
              {money(i.price * l.qty * l.unit)}
            </Detail>
          );
        })}
        <Totals invoice={invoice} />
        <small>
          {t(invoice.method)} · {invoice.reference || '—'}
        </small>
        <small>{t('QR verification inactive · sample only')}</small>
      </div>
    </Layer>
  );
}
export function Billing() {
  const { data, t, setData, open, role, n, notify, money } = usePortal();
  const mobile = useSyncExternalStore(
    watchWidth,
    () => narrow().matches,
    () => false,
  );
  const [expanded, expand] = useState(false);
  const [customer, setCustomer] = useState(data.clients[0].id);
  const [patient, setPatient] = useState(data.pets.find((p) => p.client === customer).id);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [lines, setLines] = useState<Line[]>([
    { sku: 'PP-1000', qty: 1, unit: 1 },
    { sku: 'PP-1003', qty: 1, unit: 10 },
  ]);
  const [discount, setDiscount] = useState('0');
  const [paid, setPaid] = useState('0');
  const [method, setMethod] = useState(methods[0]);
  const [reference, setReference] = useState('');
  const [preview, setPreview] = useState('');
  const [confirm, setConfirm] = useState(false);
  const invoice: Invoice = {
    id: 'PP-26-' + (4151 + data.invoices.length),
    pet: patient,
    date: today,
    lines,
    discount: amount(discount) ?? 0,
    paid: amount(paid) ?? 0,
    method,
    reference: reference.trim(),
    refund: 0,
  };
  const { short, total, due, quantities } = calculate(lines, data.items, invoice.discount, invoice.paid);
  const issue = short
    ? 'Insufficient available stock'
    : amount(discount) === null || amount(paid) === null || total < 0 || due < 0
      ? 'Check the discount and paid amount'
      : invoice.paid > 0 &&
          method !== 'Cash' &&
          (!invoice.reference || data.invoices.some((i) => i.reference === invoice.reference))
        ? 'Enter a new transaction reference'
        : invoice.paid && method === 'Cash' && data.closing !== undefined
          ? 'Cash drawer closed'
          : '';
  function add(sku: string) {
    const found = lines.find((l) => l.sku === sku && l.unit === 1);
    setLines(
      found
        ? lines.map((l) => (l === found ? { ...l, qty: Math.min(9999, l.qty + 1) } : l))
        : [...lines, { sku, qty: 1, unit: 1 }],
    );
  }
  function record() {
    setData({
      ...data,
      invoices: [invoice, ...data.invoices],
      items: data.items.map((i) => deduct(i, quantities.get(i.sku) ?? 0)),
      movements: [
        ...Array.from(quantities, ([sku, qty]) => ({ sku, delta: -qty, id: invoice.id, type: 'Sales' })),
        ...data.movements,
      ],
    });
    expand(false);
    setLines([]);
    setPaid('0');
    setDiscount('0');
    setReference('');
    setConfirm(false);
    open({ type: 'invoice', id: invoice.id });
    notify('Demo invoice saved');
  }
  const items = data.items.filter(
    (i) =>
      (category === 'All' || i.category === category) &&
      matches(query, i.sku, i.name, t(i.name), i.generic, i.barcode),
  );
  const state = invoiceState(lines.length > 0, invoice.paid, due, !!issue);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const invoicePanel = (
    <Panel title={t('Current invoice')} tools={<Badge label={state} />}>
      <div className="stack">
        <div className="between">
          <small>
            {data.pets.find((p) => p.id === patient).name} · {n(count)} {t('items')}
          </small>
          <button
            className="link"
            aria-label={t('Go to payment')}
            onClick={() => document.getElementById('paymentInput')?.focus()}
          >
            {t('Go to payment')} <span aria-hidden>↓</span>
          </button>
        </div>
        {lines.map((line, k) => {
          const item = data.items.find((i) => i.sku === line.sku);
          const update = (values: Partial<Line>) =>
            setLines(lines.map((l) => (l === line ? { ...l, ...values } : l)));
          return (
            <div className="billItem" key={k}>
              <div className="between">
                <strong>{t(item.name)}</strong>
                <b>{money(item.price * line.qty * line.unit)}</b>
              </div>
              <div className="between">
                <div className="row qty" role="group" aria-label={t(item.name)}>
                  <button
                    disabled={line.qty === 1}
                    aria-label={t('Decrease')}
                    onClick={() => update({ qty: line.qty - 1 })}
                  >
                    <Minus />
                  </button>
                  {n(line.qty)}
                  <button
                    disabled={line.qty >= 9999}
                    aria-label={t('Increase')}
                    onClick={() => update({ qty: line.qty + 1 })}
                  >
                    <Plus />
                  </button>
                </div>
                {item.generic && (
                  <Select
                    label="Unit"
                    options={units(item).map((u) => [String(u), t(unitName(u))])}
                    value={String(line.unit)}
                    change={(v) => update({ unit: +v })}
                  />
                )}
                <small>
                  {money(item.price * line.unit)} / {t(unitName(line.unit))}
                  {line.unit > 1 && (
                    <small>
                      {n(line.unit * line.qty)} {t(line.unit * line.qty === 1 ? 'Unit' : 'units')}
                    </small>
                  )}
                </small>
                <IconButton
                  label={t('Remove') + ' ' + t(item.name)}
                  onClick={() => setLines(lines.filter((l) => l !== line))}
                >
                  <Trash2 />
                </IconButton>
              </div>
            </div>
          );
        })}
        {!lines.length && <Empty text={t('Add an item to start')} />}
        <div className="formGrid">
          <Field label={t('Discount') + ' ৳'}>
            <input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
          <Field label={t('Paid') + ' ৳'}>
            <input
              id="paymentInput"
              inputMode="decimal"
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
            />
          </Field>
          <Field label={t('Payment method')}>
            <Select label="Payment method" options={methods} value={method} change={setMethod} />
          </Field>
          <Field label={t('Reference')}>
            <input value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </div>
        <div aria-live="polite">
          <Totals invoice={invoice} />
        </div>
        {issue && (
          <Alert danger>
            {t(issue)} {short?.name}{' '}
            {short &&
              ' · ' +
                t('Available for sale') +
                ' ' +
                n(sellable(short)) +
                ' ' +
                t(sellable(short) === 1 ? 'Unit' : 'units')}
          </Alert>
        )}
        <div className="row wrap">
          {['Invoice preview', 'Receipt preview'].map((s) => (
            <Action key={s} tone="outline" disabled={!!issue || !lines.length} onClick={() => setPreview(s)}>
              <Printer />
              {t(s)}
            </Action>
          ))}
        </div>
        <Action disabled={!!issue || !lines.length} onClick={() => setConfirm(true)}>
          <CreditCard />
          {t('Save demo invoice')}
        </Action>
      </div>
    </Panel>
  );
  return (
    <>
      <Page
        title={t('Billing & POS')}
        sub={t(data.closing !== undefined ? 'Cash drawer closed' : 'Cash drawer open')}
      >
        <Action tone="outline" onClick={() => open({ type: 'payments' })}>
          <Receipt />
          {t('Invoices')}
        </Action>
        {role === 'reception' && (
          <Action tone="outline" onClick={() => open({ type: 'closing' })}>
            <Wallet />
            {t('Cash closing')}
          </Action>
        )}
      </Page>
      {mobile && (
        <div className="posSummary between">
          <div aria-live="polite">
            <small>
              {n(count)} {t('items')} · {t(state)}
            </small>
            <strong>{total >= 0 ? money(total, true) : '—'}</strong>
          </div>
          <Action aria-haspopup="dialog" aria-expanded={expanded} onClick={() => expand(true)}>
            <Receipt />
            {t('View invoice')}
          </Action>
        </div>
      )}
      <div className="split sale">
        <Panel>
          <div className="formGrid">
            <Field label={t('Client')}>
              <Select
                label="Client"
                options={data.clients.map((c) => [c.id, c.name])}
                value={customer}
                change={(v) => {
                  setCustomer(v);
                  setPatient(data.pets.find((p) => p.client === v).id);
                }}
              />
            </Field>
            <Field label={t('Patient')}>
              <Select
                label="Patient"
                value={patient}
                options={data.pets.filter((p) => p.client === customer).map((p) => [p.id, p.name])}
                change={setPatient}
              />
            </Field>
          </div>
          <div className="filters">
            <Find value={query} change={setQuery} hint={t('Search services, products or medicines')} />
          </div>
          <Tabs
            value={category}
            change={setCategory}
            options={['All', 'Service', 'Medicine', 'Pet supplies']}
          />
          <div className="choiceGrid catalog">
            {items.map((i) => (
              <button
                className="choice"
                key={i.sku}
                onClick={() => add(i.sku)}
                disabled={i.category !== 'Service' && !sellable(i)}
              >
                <strong>{t(i.name)}</strong>
                <small>
                  {i.category === 'Service'
                    ? t(i.category)
                    : sellable(i)
                      ? n(sellable(i)) +
                        ' ' +
                        t(sellable(i) === 1 ? 'Unit' : 'units') +
                        ' · ' +
                        (i.generic || i.sku)
                      : t(availability(i))}
                </small>
                <span className="between">
                  <b>{money(i.price)}</b>
                  {(i.category === 'Service' || sellable(i) > 0) && <Plus />}
                </span>
              </button>
            ))}
          </div>
          {!items.length && <Empty />}
        </Panel>
        {!mobile
          ? invoicePanel
          : expanded && (
              <Layer title={t('View invoice')} close={() => expand(false)} side>
                {invoicePanel}
              </Layer>
            )}
      </div>
      {preview && (
        <InvoicePreview
          invoice={invoice}
          receipt={preview === 'Receipt preview'}
          close={() => setPreview('')}
        />
      )}
      {confirm && (
        <Confirm
          title={t('Save demo invoice')}
          text={t('Grand total') + ' · ' + money(total, true)}
          confirm={record}
          close={() => setConfirm(false)}
        />
      )}
    </>
  );
}
export function CashActions() {
  const { overlay, open, t, n, data, setData, money, notify, pet } = usePortal();
  const [count, setCount] = useState('');
  const [notes, setNotes] = useState('');
  const [id, select] = useState(
    data.invoices.find((i) =>
      i.lines.some((l) => data.items.find((p) => p.sku === l.sku).category !== 'Service'),
    ).id,
  );
  const [sku, setSku] = useState('');
  const invoice = data.invoices.find((i) => i.id === id);
  const products = invoice.lines.filter(
    (l) => data.items.find((i) => i.sku === l.sku).category !== 'Service',
  );
  const closing = overlay.type === 'closing';
  const expected =
    200000 +
    data.invoices.filter((i) => i.method === 'Cash' && i.date === today).reduce((sum, i) => sum + i.paid, 0);
  const counted = data.closing ?? amount(count);
  const ref = id + ' / ' + sku;
  return (
    <Layer title={t(closing ? 'Cash closing' : 'Return entry')} close={() => open(null)}>
      <div className="stack">
        {closing ? (
          <>
            <Detail label="Opening balance">{money(200000)}</Detail>
            <Detail label={'Expected cash'}>{money(expected)}</Detail>
            {data.closing === undefined ? (
              <Field label={t('Counted cash')}>
                <input inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} />
              </Field>
            ) : (
              <>
                <Detail label="Counted cash">{money(counted)}</Detail>
                {data.closingNotes && <Detail label="Notes">{data.closingNotes}</Detail>}
              </>
            )}
            {counted !== null && <Detail label={'Difference'}>{money(counted - expected)}</Detail>}
          </>
        ) : (
          <>
            <Select
              label="Invoices"
              options={data.invoices.map((i) => [i.id, i.id + ' · ' + pet(i.pet).name])}
              value={id}
              change={(value) => {
                select(value);
                setSku('');
              }}
            />
            <Select
              label="Product"
              value={sku}
              options={['', ...new Set(products.map((l) => l.sku))]}
              change={setSku}
            />
            {sku && (
              <b>
                {data.items.find((i) => i.sku === sku).name} · {n(1)} {t('Unit')}
              </b>
            )}
            <Alert>{t('Intake only. Refund and stock disposition require review.')}</Alert>
          </>
        )}
        {(!closing || data.closing === undefined) && (
          <>
            <Field label={t('Notes')}>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <Action
              disabled={closing ? counted === null : !sku || data.returns.includes(ref)}
              onClick={() => {
                setData(
                  closing
                    ? { ...data, closing: counted, closingNotes: notes }
                    : { ...data, returns: [...data.returns, ref] },
                );
                open(null);
                notify('Saved');
              }}
            >
              {t(closing ? 'Close demo drawer' : 'Submit for review')}
            </Action>
          </>
        )}
      </div>
    </Layer>
  );
}
