import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Banknote,
  Boxes,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  Clock3,
  FileText,
  FlaskConical,
  Package,
  PawPrint,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Stethoscope,
  Timer,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { NewAppointment, Schedule } from './CalendarScreens';
import { ClinicalSummary } from './clinical';
import { usePortal } from './context';
import { dueCare, pastClosings, shopOrders } from './fixtures';
import {
  calculate,
  currentTime,
  doctors,
  nearExpiry,
  includesExpired,
  needsPurchase,
  sellable,
  occupied,
  offset,
  productSales,
  staff,
  summary,
  today,
} from './model';
import {
  Action,
  Pager,
  Badge,
  DataTable,
  Detail,
  Empty,
  Layer,
  Page,
  Panel,
  Patient,
  Select,
  Tabs,
} from './ui';

function useOverview() {
  const { data, role } = usePortal();
  const visits = data.appointments
    .filter((a) => a.date === today && occupied(a) && (role !== 'doctor' || a.doctor === doctors[0]))
    .sort((a, b) => a.time.localeCompare(b.time));
  const daily = data.invoices.filter((i) => i.date === today);
  const monthly = data.invoices.filter((i) => i.date.slice(0, 7) === today.slice(0, 7));
  const low = data.items.filter(needsPurchase);
  const near = data.items.filter(nearExpiry);
  const expired = data.items.filter(includesExpired);
  const dues = data.invoices.filter((i) => summary([i], data.items).outstanding);
  return { visits, daily, monthly, low, near, expired, dues };
}

function Metric({
  icon: Icon,
  act,
  label,
  value,
  caption,
  series,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  caption: string;
  series?: number[];
  act: () => void;
}) {
  const { t } = usePortal();
  return (
    <button className="metric" onClick={act}>
      <div className="row">
        <Icon />
        {t(label)}
      </div>
      <div className="between">
        <strong>{value}</strong>
        {series && (
          <div className="spark">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series.map((value) => ({ value }))}>
                <Line
                  dataKey="value"
                  strokeWidth={2}
                  stroke="#0b9884"
                  type="monotone"
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
      <small>{caption}</small>
    </button>
  );
}
export function Trend({
  range,
  setRange,
  bars = false,
}: {
  range: string;
  setRange: (range: string) => void;
  bars?: boolean;
}) {
  const { data, n, money, t, day } = usePortal();
  const dates = Array.from({ length: range === '7 days' ? 7 : range === '14 days' ? 14 : 30 }, (_, i) =>
    offset(-i),
  ).reverse();
  const totals = summary(
    data.invoices.filter((i) => dates.includes(i.date)),
    data.items,
  );
  const points = dates.map((date) => ({
    date,
    ...summary(
      data.invoices.filter((i) => i.date === date),
      data.items,
    ),
  }));
  const previous =
    dates.length === 30
      ? null
      : summary(
          data.invoices.filter((i) => i.date >= offset(1 - 2 * dates.length) && i.date < dates[0]),
          data.items,
        );
  const chartAxes = (
    <>
      <CartesianGrid vertical={false} stroke="#dce7e7" strokeDasharray="3 4" />
      <XAxis
        dataKey="date"
        tickFormatter={(d) => n(Number(d.slice(-2))) + ' ' + t(d.slice(5, 7) === '11' ? 'Nov' : 'Dec')}
        tickLine={false}
        axisLine={false}
        minTickGap={20}
      />
      <YAxis width={72} tickLine={false} axisLine={false} tickFormatter={(value) => money(value)} />
      <Tooltip
        labelFormatter={(d) => day(String(d))}
        formatter={(v: number, key: string) => [money(v), t(key === 'services' ? 'Services' : 'Products')]}
        contentStyle={{ borderRadius: 9, borderColor: '#d5e1df' }}
      />
    </>
  );
  const Chart = bars ? BarChart : AreaChart;
  return (
    <Panel
      variant="chartPanel"
      title={t('Revenue overview')}
      tools={
        <Select
          label={'Date range'}
          value={range}
          change={setRange}
          options={['7 days', '14 days', '30 days']}
        />
      }
    >
      <div className="legend">
        <span>
          {t('Services')} <b>{money(totals.services)}</b>
        </span>
        <span>
          {t('Products')} <b>{money(totals.products)}</b>
        </span>
      </div>
      <div className="comparison">
        <b>
          {t('Recognized revenue')} · {money(totals.revenue)}
        </b>
        {previous && (
          <small>
            {t('Previous period')} · {money(previous.revenue)} (
            {totals.revenue >= previous.revenue ? '+' : ''}
            {money(totals.revenue - previous.revenue)})
          </small>
        )}
      </div>
      <div className="trend" role="img" aria-label={t('Revenue') + ' ' + money(totals.revenue)}>
        <ResponsiveContainer width="100%" height="100%">
          <Chart data={points} margin={{ top: 7, right: 10, left: 0, bottom: 0 }}>
            {chartAxes}
            {['services', 'products'].map((key, i) =>
              bars ? (
                <Bar
                  key={key}
                  dataKey={key}
                  stackId="sum"
                  maxBarSize={35}
                  fill={i ? '#f0af57' : '#0b887e'}
                  radius={i ? [3, 3, 0, 0] : 0}
                  isAnimationActive={false}
                />
              ) : (
                <Area
                  key={key}
                  dataKey={key}
                  type="monotone"
                  strokeWidth={2.5}
                  stroke={i ? '#d18324' : '#008578'}
                  fill={i ? '#ffc876' : '#67d6bb'}
                  fillOpacity={0.14}
                  dot={false}
                  isAnimationActive={false}
                />
              ),
            )}
          </Chart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
function Task({
  icon: Icon,
  label,
  note,
  count,
  tone,
  act,
}: {
  icon: LucideIcon;
  label: string;
  note?: string;
  count?: number;
  tone: string;
  act: () => void;
}) {
  const { t, n } = usePortal();
  return (
    <button className="task row" onClick={act}>
      <span className={'tile ' + tone}>
        <Icon />
      </span>
      <span>
        {t(label)}
        {note && <small>{note}</small>}
      </span>
      {count !== undefined && <b>{n(count)}</b>}
      <ChevronRight />
    </button>
  );
}
export function Attention() {
  const { role, go, open, data, selected } = usePortal();
  const { low, near, expired, dues, visits } = useOverview();
  return (
    <>
      {role === 'admin' && (
        <Task
          label={'Pending verification'}
          count={shopOrders.length}
          icon={Wallet}
          tone="amber"
          act={() => open({ type: 'orders' })}
        />
      )}
      {role === 'doctor' && selected && (
        <Task
          label={'Pending lab report'}
          note={'LAB-214 · ' + data.pets.find((p) => p.id === selected.pet).name}
          icon={FlaskConical}
          tone="amber"
          act={() => go('consultation/' + selected.id)}
        />
      )}
      {role !== 'manager' && (
        <Task
          label={'Waiting patients'}
          count={visits.filter((a) => a.status === 'Arrived').length}
          icon={Clock3}
          tone="blue"
          act={() => go('appointments?view=waiting')}
        />
      )}
      {role !== 'doctor' && (
        <>
          <Task
            label="Low stock"
            count={low.length}
            icon={Package}
            tone="red"
            act={() => go('inventory?filter=Low%20stock')}
          />
          {role !== 'reception' && (
            <Task
              label={'Expiring within 60 days'}
              count={near.length}
              icon={Timer}
              tone="amber"
              act={() => go('inventory?filter=Expiring%20soon')}
            />
          )}
          {role === 'manager' && (
            <Task
              label="Expired"
              count={expired.length}
              icon={AlertTriangle}
              tone="red"
              act={() => go('inventory?filter=Expired')}
            />
          )}
          <Task
            label={'Outstanding invoices'}
            count={dues.length}
            icon={Receipt}
            tone="purple"
            act={() => open({ type: 'dues' })}
          />
        </>
      )}
    </>
  );
}
function ActivityList() {
  const { t, time } = usePortal();
  return (
    <>
      {[
        [staff.reception.name, 'Arrived', '10:25'],
        [staff.doctor.name, 'Consultation', '10:18'],
        [staff.manager.name, 'Receiving', '10:05'],
      ].map(([name, label, at]) => (
        <div className="row line" key={name}>
          <span className="initial">{name.replace('Dr. ', '')[0]}</span>
          <span>
            <strong>{name}</strong>
            <small>{t(label)}</small>
          </span>
          <small className="push">{time(at)}</small>
        </div>
      ))}
    </>
  );
}
export function DashboardDrawer() {
  const { open, data, t, overlay, day, pet, client, money } = usePortal();
  const { dues, daily, monthly } = useOverview();
  const records =
    overlay.type === 'dues'
      ? dues
      : overlay.type === 'collected'
        ? daily.filter((i) => i.paid > 0)
        : overlay.type === 'daily'
          ? daily
          : overlay.type === 'month'
            ? monthly
            : data.invoices;
  const totals = summary(records, data.items);
  const [page, setPage] = useState(0);
  const type = overlay.type;
  const titles = {
    dues: 'Outstanding invoices',
    collected: 'Collected today',
    daily: 'Today’s income',
    month: 'Month to date',
    payments: 'Invoices',
    activity: 'Staff activity',
    orders: 'Pending verification',
    notifications: 'Notifications',
  };
  return (
    <Layer title={t(titles[type])} side close={() => open(null)}>
      {type === 'activity' ? (
        <ActivityList />
      ) : type === 'notifications' ? (
        <Attention />
      ) : type === 'orders' ? (
        shopOrders.map((order) => {
          const item = data.items.find((i) => i.sku === order.sku);
          return (
            <div key={order.id} className="line between">
              <div>
                <b>{order.id}</b>
                <small>
                  {item.name} × {order.qty}
                </small>
              </div>
              {money(order.qty * item.price)}
              <Badge label={'Pending'} />
            </div>
          );
        })
      ) : (
        <>
          {['collected', 'daily', 'month'].includes(type) && (
            <div className="duePanel">
              <Detail label="Gross verified payments">{money(totals.verified)}</Detail>
              <Detail label="Outstanding">{money(totals.outstanding)}</Detail>
              <Detail label="Refunds">{money(totals.refunds)}</Detail>
              <Detail label="Recognized revenue">{money(totals.revenue)}</Detail>
              <small>
                {t(
                  'Revenue includes unpaid sales after discounts and refunds. Collections show payments received.',
                )}
              </small>
            </div>
          )}
          <small>
            {t(type === 'dues' ? 'Outstanding' : type === 'collected' ? 'Paid' : 'Grand total')} ·{' '}
            {records.length}
          </small>
          {records.slice(page * 10, page * 10 + 10).map((i) => (
            <button key={i.id} className="between line" onClick={() => open({ type: 'invoice', id: i.id })}>
              <span>
                <strong>{client(pet(i.pet)).name}</strong>
                <small>
                  {i.id} · {day(i.date)}
                </small>
              </span>
              <b>
                {money(
                  type === 'collected'
                    ? i.paid
                    : type === 'dues'
                      ? summary([i], data.items).outstanding
                      : calculate(i.lines, data.items, i.discount, i.paid).total,
                )}
              </b>
              <ChevronRight />
            </button>
          ))}
          <Pager count={records.length} size={10} page={page} setPage={setPage} />
          {!records.length && <Empty />}
        </>
      )}
    </Layer>
  );
}
function ViewSchedule() {
  const { t, go } = usePortal();
  return (
    <button className="link row" onClick={() => go('appointments')}>
      {t('View schedule')}
      <ArrowRight />
    </button>
  );
}
function DailyHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  const { t, day, time } = usePortal();
  return (
    <Page
      title={t(title)}
      sub={
        <span className="row">
          <CalendarDays />
          {t('Wednesday')}, {day(today)} · {time(currentTime)} {t('Dhaka')}
        </span>
      }
    >
      {children}
    </Page>
  );
}
export function Admin() {
  const { t, data, n, money, open, go, pet, client } = usePortal();
  const { daily, monthly, visits } = useOverview();
  const [range, setRange] = useState('14 days');
  const stats = summary(daily, data.items);
  const month = summary(monthly, data.items);
  const newCount = data.clients.filter((c) => c.joined.slice(0, 7) === today.slice(0, 7)).length;
  const series = Array.from({ length: 7 }, (_, k) => offset(k - 6));
  return (
    <>
      <DailyHeading title="Practice overview">
        <Action tone="outline" onClick={() => go('clients/new')}>
          <UserPlus />
          {t('New registration')}
        </Action>
        <NewAppointment />
      </DailyHeading>
      <div className="metrics">
        <Metric
          icon={CalendarDays}
          act={() => go('appointments')}
          label={'Today’s appointments'}
          value={n(visits.length)}
          caption={n(visits.filter((a) => a.status === 'Arrived').length) + ' ' + t('Waiting patients')}
          series={series.map((d) => data.appointments.filter((a) => a.date === d && occupied(a)).length)}
        />
        <Metric
          icon={Wallet}
          act={() => open({ type: 'collected' })}
          label={'Collected today'}
          value={money(stats.verified)}
          caption={n(daily.filter((i) => i.paid > 0).length) + ' ' + t('Payments')}
          series={series.map(
            (d) =>
              summary(
                data.invoices.filter((i) => i.date === d),
                data.items,
              ).verified,
          )}
        />
        <Metric
          icon={Users}
          act={() => go('clients')}
          label={'Registered clients'}
          value={n(data.clients.length)}
          caption={'+' + n(newCount) + ' ' + t('this month')}
        />
        <Metric
          icon={PawPrint}
          act={() => go('pets')}
          label={'Registered pets'}
          value={n(data.pets.length)}
          caption={
            n(data.pets.filter((p) => p.species === 'Cat').length) +
            ' ' +
            t('Cat') +
            ' · ' +
            n(data.pets.filter((p) => p.species === 'Dog').length) +
            ' ' +
            t('Dog')
          }
        />
      </div>
      <div className="split dashboard">
        <Trend range={range} setRange={setRange} />
        <Panel title={t('Needs attention')} variant="tasks">
          <Attention />
        </Panel>
      </div>
      <div className="split dashboard">
        <Panel title={t('Today’s schedule')} tools={<ViewSchedule />}>
          <Schedule list={visits.filter((a) => a.status !== 'Completed').slice(0, 5)} compact />
        </Panel>
        <Panel title={t('Month to date')}>
          <Detail label={'Gross verified payments'}>{money(month.verified)}</Detail>
          <Detail label="Refunds">{money(month.refunds)}</Detail>
          <Detail label={'Recognized revenue'}>{money(month.revenue)}</Detail>
          <Detail label="Outstanding">{money(month.outstanding)}</Detail>
          <small>
            {t(
              'Revenue includes unpaid sales after discounts and refunds. Collections show payments received.',
            )}
          </small>
          <Task label="Staff activity" icon={Activity} tone="mint" act={() => open({ type: 'activity' })} />
        </Panel>
      </div>
      <Panel
        title={t('Recent transactions')}
        tools={
          <button className="link" onClick={() => open({ type: 'payments' })}>
            {t('Invoices')}
          </button>
        }
      >
        <DataTable
          headers={['Invoices', 'Client', 'Payment method', 'Paid', 'Status']}
          rows={daily.slice(0, 5).map((i) => [
            <button className="link" onClick={() => open({ type: 'invoice', id: i.id })}>
              {i.id}
            </button>,
            client(pet(i.pet)).name,
            t(i.method),
            money(i.paid),
            <Badge label={summary([i], data.items).outstanding ? (i.paid ? 'Partial' : 'Unpaid') : 'Paid'} />,
          ])}
        />
      </Panel>
    </>
  );
}
export function Doctor() {
  const { t, n, go, selected, pet, day, time, open } = usePortal();
  const { visits } = useOverview();
  const waiting = visits.filter((a) => a.status === 'Arrived');
  const next = visits.find((a) => a.status === 'Scheduled');
  if (!selected)
    return (
      <>
        <DailyHeading title="My clinic">
          <ViewSchedule />
        </DailyHeading>
        <Panel title={t('Today’s schedule')}>
          <Schedule list={visits} compact />
        </Panel>
      </>
    );
  return (
    <>
      <DailyHeading title="My clinic">
        <Action tone="outline" onClick={() => go('appointments')}>
          <CalendarDays />
          {t('View schedule')}
        </Action>
      </DailyHeading>
      <div className="split equal doctorLayout">
        <Panel title={t('Current consultation')} tools={<Badge label={selected.status} />}>
          <ClinicalSummary />
          <div className="row wrap footActions">
            <Action onClick={() => go('consultation/' + selected.id)}>
              <Stethoscope />
              {t('Open consultation')}
            </Action>
            <Action tone="outline" onClick={() => go('prescriptions/' + selected.id)}>
              <FileText />
              {t('Prescriptions')}
            </Action>
          </div>
        </Panel>
        <Panel title={t('Waiting queue') + ' · ' + n(waiting.length)} tools={<ViewSchedule />}>
          {waiting.map((a) => (
            <div key={a.id} className="between line">
              <Patient patient={pet(a.pet)} detail={time(a.time) + ' · ' + t(a.reason)} />
              <Action tone="outline" onClick={() => go('consultation/' + a.id)}>
                {t('Review')}
                <ChevronRight />
              </Action>
            </div>
          ))}
          {!waiting.length && <Empty />}
          {next && (
            <Task
              label={'Next appointment'}
              icon={CalendarClock}
              note={time(next.time) + ' · ' + pet(next.pet).name}
              act={() => open({ type: 'appointment', id: next.id })}
              tone="mint"
            />
          )}
          <Task
            label="Pending lab report"
            icon={FlaskConical}
            note={'LAB-214 · ' + pet(selected.pet).name}
            act={() => go('consultation/' + selected.id)}
            tone="amber"
          />
        </Panel>
      </div>
      <div className="split dashboard">
        <Panel title={t('Today’s schedule')}>
          <Schedule list={visits} compact />
        </Panel>
        <Panel title={t('Upcoming care') + ' · ' + pet(selected.pet).name}>
          {dueCare(pet(selected.pet)).map((d) => (
            <Detail key={d.type} label={d.type}>
              {day(d.date)}
            </Detail>
          ))}
          <button className="link footActions" onClick={() => go('pets/' + selected.pet)}>
            {t('Recent visits')} →
          </button>
        </Panel>
      </div>
    </>
  );
}
export function Reception() {
  const { t, data, money, open, go, n } = usePortal();
  const { visits, daily } = useOverview();
  const [tab, setTab] = useState('All');
  const cash = daily.filter((i) => i.method === 'Cash').reduce((v, i) => v + i.paid, 200000);
  return (
    <>
      <DailyHeading title="Front desk">
        <Action tone="outline" onClick={() => go('billing')}>
          <Receipt />
          {t('Create invoice')}
        </Action>
        <NewAppointment />
      </DailyHeading>
      <div className="receptionBar">
        <button className="row" onClick={() => open({ type: 'search' })}>
          <Users />
          {t('Client, phone or pet name')}
          <kbd>Ctrl K</kbd>
        </button>
        <Action onClick={() => go('clients/new')}>
          <UserPlus />
          {t('New registration')}
        </Action>
      </div>
      <div className="split dashboard">
        <Panel title={t('Today’s schedule') + ' · ' + n(visits.length)} tools={<ViewSchedule />}>
          <Tabs value={tab} options={['All', 'Arrived', 'Scheduled', 'In progress']} change={setTab} />
          <Schedule list={visits.filter((a) => tab === 'All' || a.status === tab)} />
        </Panel>
        <div className="stack">
          <Panel title={t('Doctor availability')}>
            {doctors.map((doc) => (
              <div className="between line" key={doc}>
                <strong>{doc}</strong>
                <Badge
                  label={
                    visits.some((a) => a.doctor === doc && a.status === 'In progress')
                      ? 'In progress'
                      : 'Available'
                  }
                />
              </div>
            ))}
            <button className="link footActions" onClick={() => open({ type: 'emergency', date: today })}>
              {t('Emergency reschedule')} →
            </button>
          </Panel>
          <Panel title={t(data.closing === undefined ? 'Cash drawer open' : 'Cash drawer closed')}>
            <div className="between">
              <strong>{money(data.closing ?? cash)}</strong>
              <small>{t(data.closing === undefined ? 'Expected cash' : 'Counted cash')}</small>
            </div>
            <Task
              label="Outstanding"
              note={money(summary(data.invoices, data.items).outstanding)}
              tone="amber"
              icon={Banknote}
              act={() => open({ type: 'dues' })}
            />
            <Task label="Return entry" icon={RotateCcw} tone="blue" act={() => open({ type: 'return' })} />
            <Task label="Cash closing" icon={Wallet} tone="mint" act={() => open({ type: 'closing' })} />
          </Panel>
        </div>
      </div>
    </>
  );
}
export function Manager() {
  const { data, t, n, money, day, open, go } = usePortal();
  const { daily, monthly, low } = useOverview();
  const [range, setRange] = useState('30 days');
  const start = offset(1 - parseInt(range));
  const filtered = data.invoices.filter((i) => i.date >= start);
  const products = productSales(filtered, data.items).slice(0, 10);
  const month = summary(monthly, data.items);
  return (
    <>
      <DailyHeading title="Business performance">
        <Action onClick={() => go('inventory')}>
          <Boxes />
          {t('Inventory')}
        </Action>
      </DailyHeading>
      <div className="metrics darkBand">
        <Metric
          icon={Wallet}
          act={() => open({ type: 'daily' })}
          label={'Today’s income'}
          value={money(summary(daily, data.items).revenue)}
          caption={t('Recognized revenue')}
        />
        <Metric
          icon={ChartNoAxesCombined}
          act={() => open({ type: 'month' })}
          label={'Monthly income'}
          value={money(month.revenue)}
          caption={t('Month to date')}
        />
        <Metric
          icon={Receipt}
          act={() => open({ type: 'dues' })}
          label="Outstanding"
          value={money(summary(data.invoices, data.items).outstanding)}
          caption={t('Outstanding invoices')}
        />
        <Metric
          icon={ShoppingBag}
          act={() => open({ type: 'month' })}
          label="Sales"
          value={n(monthly.length)}
          caption={t('Invoices') + ' · ' + t('Month to date')}
        />
      </div>
      <div className="split dashboard">
        <Trend range={range} setRange={setRange} bars />
        <Panel title={t('Operations')}>
          <Attention />
        </Panel>
      </div>
      <div className="split dashboard">
        <Panel title={t('Top 10 products')} tools={<small>{t(range)}</small>}>
          <DataTable
            headers={['Product', 'Sold', 'Sales', 'Gross profit']}
            rows={products.map(({ item, units, net, profit }) => [
              <button className="link" onClick={() => open({ type: 'batch', id: item.sku })}>
                {item.name}
              </button>,
              n(units),
              money(net),
              money(profit),
            ])}
          />
        </Panel>
        <div className="stack">
          <Panel title={t('Cash closing')}>
            {[
              ...(data.closing !== undefined
                ? [
                    {
                      date: today,
                      expected:
                        200000 + daily.filter((i) => i.method === 'Cash').reduce((sum, i) => sum + i.paid, 0),
                      counted: data.closing,
                    },
                  ]
                : []),
              ...pastClosings,
            ].map((c) => (
              <div className="between line" key={c.date}>
                <span>
                  {day(c.date)}
                  <small>{money(c.counted)}</small>
                </span>
                <b className={c.counted === c.expected ? '' : 'hazard'}>
                  {t('Difference')} {money(c.counted - c.expected)}
                </b>
              </div>
            ))}
          </Panel>
          <Panel title={t('Doctor commissions')}>
            <small>
              {t(range)} · {t('Sample rate · 10%')} · {t('Matched service fees only')}
            </small>
            {doctors.map((doc) => {
              const visits = data.appointments.filter(
                (a) => a.doctor === doc && a.status === 'Completed' && a.date >= start,
              );
              const fees = visits.reduce(
                (sum, a) =>
                  sum +
                  (data.invoices
                    .find((i) => i.pet === a.pet && i.date === a.date)
                    ?.lines.filter((l) => data.items.find((i) => i.sku === l.sku).category === 'Service')
                    .reduce((v, l) => v + data.items.find((i) => i.sku === l.sku).price * l.qty, 0) ?? 0),
                0,
              );
              return (
                <div className="between line" key={doc}>
                  <span>
                    {doc}
                    <small>
                      {n(visits.length)} {t('Visits')}
                    </small>
                  </span>
                  {money(Math.round(fees / 10))}
                </div>
              );
            })}
          </Panel>
          <Panel title={t('Purchase priorities')}>
            {low.map((i) => (
              <Detail key={i.sku} label={i.name}>
                <button className="link" onClick={() => open({ type: 'batch', id: i.sku })}>
                  {t('Available for sale')} {n(sellable(i))} · {t('Reorder')} {n(i.reorder)}{' '}
                  {t(i.reorder === 1 ? 'Unit' : 'units')}
                </button>
              </Detail>
            ))}
          </Panel>
        </div>
      </div>
    </>
  );
}
