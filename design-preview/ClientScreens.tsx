import { Switch } from '@/components/ui/switch';
import {
  ArrowUpDown,
  ChevronRight,
  ClipboardList,
  Ellipsis,
  ImagePlus,
  Mail,
  PawPrint,
  Phone,
  Plus,
  ShieldAlert,
  Trash2,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { NewAppointment } from './CalendarScreens';
import { usePortal } from './context';
import { dueCare } from './fixtures';
import {
  allowed,
  localPhone,
  matches,
  familyHistory,
  visitGroup,
  measurements,
  offset,
  species,
  staff,
  summary,
  today,
  validPhoto,
  type Client,
  type Pet,
  type Photo,
} from './model';
import {
  Action,
  Alert,
  Confirm,
  Badge,
  DataTable,
  Detail,
  Drop,
  Empty,
  Field,
  Find,
  IconButton,
  Page,
  Pager,
  Panel,
  Patient,
  Select,
  Tabs,
  Warnings,
} from './ui';

export function Directory({ petsOnly = false }: { petsOnly?: boolean }) {
  const { data, t, day, role, n, money, go, open } = usePortal();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All species');
  const [sort, setSort] = useState(0);
  const [page, setPage] = useState(0);
  const [onlyChecked, showChecked] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const canAdd = allowed(role, 'clients/new');
  const finance = role !== 'doctor';
  const records = data.clients
    .flatMap((c) => {
      const pets = data.pets.filter(
        (p) =>
          p.client === c.id &&
          (filter === 'All species' || filter === p.species) &&
          matches(query, c.name, c.phone, p.name, p.id, c.id),
      );
      return petsOnly
        ? pets.map((p) => ({ id: p.id, c, pets: [p] }))
        : pets.length
          ? [{ id: c.id, c, pets }]
          : [];
    })
    .filter((row) => !onlyChecked || checked.includes(row.id));
  const label = (record: (typeof records)[number]) => (petsOnly ? record.pets[0].name : record.c.name);
  if (sort) records.sort((a, b) => sort * label(a).localeCompare(label(b)));
  const size = 7;
  return (
    <>
      <Page
        title={t(petsOnly ? 'Pet directory' : 'Client directory')}
        sub={n(data.clients.length) + ' ' + t('Clients') + ' · ' + n(data.pets.length) + ' ' + t('Pets')}
      >
        {canAdd && (
          <Action onClick={() => go('clients/new')}>
            <UserPlus />
            {t('New registration')}
          </Action>
        )}
      </Page>
      <Panel>
        <div className="between filters">
          <Find
            value={query}
            change={(s) => {
              setQuery(s);
              setPage(0);
            }}
            hint={t('Client, phone or pet name')}
          />
          <div className="row wrap">
            <Select
              label="Species"
              value={filter}
              options={['All species', ...species]}
              change={(s) => {
                setFilter(s);
                setPage(0);
              }}
            />
            <Action
              tone="outline"
              onClick={() => {
                setSort(sort === 1 ? -1 : 1);
                setPage(0);
              }}
            >
              <ArrowUpDown />
              {t('Name')} {sort === 1 ? '↑' : sort === -1 ? '↓' : ''}
            </Action>
          </div>
        </div>
        {(checked.length > 0 || onlyChecked) && (
          <div className="between selection">
            <b>
              {n(checked.length)} {t('selected')}
            </b>
            <button
              className="link"
              onClick={() => {
                showChecked(!onlyChecked);
                setPage(0);
              }}
            >
              {t(onlyChecked ? 'All' : 'Review selected')}
            </button>
            <Action
              tone="ghost"
              onClick={() => {
                setChecked([]);
                showChecked(false);
                setPage(0);
              }}
            >
              {t('Clear')}
            </Action>
          </div>
        )}
        <small role="status">
          {t('Matches')} · {n(records.length)}
        </small>
        <DataTable
          headers={['', 'Client', 'Pets', 'Last visit', ...(finance ? ['Outstanding'] : []), '']}
          rows={records.slice(page * size, (page + 1) * size).map(({ id, c, pets }) => {
            const owns = (pet: string) => pets.some((p) => p.id === pet);
            const last = data.appointments
              .filter((a) => a.status === 'Completed' && owns(a.pet))
              .map((a) => a.date)
              .sort()
              .at(-1);
            const actions: [string, () => void][] = [
              [t('View client'), () => go('clients/' + c.id)],
              [t('View pet'), () => go('pets/' + pets[0].id)],
            ];
            if (canAdd)
              actions.push(
                [t('Add pet'), () => go('clients/new?client=' + c.id)],
                [t('New appointment'), () => open({ type: 'appointment', pet: pets[0].id })],
              );
            return [
              <input
                type="checkbox"
                checked={checked.includes(id)}
                aria-label={label({ id, c, pets })}
                onChange={(e) =>
                  setChecked(e.target.checked ? [...checked, id] : checked.filter((k) => k !== id))
                }
              />,
              <button className="textLink" onClick={() => go('clients/' + c.id)}>
                <strong>{c.name}</strong>
                <small>
                  {c.phone} · {c.id}
                </small>
              </button>,
              <div className="row wrap">
                {pets.map((p) => (
                  <div key={p.id} className="row">
                    <Patient patient={p} detail={t(p.species)} />
                    {(p.allergy || p.behavior) && (
                      <ShieldAlert className="hazard" aria-label={t('Medical alert')} />
                    )}
                  </div>
                ))}
              </div>,
              day(last),
              ...(finance
                ? [
                    money(
                      summary(
                        data.invoices.filter((i) => data.pets.find((p) => p.id === i.pet)?.client === c.id),
                        data.items,
                      ).outstanding,
                    ),
                  ]
                : []),
              <Drop
                label={t('More actions') + ' · ' + c.name + ' · ' + id}
                trigger={<Ellipsis />}
                items={actions}
              />,
            ];
          })}
        />
        <Pager page={page} count={records.length} size={size} setPage={setPage} />
      </Panel>
    </>
  );
}

export function Registration() {
  const { data, t, n, go, setData, notify } = usePortal();
  const initial = new URLSearchParams(location.search).get('client');
  const [changed, dirty] = useState(false),
    [cancel, askCancel] = useState(false);
  const [errors, mark] = useState<Record<string, string>>({});
  const [find, look] = useState('');
  const candidates = data.clients.filter((c) =>
    matches(find, c.name, c.phone, c.id, ...data.pets.filter((p) => p.client === c.id).map((p) => p.name)),
  );
  const [mode, setMode] = useState(initial ? 'Existing client' : 'New client');
  const [parent, setParent] = useState(data.clients.find((c) => c.id === initial)?.id ?? '');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const draftUrls = useRef(new Set<string>());
  useEffect(() => {
    const urls = draftUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const existing = mode === 'Existing client';
  const duplicates = data.clients.filter((c) => localPhone(c.phone) === localPhone(phone));
  async function preview(files: File[]) {
    setReading(true);
    setError('');
    const batch: string[] = [];
    try {
      const next = await Promise.all(
        files.map(async (file) => {
          if (!validPhoto(file)) throw new Error();
          const image = new Image();
          const src = URL.createObjectURL(file);
          draftUrls.current.add(src);
          batch.push(src);
          image.src = src;
          await image.decode();
          return { src, caption: '', date: today };
        }),
      );
      setPhotos((prev) => [...prev, ...next]);
    } catch {
      batch.forEach((url) => {
        URL.revokeObjectURL(url);
        draftUrls.current.delete(url);
      });
      setError('Select valid JPG or PNG photos up to 5 MB each.');
    } finally {
      setReading(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reading) return;
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) ?? '').trim();
    const issues: Record<string, string> = {};
    if (existing && !candidates.some((c) => c.id === parent)) issues.parent = 'Choose an existing client.';
    if (!existing) {
      if (!get('name')) issues.name = 'Enter a client name.';
      if (!/^01\d{9}$/.test(localPhone(phone)) || !/^[+০-৯0-9 ()-]+$/.test(phone))
        issues.phone = 'Enter a valid Bangladesh phone number.';
      if (get('email') && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(get('email')))
        issues.email = 'Check the email address.';
    }
    if (!get('pet')) issues.pet = 'Enter a pet name.';
    if (get('birth') > today) issues.birth = 'Birth date cannot be in the future.';
    mark(issues);
    if (Object.keys(issues).length) {
      const first =
        event.currentTarget.querySelector<HTMLElement>('[name="' + Object.keys(issues)[0] + '"]') ??
        event.currentTarget.querySelector<HTMLElement>('input[type=search]');
      first?.focus();
      first?.scrollIntoView({ block: 'center' });
      return;
    }
    const client: Client = {
      id: 'CL-' + (2501 + data.clients.length),
      name: get('name'),
      phone,
      whatsapp: get('whatsapp'),
      email: get('email'),
      address: get('address'),
      notes: get('notes'),
      consent,
      joined: today,
    };
    const patient: Pet = {
      id: 'PT-' + (1042 + data.pets.length),
      name: get('pet'),
      species: get('species'),
      breed: get('breed'),
      gender: get('gender'),
      birth: get('birth'),
      color: get('color'),
      chip: get('chip'),
      photos,
      client: existing ? parent : client.id,
      allergy: get('allergy'),
      behavior: get('behavior'),
    };
    // Saved photos stay available until reset. Abandoned drafts are released on unmount.
    photos.forEach((photo) => draftUrls.current.delete(photo.src));
    setData({
      ...data,
      clients: existing ? data.clients : [client, ...data.clients],
      pets: [patient, ...data.pets],
    });
    go('pets/' + patient.id);
    notify('Registration saved in the demo');
  }
  function input(name: string, label: string, type = 'text', required = false) {
    return (
      <Field label={t(label) + (required ? ' *' : '')}>
        <input
          aria-label={t(label) + (required ? ' *' : '')}
          aria-invalid={!!errors[name]}
          aria-describedby={errors[name] ? 'error-' + name : undefined}
          name={name}
          type={type}
          required={required}
          max={type === 'date' ? today : undefined}
        />
        {errors[name] && (
          <small id={'error-' + name} className="hazard">
            {t(errors[name])}
          </small>
        )}
      </Field>
    );
  }
  const actions = (
    <>
      <Action tone="outline" onClick={() => (changed ? askCancel(true) : go('clients'))}>
        {t('Cancel')}
      </Action>
      <Action busy={reading} type="submit">
        <UserPlus />
        {t('Save registration')}
      </Action>
    </>
  );
  return (
    <form
      className="registration"
      onChange={(e) => {
        dirty(true);
        const key = (e.target as HTMLInputElement).name;
        if (errors[key])
          mark((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
      }}
      onSubmit={save}
      noValidate
    >
      <Page title={t('New registration')} sub={t('Fields marked * are required')}>
        <div className="row wrap registrationTop">{actions}</div>
      </Page>
      {cancel && (
        <Confirm
          title={t('Discard registration?')}
          text={t('The unsaved fields and photos will be removed.')}
          close={() => askCancel(false)}
          confirm={() => go('clients')}
        />
      )}
      {error && <Alert danger>{t(error)}</Alert>}
      {Object.keys(errors).length > 0 && (
        <Alert danger>
          <div>
            {t('Check the highlighted fields.')}{' '}
            {Object.values(errors)
              .map((message) => t(message))
              .join(' ')}
          </div>
        </Alert>
      )}
      <div className="split equal">
        <Panel
          title={
            <>
              <UserRound />
              {t('Client details')}
            </>
          }
        >
          <div className="stack">
            <Tabs
              options={['New client', 'Existing client']}
              value={mode}
              change={(s) => {
                setMode(s);
                mark({});
              }}
            />
            {existing && (
              <>
                <Find
                  hint={t('Client, phone or pet name')}
                  value={find}
                  change={(v) => {
                    look(v);
                    setParent('');
                    mark({});
                  }}
                />
                <Select
                  label="Client"
                  value={parent}
                  options={[
                    ['', t('Choose an existing client.')],
                    ...candidates.map((c): [string, string] => [c.id, c.name + ' · ' + c.phone]),
                  ]}
                  change={(v) => {
                    setParent(v);
                    dirty(true);
                    mark({});
                  }}
                />
                {(!parent || !candidates.length) && (
                  <small className={errors.parent ? 'hazard' : ''}>
                    {t(candidates.length ? 'Choose an existing client.' : 'No matching records')}
                  </small>
                )}
                {data.pets
                  .filter((p) => p.client === parent)
                  .map((p) => (
                    <span key={p.id}>
                      {p.name} · {t(p.species)}
                    </span>
                  ))}
              </>
            )}
            <div className="formGrid" hidden={existing}>
              {input('name', 'Full name', 'text', true)}
              <Field label={t('Phone') + ' *'}>
                <input
                  type="tel"
                  aria-label={t('Phone') + ' *'}
                  name="phone"
                  aria-invalid={!!errors.phone}
                  aria-describedby={errors.phone ? 'phoneError' : undefined}
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                />
                {errors.phone && (
                  <small id="phoneError" className="hazard">
                    {t(errors.phone)}
                  </small>
                )}
              </Field>
              {!!duplicates.length && (
                <div className="wide">
                  <Alert>
                    <div>
                      {t('Shared phone found. Verify the family before continuing.')}{' '}
                      {duplicates.map((duplicate) => (
                        <button
                          key={duplicate.id}
                          type="button"
                          className="link"
                          onClick={() => {
                            look('');
                            mark({});
                            setParent(duplicate.id);
                            setMode('Existing client');
                          }}
                        >
                          {duplicate.name} · {duplicate.id}
                        </button>
                      ))}
                    </div>
                  </Alert>
                </div>
              )}
              {input('whatsapp', 'WhatsApp number', 'tel')}
              {input('email', 'Email', 'email')}
              <Field label={t('Address')} wide>
                <input name="address" />
              </Field>
              <Field label={t('Notes')} wide>
                <textarea rows={3} name="notes" />
              </Field>
              <label className="row wide">
                <Switch
                  checked={consent}
                  onCheckedChange={(v) => {
                    setConsent(v);
                    dirty(true);
                  }}
                />
                {t('Consent to appointment messages')}
              </label>
            </div>
          </div>
        </Panel>
        <Panel
          title={
            <>
              <PawPrint />
              {t('Pet details')}
            </>
          }
        >
          <div className="formGrid">
            {input('pet', 'Pet name', 'text', true)}
            <Field label={t('Species')}>
              <select name="species">
                {species.map((s) => (
                  <option key={s} value={s}>
                    {t(s)}
                  </option>
                ))}
              </select>
            </Field>
            {input('breed', 'Breed')}
            <Field label={t('Gender')}>
              <select name="gender">
                {['Unknown', 'Male', 'Female'].map((s) => (
                  <option key={s} value={s}>
                    {t(s)}
                  </option>
                ))}
              </select>
            </Field>
            {input('birth', 'Date of birth', 'date')}
            {input('color', 'Color')}
            {input('chip', 'Microchip number')}
            <label className="upload">
              <ImagePlus />
              {t('Add photos')}
              <small>JPG / PNG · 5 MB</small>
              <input
                aria-label={t('Add photos')}
                type="file"
                multiple
                accept="image/jpeg,image/png"
                disabled={reading}
                onChange={(e) => {
                  void preview([...e.target.files]);
                  e.target.value = '';
                }}
              />
            </label>
            {photos.map((photo, i) => (
              <div className="row wide wrap" key={photo.src}>
                <img className="thumb" src={photo.src} alt={t('Pet details')} />
                <input
                  aria-label={t('Caption')}
                  placeholder={t('Caption')}
                  value={photo.caption}
                  onChange={(e) =>
                    setPhotos(photos.map((p) => (p === photo ? { ...p, caption: e.target.value } : p)))
                  }
                />
                <input
                  type="date"
                  aria-label={t('Date')}
                  value={photo.date}
                  onChange={(e) =>
                    setPhotos(photos.map((p) => (p === photo ? { ...p, date: e.target.value } : p)))
                  }
                />
                <IconButton
                  label={t('Remove') + ' ' + n(i + 1)}
                  onClick={() => {
                    URL.revokeObjectURL(photo.src);
                    draftUrls.current.delete(photo.src);
                    setPhotos(photos.filter((p) => p !== photo));
                  }}
                >
                  <Trash2 />
                </IconButton>
              </div>
            ))}
            {input('allergy', 'Medicine allergies')}
            {input('behavior', 'Behavioral warnings')}
          </div>
        </Panel>
      </div>
      <div className="registrationBottom row wrap">{actions}</div>
    </form>
  );
}

function FamilyBills({ id }: { id: string }) {
  const { data, t, open, day, n, money, pet } = usePortal();
  const { bills, open: dues, total, balances } = familyHistory(data, id);
  const [filter, choose] = useState('Recent invoices');
  const [page, setPage] = useState(0);
  const list =
    filter === 'Outstanding only' ? dues : filter === 'Recent invoices' ? bills.slice(0, 5) : bills;
  return (
    <Panel title={t('Invoice history')} tools={<Badge label={total ? 'Outstanding' : 'Paid'} />}>
      <div className="duePanel">
        <div className="between">
          <strong>{t('Total outstanding')}</strong>
          <strong>{money(total)}</strong>
        </div>
        <small>
          {n(dues.length)} {t('Outstanding invoices')} · {n(bills.length)} {t('Invoices')}
        </small>
        {balances.map((b) => (
          <div className="between" key={b.pet.id}>
            <span>{b.pet.name}</span>
            {money(b.amount)}
          </div>
        ))}
      </div>
      <Tabs
        value={filter}
        options={['Recent invoices', 'View all invoices', 'Outstanding only']}
        change={(key) => {
          choose(key);
          setPage(0);
        }}
      />
      <small>
        {t('Matching invoices')} · {n(list.length)} / {n(bills.length)} · {t('Outstanding')}{' '}
        {money(list.reduce((s, i) => s + i.due, 0))}
      </small>
      {list.slice(page * 5, page * 5 + 5).map(({ invoice: i, due }) => (
        <button key={i.id} className="between line" onClick={() => open({ type: 'invoice', id: i.id })}>
          <span>
            <strong>{i.id}</strong>
            <small>
              {pet(i.pet).name} · {day(i.date)}
            </small>
          </span>
          <b>{due ? money(due) + ' ' + t('Outstanding') : t('Paid')}</b>
          <ChevronRight />
        </button>
      ))}
      {!list.length && <Empty />}
      {list.length > 5 && <Pager count={list.length} page={page} size={5} setPage={setPage} />}
    </Panel>
  );
}
export function ClientProfile({ id }: { id: string }) {
  const { data, t, day, go, open, role, money, pet, time, n } = usePortal();
  const c = data.clients.find((c) => c.id === id);
  if (!c) return <Empty />;
  const pets = data.pets.filter((p) => p.client === id);
  const visits = data.appointments.filter((a) => pets.some((p) => p.id === a.pet));
  const invoices = data.invoices.filter((i) => pets.some((p) => p.id === i.pet));
  return (
    <>
      <Page title={c.name} sub={c.id + ' · ' + t('Client')}>
        {allowed(role, 'clients/new') && (
          <Action tone="outline" onClick={() => go('clients/new?client=' + id)}>
            <Plus />
            {t('Add pet')}
          </Action>
        )}
        <NewAppointment pet={pets[0]?.id} />
      </Page>
      <div className="split reverse">
        <div className="stack">
          <Panel title={t('Client details')}>
            <div className="stack">
              <div className="row">
                <Phone />
                {c.phone}
              </div>
              <div className="row">
                <Mail />
                {c.email || '—'}
              </div>
              <p>{c.address}</p>
              {role !== 'doctor' && (
                <>
                  <Detail label="Outstanding">{money(summary(invoices, data.items).outstanding)}</Detail>
                  <Detail label={'Message consent'}>{c.consent ? t('Granted') : t('Not granted')}</Detail>
                  <small>
                    {c.consent && c.id.startsWith('CL-24')
                      ? day(offset(-1)) + ' · ' + t('Reminder delivered')
                      : t('No messages')}
                  </small>
                </>
              )}
            </div>
          </Panel>
          <Panel title={t('Pets')}>
            {pets.map((p) => (
              <div className="line" key={p.id}>
                <Patient patient={p} large />
              </div>
            ))}
          </Panel>
        </div>
        <div className="stack">
          {role !== 'doctor' && <FamilyBills id={id} />}
          {[
            'Current consultation',
            'Waiting patients',
            'Upcoming appointments',
            'Completed visits',
            'Cancelled',
            'No-show',
          ].map((group) => {
            const rows = visits
              .filter((a) => visitGroup(a.status) === group)
              .sort(
                (a, b) =>
                  (a.date + a.time).localeCompare(b.date + b.time) *
                  (group === 'Upcoming appointments' ? 1 : -1),
              );
            if (!rows.length) return null;
            return (
              <Panel key={group} title={t(group)} tools={<small>{n(rows.length)}</small>}>
                {rows.slice(0, 3).map((a) => (
                  <div key={a.id} className="between line">
                    <Patient patient={pet(a.pet)} detail={t(a.reason)} />
                    <span>
                      {day(a.date)} · {time(a.time)}
                      <small>{a.doctor}</small>
                    </span>
                    <div className="row wrap">
                      <Badge label={a.status} />
                      {(role !== 'doctor' || a.doctor === staff.doctor.name) && (
                        <IconButton
                          label={t('Appointment details') + ' · ' + pet(a.pet).name + ' · ' + a.id}
                          onClick={() => open({ type: 'appointment', id: a.id })}
                        >
                          <ChevronRight />
                        </IconButton>
                      )}
                    </div>
                  </div>
                ))}
                {rows.length > 3 && (
                  <details>
                    <summary>
                      {t('More')} · {n(rows.length - 3)}
                    </summary>
                    {rows.slice(3).map((a) => (
                      <Detail key={a.id} label={pet(a.pet).name}>
                        {day(a.date)} · {time(a.time)} · {t(a.reason)}
                      </Detail>
                    ))}
                  </details>
                )}
              </Panel>
            );
          })}
        </div>
      </div>
    </>
  );
}
export function PetProfile({ id }: { id: string }) {
  const { data, t, role, client, go, day, n } = usePortal();
  const patient = data.pets.find((p) => p.id === id);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tab, setTab] = useState('Timeline');
  if (!patient) return <Empty />;
  const c = client(patient);
  const doctor = role === 'doctor';
  const visits = data.appointments.filter((a) => a.pet === id);
  const active = visits.find(
    (a) => a.doctor === staff.doctor.name && ['Arrived', 'In progress'].includes(a.status),
  );
  const historic = visits
    .filter((a) => a.status === 'Completed')
    .sort((a, b) => b.date.localeCompare(a.date));
  const weights = measurements(data, patient).map((m) => ({ ...m, date: day(m.date) }));
  const events = historic.map((a) => ({
    day: a.date,
    type: 'Visits',
    label: t(a.reason),
    note: a.doctor,
    details: data.visits[a.id]?.notes || a.id,
  }));
  visits.forEach((a) => {
    const note = data.visits[a.id];
    if (note) {
      note.care.forEach((type) =>
        events.push({ day: a.date, type: 'Prevention', label: t(type), note: a.doctor, details: a.id }),
      );
      if (note.files.length)
        events.push({
          day: a.date,
          type: 'Laboratory reports',
          label: note.files.join(', '),
          details: a.id,
          note: a.doctor,
        });
    }
    data.versions[a.id]?.forEach((_v, index) =>
      events.push({
        day: a.date,
        type: 'Prescriptions',
        label: 'Rx ' + a.id + ' · v' + n(index + 1),
        details: (data.items.find((i) => i.sku === _v.sku)?.name ?? '') + ' · ' + _v.instructions,
        note: a.doctor,
      }),
    );
  });
  if (patient.portrait !== undefined)
    ['Laboratory reports', 'Prescriptions', 'Vaccination', 'Deworming', 'Checkup'].forEach((key, i) =>
      events.push({
        day: offset(-i * 4 - 2),
        type: i > 1 ? 'Prevention' : key,
        label: t(key),
        note:
          i === 0
            ? 'LAB-' + patient.id + ' · PDF'
            : i === 1
              ? 'Rx ' + patient.id + ' · v1'
              : staff.doctor.name,
        details: patient.id + ' · ' + t('Demo'),
      }),
    );
  const visible = events
    .filter((e) =>
      doctor
        ? (!from || e.day >= from) && (!to || e.day <= to) && (tab === 'Timeline' || tab === e.type)
        : e.type === 'Visits',
    )
    .sort((a, b) => b.day.localeCompare(a.day));
  return (
    <>
      <Page title={t('Pet profile')} sub={patient.id}>
        <NewAppointment pet={id} />
        {doctor && active && (
          <Action onClick={() => go('consultation/' + active.id)}>{t('Open consultation')}</Action>
        )}
      </Page>
      <Warnings patient={patient} />
      <div className="split reverse">
        <div className="stack">
          <Panel variant="profilePanel">
            <Patient patient={patient} large />
            <Detail label="Guardian">
              <button className="link" onClick={() => go('clients/' + c.id)}>
                {c.name}
              </button>
            </Detail>
            <Detail label="Phone">{c.phone}</Detail>
            <Detail label="Gender">{t(patient.gender)}</Detail>
            <Detail label="Date of birth">{day(patient.birth)}</Detail>
            <Detail label="Color">{patient.color || '—'}</Detail>
            <Detail label="Microchip number">{patient.chip || '—'}</Detail>
            {patient.photos.map((p) => (
              <div key={p.src} className="row">
                <img className="thumb" alt={p.caption} src={p.src} />
                {p.caption} · {day(p.date)}
              </div>
            ))}
          </Panel>
          <Panel title={t('Upcoming care')}>
            {dueCare(patient).map((d) => (
              <Detail key={d.type} label={d.type}>
                {day(d.date)}
              </Detail>
            ))}
            {!dueCare(patient).length && <Empty />}
          </Panel>
        </div>
        <div className="stack">
          {doctor && (
            <Panel
              title={t('Weight history')}
              tools={
                <b>
                  {weights.length
                    ? t('Latest weight') + ' · ' + n(weights.at(-1).kg) + ' kg · ' + weights.at(-1).date
                    : '—'}
                </b>
              }
            >
              {weights.length ? (
                <ResponsiveContainer width="100%" height={130}>
                  <LineChart data={weights} margin={{ left: -24, right: 16, top: 8 }}>
                    <CartesianGrid vertical={false} strokeDasharray="4 4" />
                    <XAxis dataKey="date" minTickGap={32} />
                    <YAxis domain={['dataMin - .5', 'dataMax + .5']} />
                    <Tooltip formatter={(v: number) => [n(v) + ' kg', t('Weight (kg)')]} />
                    <Line
                      dataKey="kg"
                      type="monotone"
                      stroke="#008675"
                      strokeWidth={2.5}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </Panel>
          )}
          <Panel title={t(doctor ? 'Medical timeline' : 'Recent visits')}>
            {doctor && (
              <Tabs
                options={['Timeline', 'Visits', 'Prevention', 'Prescriptions', 'Laboratory reports']}
                change={setTab}
                value={tab}
              />
            )}
            {doctor && (
              <div className="formGrid timelineDates">
                <Field label={t('From')}>
                  <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label={t('To')}>
                  <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
                </Field>
              </div>
            )}
            {visible.map((event, i) => (
              <details key={event.type + event.day + i} className="historyEntry">
                <summary>
                  <ClipboardList />
                  <span>
                    <strong>{event.label}</strong>
                    <small>{event.note}</small>
                  </span>
                  <span className="push">{day(event.day)}</span>
                  <ChevronRight />
                </summary>
                <div>
                  {t(event.type)} · {doctor ? event.details : patient.name}
                </div>
              </details>
            ))}
            {!visible.length && <Empty />}
          </Panel>
        </div>
      </div>
    </>
  );
}
