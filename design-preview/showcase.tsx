import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ArrowUpDown, Ellipsis, Info, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePortal } from './context';
import { Trend } from './dashboards';
import { matches, offset, species, statuses, today } from './model';
import {
  Action,
  Alert,
  Badge,
  Confirm,
  DataTable,
  Detail,
  Drop,
  Empty,
  Field,
  Find,
  IconButton,
  Layer,
  Page,
  Pager,
  Panel,
  Patient,
  Select,
  Tabs,
} from './ui';
export function Showcase() {
  const { t, n, notify, open, data, day, time, pet } = usePortal();
  const [layer, setLayer] = useState('');
  const [tab, setTab] = useState('Default');
  const [text, setText] = useState('');
  const [filter, choose] = useState('All');
  const [query, setQuery] = useState('');
  const [range, setRange] = useState('7 days');
  const [page, setPage] = useState(0);
  const [asc, toggle] = useState(true);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(offset(6));
  const [busy, setBusy] = useState(false);
  const pendingSample = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(pendingSample.current), []);
  const records = data.appointments
    .filter(
      (a) =>
        a.date >= start &&
        a.date <= end &&
        (filter === 'All' || a.status === filter) &&
        matches(query, pet(a.pet).name),
    )
    .sort((a, b) => (asc ? 1 : -1) * (a.date + a.time).localeCompare(b.date + b.time));
  const size = 4;
  return (
    <>
      <Page title={t('Design system')} sub="PriyoPet · 3B.UI.2">
        <Action onClick={() => open({ type: 'search' })}>
          <Search />
          {t('Global search')}
        </Action>
      </Page>
      <div className="split equal">
        <Panel title={t('Actions & feedback')}>
          <div className="stack">
            <div className="row wrap">
              <Action onClick={() => notify('Saved')}>
                <Plus />
                {t('Save')}
              </Action>
              <Action tone="outline" onClick={() => setLayer('drawer')}>
                {t('Open drawer')}
              </Action>
              <Action tone="danger" onClick={() => setLayer('confirm')}>
                <Trash2 />
                {t('Remove')}
              </Action>
              <Action tone="ghost" onClick={() => setLayer('dialog')}>
                {t('Dialog')}
              </Action>
              <IconButton label={t('Notifications')} onClick={() => open({ type: 'notifications' })}>
                <Info />
              </IconButton>
            </div>
            <div className="row">
              <Action disabled>{t('Disabled')}</Action>
              <small>{t('Choose a patient before saving.')}</small>
              <Action
                busy={busy}
                onClick={() => {
                  if (pendingSample.current !== undefined) return;
                  setBusy(true);
                  pendingSample.current = setTimeout(() => {
                    pendingSample.current = undefined;
                    setBusy(false);
                    notify('Saved');
                  }, 1200);
                }}
              >
                {t(busy ? 'Loading' : 'Test loading')}
              </Action>
              <Drop
                label={t('More actions')}
                trigger={<Ellipsis />}
                items={[
                  [t('Global search'), () => open({ type: 'search' })],
                  [t('Notifications'), () => open({ type: 'notifications' })],
                ]}
              />
            </div>
            <div className="row wrap">
              {statuses.map((key) => (
                <Badge key={key} label={key} />
              ))}
            </div>
            <Alert danger>
              {t('Medical alert')} · {t('Allergy alert')}
            </Alert>
            <Alert ok>{t('Saved')}</Alert>
            <div>
              <h2>Patient history · চিকিৎসার ইতিহাস</h2>
              <small>PriyoPet — English / বাংলা · ৳১,২৫০.০০</small>
            </div>
          </div>
        </Panel>
        <Panel title={t('Form controls')}>
          <div className="formGrid">
            <Field label={t('Name')}>
              <input
                value={text}
                aria-invalid={text.length === 1}
                onChange={(e) => setText(e.target.value)}
              />
              {text.length === 1 && <small className="hazard">{t('Enter at least two characters')}</small>}
            </Field>
            <Field label={t('Status')}>
              <Select
                label="Status"
                options={['All', ...statuses]}
                value={filter}
                change={(s) => {
                  choose(s);
                  setPage(0);
                }}
              />
            </Field>
            <Field label={t('From')}>
              <input
                type="date"
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  setPage(0);
                }}
              />
            </Field>
            <Field label={t('To')}>
              <input
                type="date"
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value);
                  setPage(0);
                }}
              />
            </Field>
            <Field label={t('Notes')}>
              <textarea rows={3} />
            </Field>
            <Field label={t('Species')}>
              <select multiple>
                {species.map((s) => (
                  <option key={s}>{t(s)}</option>
                ))}
              </select>
            </Field>
            <div className="row wrap wide">
              <label>
                <input type="checkbox" /> {t('Message consent')}
              </label>
              {['Day', 'Week'].map((s) => (
                <label key={s}>
                  <input name="view" type="radio" defaultChecked={s === 'Day'} /> {t(s)}
                </label>
              ))}
              <label className="row">
                <Switch />
                {t('Notifications')}
              </label>
            </div>
          </div>
        </Panel>
      </div>
      <Panel
        title={t('Appointments') + ' · ' + n(records.length)}
        tools={<Tabs value={tab} options={['Default', 'Loading', 'Empty', 'Error']} change={setTab} />}
      >
        {tab === 'Loading' ? (
          <div className="stack" aria-busy="true" role="status" aria-label={t('Loading')}>
            {[1, 2, 3].map((i) => (
              <Skeleton className="loadingBlock" key={i} />
            ))}
          </div>
        ) : tab === 'Empty' ? (
          <Empty />
        ) : tab === 'Error' ? (
          <Alert danger>
            {t('Unable to load records')}{' '}
            <button className="link" onClick={() => setTab('Default')}>
              {t('Retry')}
            </button>
          </Alert>
        ) : (
          <>
            <div className="filters">
              <Find
                hint={t('Pet name')}
                value={query}
                change={(s) => {
                  setQuery(s);
                  setPage(0);
                }}
              />
              <Action tone="outline" onClick={() => toggle(!asc)}>
                <ArrowUpDown />
                {t('Time')}
              </Action>
            </div>
            <DataTable
              headers={['Patient', 'Date', 'Time', 'Status']}
              rows={records
                .slice(size * page, size * (page + 1))
                .map((a) => [
                  <Patient patient={pet(a.pet)} />,
                  day(a.date),
                  time(a.time),
                  <Badge label={a.status} />,
                ])}
            />
            <Pager page={page} count={records.length} size={size} setPage={setPage} />
          </>
        )}
      </Panel>
      <ReviewStates />
      <Panel title={t('Overview')}>
        <DetailSample />
      </Panel>
      <div className="stack">{data && <ShowChart range={range} setRange={setRange} />}</div>
      {layer === 'confirm' ? (
        <Confirm
          title={t('Remove')}
          text={t('Remove this sample?')}
          close={() => setLayer('')}
          confirm={() => {
            setLayer('');
            setText('');
            notify('Saved');
          }}
        />
      ) : (
        layer && (
          <Layer title={t('Design system')} side={layer === 'drawer'} close={() => setLayer('')}>
            <Patient patient={data.pets[0]} large />
          </Layer>
        )
      )}
    </>
  );
}

const reviewStates = [
  'Network unavailable',
  'Permission denied',
  'Read-only record',
  'Stale information',
  'Long content',
];

function ReviewStates() {
  const { t, money } = usePortal();
  const [state, selectState] = useState(reviewStates[0]);
  const [ready, setReady] = useState(false);
  return (
    <Panel title={t('Review states')}>
      <div className="stack">
        <small>{t('Synthetic example. No connection or record changes.')}</small>
        <Field label={t('Review scenario')}>
          <Select
            label="Review scenario"
            value={state}
            options={reviewStates}
            change={(value) => {
              selectState(value);
              setReady(false);
            }}
          />
        </Field>
        {ready ? (
          <Alert ok>{t('Sample refreshed. No records were saved.')}</Alert>
        ) : state === 'Permission denied' ? (
          <Alert danger>{t('This role cannot open the requested record.')}</Alert>
        ) : state === 'Read-only record' ? (
          <Alert>{t('This historical record can be viewed. Editing is unavailable.')}</Alert>
        ) : state === 'Long content' ? (
          <>
            <Detail label="Name">{Array.from({ length: 7 }, () => t('Long sample name')).join(' · ')}</Detail>
            <Detail label="Outstanding">{money(123456789012, true)}</Detail>
          </>
        ) : (
          <>
            <Alert danger={state === 'Network unavailable'}>
              {t(
                state === 'Network unavailable'
                  ? 'Connection unavailable. Your entries are still on this screen.'
                  : 'This view may be outdated. Refresh before continuing.',
              )}
            </Alert>
            <Action tone="outline" onClick={() => setReady(true)}>
              {t('Retry')}
            </Action>
          </>
        )}
      </div>
    </Panel>
  );
}
function DetailSample() {
  const { t, n, data } = usePortal();
  return (
    <div className="row wrap">
      {n(data.clients.length)} {t('Clients')} · {n(data.pets.length)} {t('Pets')}
    </div>
  );
}
function ShowChart({ range, setRange }: { range: string; setRange: (s: string) => void }) {
  const { role } = usePortal();
  return role === 'manager' || role === 'admin' ? <Trend range={range} setRange={setRange} /> : null;
}
