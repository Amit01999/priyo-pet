import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock3,
  LockKeyhole,
  Plus,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { usePortal } from './context';
import {
  conflict,
  elapsed,
  changeBlocked,
  currentTime,
  doctors,
  occupied,
  offset,
  reasons,
  statuses,
  times,
  today,
  unavailable,
  type Appointment,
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
  IconButton,
  Layer,
  Page,
  Panel,
  Patient,
  Select,
  Tabs,
} from './ui';

export function NewAppointment({ pet, date = today }: { pet?: string; date?: string }) {
  const { role, t, open } = usePortal();
  if (role !== 'reception' && role !== 'admin') return null;
  return (
    <Action onClick={() => open({ type: 'appointment', pet, date })}>
      <Plus />
      {t('New appointment')}
    </Action>
  );
}
export function Schedule({ list, compact = false }: { list: Appointment[]; compact?: boolean }) {
  const { t, pet, role, time, open } = usePortal();
  return (
    <DataTable
      headers={[
        'Time',
        'Patient',
        ...(compact ? [] : [role === 'doctor' ? 'Reason' : 'Doctor']),
        'Status',
        '',
      ]}
      rows={list.map((a) => [
        <b>{time(a.time)}</b>,
        <Patient patient={pet(a.pet)} detail={t(a.reason)} />,
        ...(compact ? [] : [role === 'doctor' ? t(a.reason) : a.doctor]),
        <Badge label={a.status} />,
        <IconButton
          label={t('View appointment') + ' ' + a.id}
          onClick={() => open({ type: 'appointment', id: a.id })}
        >
          <ChevronRight />
        </IconButton>,
      ])}
    />
  );
}
const phone = () => window.matchMedia('(max-width:760px)');
function watchPhone(change: () => void) {
  const query = phone();
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}
export function Calendar() {
  const { data, role, t, n, day, time, pet, open } = usePortal();
  const [date, setDate] = useState(today);
  const [doctor, setDoctor] = useState(role === 'doctor' ? doctors[0] : 'All doctors');
  const mobile = useSyncExternalStore(
    watchPhone,
    () => phone().matches,
    () => false,
  );
  const [selectedView, setView] = useState<string>(
    new URLSearchParams(location.search).has('view') ? 'List' : undefined,
  );
  const view = selectedView ?? (mobile ? 'Agenda' : 'Day');
  const [past, showPast] = useState(false);
  const [free, showFree] = useState(false);
  function jump() {
    setDate(today);
    setView('Day');
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.calRow.now')?.focus());
  }
  const [filter, filterBy] = useState(
    new URLSearchParams(location.search).get('view') === 'waiting' ? 'Arrived' : 'All',
  );
  const week = view === 'Week';
  const dates = week ? Array.from({ length: 7 }, (_, i) => offset(i, date)) : [date];
  const columns = doctor === 'All doctors' ? doctors : [doctor];
  const canBook = ['admin', 'reception'].includes(role);
  const list = data.appointments
    .filter((a) => columns.includes(a.doctor) && dates.includes(a.date))
    .sort((a, b) => a.time.localeCompare(b.time));
  const active = list.filter(occupied);
  const earlier = list.filter(
    (a) => elapsed(date, a.time) && a.status !== 'In progress' && a.status !== 'Arrived',
  );
  const upcoming = list.filter((a) => !earlier.includes(a));
  const available = columns
    .flatMap((doc) =>
      times
        .filter(
          (s) =>
            !elapsed(date, s) &&
            !unavailable(doc, s) &&
            !active.some((a) => a.time === s && a.doctor === doc),
        )
        .map((slot) => ({ doc, slot })),
    )
    .sort((a, b) => a.slot.localeCompare(b.slot));
  return (
    <>
      <Page
        title={t('Appointment calendar')}
        sub={day(date) + ' · ' + t('Appointments') + ' · ' + n(active.length)}
      >
        {canBook && (
          <Action tone="outline" onClick={() => open({ type: 'emergency', date })}>
            <CalendarClock />
            {t('Emergency reschedule')}
          </Action>
        )}
        {date >= today && <NewAppointment date={date} />}
      </Page>
      <Panel>
        <div className="between filters">
          <div className="row wrap">
            <Action
              tone="outline"
              onClick={() => {
                setDate(today);
                filterBy('All');
              }}
            >
              {t('Today')}
            </Action>
            <IconButton label={t('Previous')} onClick={() => setDate(offset(week ? -7 : -1, date))}>
              <ChevronLeft />
            </IconButton>
            <input
              className="date"
              type="date"
              aria-label={t('Date')}
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
            <IconButton label={t('Next')} onClick={() => setDate(offset(week ? 7 : 1, date))}>
              <ChevronRight />
            </IconButton>
          </div>
          <div className="row wrap">
            {role !== 'doctor' && (
              <Select
                label="Doctor"
                options={['All doctors', ...doctors]}
                value={doctor}
                change={setDoctor}
              />
            )}
            <Tabs value={view} options={['Agenda', 'Day', 'Week', 'List']} change={setView} />
          </div>
        </div>
        <div className="between calendarTime">
          <span className="row">
            <Clock3 />
            {t('Dhaka')} · {day(today)} · {time(currentTime)}
          </span>
          <button className="link" onClick={jump}>
            {t('Jump to now')} ↓
          </button>
        </div>
        {view === 'Agenda' ? (
          <div className="stack">
            {upcoming.length ? (
              <>
                <h3>{t('Queue and upcoming')}</h3>
                {upcoming.map((a) => (
                  <button
                    key={a.id}
                    className="agendaRow between"
                    onClick={() => open({ type: 'appointment', id: a.id })}
                  >
                    <strong>{time(a.time)}</strong>
                    <span>
                      {pet(a.pet).name}
                      <small>
                        {a.doctor} · {t(a.reason)}
                      </small>
                    </span>
                    <Badge label={a.status} />
                  </button>
                ))}
              </>
            ) : (
              <Empty text={t('No upcoming visits')} />
            )}
            {canBook && date >= today && (
              <>
                <Action tone="outline" aria-expanded={free} onClick={() => showFree(!free)}>
                  {t('Available slots')} · {n(available.length)}
                </Action>
                {free && (
                  <div className="choiceGrid">
                    {available.map(({ doc, slot }) => (
                      <button
                        className="choice"
                        key={doc + slot}
                        onClick={() => open({ type: 'appointment', date, time: slot, doctor: doc })}
                      >
                        <b>{time(slot)}</b>
                        <small>{doc}</small>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            {!!earlier.length && (
              <>
                <Action tone="outline" aria-expanded={past} onClick={() => showPast(!past)}>
                  {t('Earlier visits')} · {n(earlier.length)}
                </Action>
                {past && <Schedule list={earlier} />}
              </>
            )}
          </div>
        ) : view === 'List' ? (
          <div className="stack">
            <Select label="Status" value={filter} options={['All', ...statuses]} change={filterBy} />
            <Schedule list={list.filter((a) => filter === 'All' || a.status === filter)} />
          </div>
        ) : week ? (
          <div className="week">
            {dates.map((d) => (
              <div key={d}>
                <button
                  className="link"
                  onClick={() => {
                    setDate(d);
                    setView('Day');
                  }}
                >
                  {day(d)}
                </button>
                {list
                  .filter((a) => a.date === d)
                  .map((a) => (
                    <button
                      key={a.id}
                      className="weekItem"
                      onClick={() => open({ type: 'appointment', id: a.id })}
                    >
                      <b>
                        {time(a.time)} · {pet(a.pet).name}
                      </b>
                      <small>{a.doctor}</small>
                      <Badge label={a.status} />
                    </button>
                  ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="calendar" style={{ '--count': columns.length } as React.CSSProperties}>
            <div className="calRow calHeader">
              <span>
                <Clock3 /> {t('Time')}
              </span>
              {columns.map((doc) => (
                <b key={doc}>
                  {doc}
                  <small>
                    {t('Appointments')} · {n(active.filter((a) => a.doctor === doc).length)}
                  </small>
                </b>
              ))}
            </div>
            {times.map((slot) => (
              <div
                className={'calRow ' + (slot === currentTime && date === today ? 'now' : '')}
                tabIndex={-1}
                key={slot}
              >
                <span>
                  {time(slot)}
                  {slot === currentTime && date === today && <small>{t('Now')}</small>}
                </span>
                {columns.map((doc) => {
                  const booking = active.find((a) => a.doctor === doc && a.time === slot);
                  const blocked = unavailable(doc, slot);
                  const released = list.filter((a) => a.doctor === doc && a.time === slot && !occupied(a));
                  return (
                    <div key={doc}>
                      <small className="mobileDoctor">{doc}</small>
                      {released.map((a) => (
                        <button
                          key={a.id}
                          className="released"
                          onClick={() => open({ type: 'appointment', id: a.id })}
                        >
                          {pet(a.pet).name} · {t(a.status)}
                        </button>
                      ))}
                      {booking ? (
                        <button
                          className={'booking status' + statuses.indexOf(booking.status)}
                          onClick={() => open({ type: 'appointment', id: booking.id })}
                        >
                          <span>
                            <b>{pet(booking.pet).name}</b> · {t(booking.reason)}
                          </span>
                          <small>{t(booking.status)}</small>
                        </button>
                      ) : blocked ? (
                        <div className="blocked">
                          <LockKeyhole />
                          {t(slot === '13:00' ? 'Break' : 'Doctor unavailable')}
                        </div>
                      ) : elapsed(date, slot) ? (
                        <span className="elapsed">{t('Elapsed')}</span>
                      ) : (
                        <button
                          className="free"
                          disabled={!canBook}
                          onClick={() => open({ type: 'appointment', date, doctor: doc, time: slot })}
                        >
                          {canBook && <Plus />}
                          {t('Available')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}
export function BookingDrawer() {
  const { t, data, setData, open, overlay, role, go, pet, day, time, client, notify } = usePortal();
  const original = data.appointments.find((a) => a.id === overlay.id);
  const [form, setForm] = useState<Appointment>(
    original ?? {
      id: 'AP-' + (8301 + data.appointments.length),
      date: overlay.date ?? today,
      time: overlay.time ?? '14:00',
      doctor: overlay.doctor ?? doctors[0],
      pet: overlay.pet ?? data.pets[0].id,
      reason: reasons[0],
      status: 'Scheduled',
    },
  );
  const [edit, setEdit] = useState(!original);
  const [cancel, setCancel] = useState(false);
  const [error, setError] = useState('');
  const update = (values: Partial<Appointment>) => {
    setForm({ ...form, ...values });
    setError('');
  };
  const canBook = ['reception', 'admin'].includes(role);
  const patient = pet(form.pet);
  const save = (status = form.status) => {
    const next = { ...form, status };
    if (changeBlocked(original, next)) {
      setError('Choose a current or future time.');
      return;
    }
    if (!form.date || form.date < today || (occupied(next) && conflict(data.appointments, next))) {
      setError(
        'Choose an available doctor, day and time. This slot is unavailable or overlaps another visit.',
      );
      return;
    }
    setData({
      ...data,
      appointments: original
        ? data.appointments.map((a) => (a.id === form.id ? next : a))
        : [...data.appointments, next],
    });
    open(null);
    notify('Appointment updated');
  };
  return (
    <Layer title={t(original ? 'Appointment details' : 'New appointment')} side close={() => open(null)}>
      <div className="stack">
        <div className="between">
          <Patient patient={patient} large />
          <Badge label={form.status} />
        </div>
        <Detail label={'Guardian'}>{client(patient).name}</Detail>
        <Detail label="Reference">{form.id}</Detail>
        {edit ? (
          <>
            <Field label={t('Patient')}>
              <Select
                label="Patient"
                value={form.pet}
                options={data.pets.map((p) => [p.id, p.name + ' · ' + client(p).name])}
                change={(pet) => update({ pet })}
              />
            </Field>
            <Field label={t('Doctor')}>
              <Select
                label="Doctor"
                value={form.doctor}
                options={doctors}
                change={(doctor) => update({ doctor })}
              />
            </Field>
            <Field label={t('Date')}>
              <input
                type="date"
                min={today}
                value={form.date}
                onChange={(e) => update({ date: e.target.value })}
              />
            </Field>
            <Field label={t('Time')}>
              <Select
                label="Time"
                value={form.time}
                options={times.map((s) => [
                  s,
                  time(s) +
                    (elapsed(form.date, s)
                      ? ' · ' + t('Elapsed')
                      : conflict(data.appointments, { ...form, time: s })
                        ? ' · ' + t('Unavailable')
                        : ''),
                ])}
                change={(time) => update({ time })}
              />
            </Field>
            <Field label={t('Reason')}>
              <Select
                label="Reason"
                value={form.reason}
                options={reasons}
                change={(reason) => update({ reason })}
              />
            </Field>
            {error && <Alert danger>{t(error)}</Alert>}
            {error && (
              <div className="row wrap">
                {times
                  .filter((s) => !elapsed(form.date, s) && !conflict(data.appointments, { ...form, time: s }))
                  .slice(0, 3)
                  .map((s) => (
                    <Action key={s} tone="outline" onClick={() => update({ time: s })}>
                      {time(s)}
                    </Action>
                  ))}
              </div>
            )}
            <Action onClick={() => save()}>{t('Save appointment')}</Action>
          </>
        ) : (
          <>
            <Detail label="Doctor">{form.doctor}</Detail>
            <Detail label="Date">
              {day(form.date)} · {time(form.time)}
            </Detail>
            <Detail label="Reason">{t(form.reason)}</Detail>
            {canBook && form.date === today && form.status === 'Scheduled' && (
              <>
                <Action onClick={() => save('Arrived')}>
                  <UserCheck />
                  {t('Check in')}
                </Action>
                <Action tone="outline" onClick={() => save('No-show')}>
                  {t('Mark no-show')}
                </Action>
              </>
            )}
            {canBook && form.date >= today && ['Scheduled', 'Arrived'].includes(form.status) && (
              <>
                <Action tone="outline" onClick={() => setEdit(true)}>
                  {t('Reschedule')}
                </Action>
                <Action tone="danger" onClick={() => setCancel(true)}>
                  {t('Cancel appointment')}
                </Action>
              </>
            )}
            {role === 'doctor' &&
              form.doctor === doctors[0] &&
              ['Arrived', 'In progress'].includes(form.status) && (
                <Action onClick={() => go('consultation/' + form.id)}>
                  <Stethoscope />
                  {t('Open consultation')}
                </Action>
              )}
            {error && <Alert danger>{t(error)}</Alert>}
          </>
        )}
      </div>
      {cancel && (
        <Confirm
          title={t('Cancel appointment')}
          text={patient.name + ' · ' + day(form.date) + ' ' + time(form.time)}
          confirm={() => save('Cancelled')}
          close={() => setCancel(false)}
        />
      )}
    </Layer>
  );
}
export function Emergency() {
  const { overlay, open, data, t, pet, client, time, day } = usePortal();
  const [doctor, setDoctor] = useState(doctors[0]);
  const affected = data.appointments.filter(
    (a) => a.date === overlay.date && a.doctor === doctor && ['Scheduled', 'Arrived'].includes(a.status),
  );
  return (
    <Layer side title={t('Emergency reschedule')} close={() => open(null)}>
      <div className="stack">
        <b>{day(overlay.date)}</b>
        <Select label="Doctor" options={doctors} value={doctor} change={setDoctor} />
        <Alert>{t('Review affected visits individually. Messaging is disabled in the demo.')}</Alert>
        {!affected.length && <Empty />}
        {affected.map((a) => (
          <button key={a.id} className="between line" onClick={() => open({ type: 'appointment', id: a.id })}>
            <b>
              {time(a.time)} · {pet(a.pet).name}
            </b>
            {client(pet(a.pet)).name}
            <ChevronRight />
          </button>
        ))}
      </div>
    </Layer>
  );
}
