import {
  Calculator,
  AlertTriangle,
  Search,
  ChevronRight,
  Check,
  ClipboardList,
  FileText,
  History,
  Paperclip,
  Printer,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { usePortal } from './context';
import { careTypes } from './fixtures';
import {
  type Rx,
  type Visit,
  matches,
  sellable,
  today,
  availability,
  measurements,
  samePrescription,
} from './model';
import {
  Action,
  Alert,
  Badge,
  Confirm,
  Detail,
  Empty,
  Field,
  Layer,
  Page,
  Panel,
  Patient,
  Select,
  Warnings,
} from './ui';

const templates = ['Choose template', 'Routine review', 'Follow-up review'];
function template(value: string): Rx {
  return {
    sku: value === templates[1] ? 'PP-1003' : value === templates[2] ? 'PP-1004' : '',
    template: value,
    frequency: '',
    dose: '',
    duration: '',
    follow: '',
    instructions: value === templates[0] ? '' : '[Sample only]',
  };
}
export function ClinicalSummary() {
  const { t, selected, pet, client, go, data, day, n } = usePortal();
  const patient = pet(selected.pet);
  const weight = measurements(data, patient).at(-1);
  return (
    <div className="stack clinicalSummary">
      <Patient patient={patient} large />
      <Warnings patient={patient} />
      <Detail label="Guardian">{client(patient).name}</Detail>
      <Detail label="Latest weight">
        {weight ? n(weight.kg) + ' kg · ' + day(weight.date) : t('Not recorded')}
      </Detail>
      <Detail label="Phone">{client(patient).phone}</Detail>
      <Detail label="Reason">{t(selected.reason)}</Detail>
      <Action tone="outline" onClick={() => go('pets/' + patient.id)}>
        <History />
        {t('Medical timeline')}
      </Action>
    </div>
  );
}
export function Consultation() {
  const { data, t, pet, selected, setData, go, day, time, notify } = usePortal();
  const patient = pet(selected.pet);
  const [consent, setConsent] = useState(false);
  const [finish, setFinish] = useState(false);
  const current = data.notesInProgress[selected.id];
  const savedRx = data.edits[selected.id] ?? data.drafts[selected.id];
  const visit: Visit = current?.visit ??
    data.visits[selected.id] ?? {
      weight: '',
      temperature: '',
      symptoms: '',
      diagnosis: '',
      notes: '',
      files: [],
      care: [],
    };
  const choice = current?.choice ?? templates[0];
  const [saved, setSaved] = useState(false);
  function setVisit(value: Visit, nextChoice = choice) {
    setSaved(false);
    setData({
      ...data,
      notesInProgress: { ...data.notesInProgress, [selected.id]: { visit: value, choice: nextChoice } },
    });
  }
  function save(next?: string) {
    const appointments = data.appointments.map((a) =>
      a.id === selected.id ? { ...a, status: finish ? 'Completed' : 'In progress' } : a,
    );
    const notesInProgress = { ...data.notesInProgress };
    delete notesInProgress[selected.id];
    const edits = { ...data.edits };
    if (!savedRx && choice !== templates[0]) edits[selected.id] = template(choice);
    setData({
      ...data,
      appointments,
      notesInProgress,
      edits,
      visits: { ...data.visits, [selected.id]: visit },
    });
    setSaved(true);
    notify('Consultation saved in the demo');
    if (next) go(next);
  }
  function field(key: keyof Omit<Visit, 'files' | 'care'>, label: string, multiline = false) {
    const attrs = {
      value: visit[key],
      onChange: (e) => {
        setVisit({ ...visit, [key]: e.target.value });
        setSaved(false);
      },
    };
    return (
      <Field label={t(label)} wide={multiline}>
        {multiline ? <textarea rows={2} {...attrs} /> : <input {...attrs} type="number" min="0" step="0.1" />}
      </Field>
    );
  }
  return (
    <>
      <Page
        title={t('Consultation') + ' · ' + patient.name}
        sub={selected.id + ' · ' + selected.doctor + ' · ' + day(selected.date) + ' ' + time(selected.time)}
      >
        <Action tone="outline" onClick={() => save()}>
          <Save />
          {t('Save notes')}
        </Action>
        <Action onClick={() => save('prescriptions/' + selected.id)}>
          <FileText />
          {t('Write prescription')}
        </Action>
      </Page>
      <div className="split reverse">
        <div className="stack">
          <Panel>
            <ClinicalSummary />
          </Panel>
          <Panel title={t('Recent visits')}>
            {data.appointments
              .filter((a) => a.pet === patient.id && a.status === 'Completed')
              .slice(0, 3)
              .map((a) => (
                <Detail key={a.id} label={a.reason}>
                  {day(a.date)}
                </Detail>
              ))}
          </Panel>
        </div>
        <div className="stack">
          <Panel
            title={
              <>
                <ClipboardList />
                {t('Visit notes')}
              </>
            }
            tools={<Badge label={current ? 'Unsaved changes' : saved ? 'Saved' : selected.status} />}
          >
            <div className="formGrid">
              {field('weight', 'Weight (kg)')}
              {field('temperature', 'Temperature (°C)')}
              {field('symptoms', 'Symptoms', true)}
              {field('diagnosis', 'Diagnosis', true)}
              {field('notes', 'Clinical notes', true)}
              <label className="upload wide">
                <Paperclip />
                {t('Attach sample lab file')}
                <input
                  type="file"
                  aria-label={t('Laboratory reports')}
                  multiple
                  accept="application/pdf,image/png,image/jpeg"
                  onChange={(e) => setVisit({ ...visit, files: [...e.target.files].map((f) => f.name) })}
                />
              </label>
              <small className="wide">{visit.files.join(', ')}</small>
            </div>
          </Panel>
          <Panel title={t('Visit actions')}>
            <div className="stack">
              <div className="row wrap">
                {careTypes.map((type) => (
                  <label className="row" key={type}>
                    <input
                      type="checkbox"
                      checked={visit.care.includes(type)}
                      onChange={(e) =>
                        setVisit({
                          ...visit,
                          care: e.target.checked
                            ? [...visit.care, type]
                            : visit.care.filter((i) => i !== type),
                        })
                      }
                    />
                    {t(type)}
                  </label>
                ))}
              </div>
              {savedRx ? (
                <small>{t('Continue the existing prescription in the editor.')}</small>
              ) : (
                <Select
                  label="Templates"
                  options={templates}
                  value={choice}
                  change={(v) => setVisit(visit, v)}
                />
              )}
              <Action tone="outline" onClick={() => setConsent(true)}>
                <ShieldCheck />
                {t('Surgery consent')}
              </Action>
              {(data.edits[selected.id] || (!savedRx && choice !== templates[0])) && (
                <Alert>{t('Save the prescription draft before completing this visit.')}</Alert>
              )}
              <Action
                disabled={!!data.edits[selected.id] || (!savedRx && choice !== templates[0])}
                onClick={() => setFinish(true)}
              >
                <Check />
                {t('Complete visit')}
              </Action>
            </div>
          </Panel>
        </div>
      </div>
      {finish && (
        <Confirm
          title={t('Complete visit')}
          text={patient.name + ' · ' + selected.id}
          close={() => setFinish(false)}
          confirm={() => save('doctor')}
        />
      )}
      {consent && (
        <Layer title={t('Surgery consent')} close={() => setConsent(false)}>
          <div className="paper">
            <img src="/logo1.png" alt="PriyoPet" />
            <h2>{t('Surgery consent')}</h2>
            <Detail label="Patient">{patient.name}</Detail>
            <Detail label="Guardian">{data.clients.find((c) => c.id === patient.client).name}</Detail>
            <Detail label="Doctor">{selected.doctor}</Detail>
            <Alert>{t('Unsigned sample. Wording awaits approval.')}</Alert>
          </div>
        </Layer>
      )}
    </>
  );
}
export function Prescriptions() {
  const { selected, pet, data, t, go, setData, notify, day, n, client } = usePortal();
  const id = selected.id,
    patient = pet(selected.pet);
  const versions = data.versions[id] ?? [];
  const original = data.drafts[id] ?? template(templates[0]);
  const rx = data.edits[id] ?? original;
  const dirty = !!data.edits[id];
  const [query, setQuery] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [context, showContext] = useState(false);
  const [preview, setPreview] = useState<Rx>();
  const [replace, askReplace] = useState('');
  const [searching, search] = useState(false);
  const [active, index] = useState(-1);
  const items = data.items.filter((i) => i.category === 'Medicine' && matches(query, i.name, i.generic));
  const item = data.items.find((i) => i.sku === rx.sku);
  const finalized = samePrescription(rx, versions.at(-1));
  const state = dirty
    ? 'Unsaved changes'
    : finalized
      ? versions.length > 1
        ? 'Amended'
        : 'Finalized'
      : data.drafts[id]
        ? 'Draft'
        : 'New draft';
  const issue = !item
    ? 'Select an available medicine to finalize.'
    : !sellable(item)
      ? availability(item)
      : rx.follow && rx.follow < today
        ? 'Check the follow-up date.'
        : finalized
          ? 'This version is already final. Edit to amend.'
          : '';
  function update(value: Rx) {
    const edits = { ...data.edits };
    if (samePrescription(value, original)) delete edits[id];
    else edits[id] = value;
    setData({ ...data, edits });
  }
  function save(final = false) {
    if (final && issue) return;
    const edits = { ...data.edits };
    delete edits[id];
    setData({
      ...data,
      edits,
      drafts: { ...data.drafts, [id]: rx },
      versions: final ? { ...data.versions, [id]: [...versions, rx] } : data.versions,
    });
    setConfirm(false);
    notify(final ? 'New demo version saved' : 'Draft saved');
  }
  function select(sku: string) {
    update({ ...rx, sku });
    setQuery('');
    index(-1);
    search(false);
  }
  function field(key: keyof Rx, label: string) {
    return (
      <Field label={t(label)}>
        <input
          value={rx[key]}
          type={key === 'follow' ? 'date' : 'text'}
          min={key === 'follow' ? today : undefined}
          onChange={(e) => update({ ...rx, [key]: e.target.value })}
        />
      </Field>
    );
  }
  const version = preview && versions.indexOf(preview) + 1;
  const panel = (
    <Panel>
      <ClinicalSummary />
      <button className="link footActions" onClick={() => go('consultation/' + id)}>
        {t('Clinical notes')} · {id}
      </button>
    </Panel>
  );
  return (
    <>
      <Page title={t('Prescription editor')} sub={selected.doctor + ' · ' + id + ' · ' + day(selected.date)}>
        <Badge label={state} />
      </Page>
      <div className="rxGrid">
        <div className="rxSide">
          <div className="patientContext">{panel}</div>
          <Panel variant="versionLog" title={t('Version history')}>
            {versions.map((v, i) => (
              <button className="line between" key={i} onClick={() => setPreview(v)}>
                <span>
                  v{n(i + 1)} · {t(v.template)}
                  <small>
                    {t(i ? 'Amended' : 'Finalized')} · {data.items.find((p) => p.sku === v.sku)?.name}
                  </small>
                </span>
                <FileText />
              </button>
            ))}
            {!versions.length && <Empty text={t('No finalized versions')} />}
          </Panel>
        </div>
        <div className="rxMain">
          <button type="button" className="clinicalBar" onClick={() => showContext(true)}>
            <b>{patient.name}</b>
            {(patient.allergy || patient.behavior) && (
              <span className="row hazard">
                <AlertTriangle />
                {t('Medical alert')}
              </span>
            )}
            <ChevronRight />
          </button>
          <Panel
            title={t('Medication')}
            tools={
              <Select
                label="Templates"
                options={templates}
                value={rx.template}
                change={(key) => {
                  if (dirty || data.drafts[id]) askReplace(key);
                  else update(template(key));
                }}
              />
            }
          >
            <div className="stack">
              <label className="find">
                <Search />
                <input
                  type="search"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-controls="medicines"
                  aria-expanded={!item || searching}
                  aria-activedescendant={active >= 0 ? 'option-' + active : undefined}
                  aria-label={t('Search medicine or generic name')}
                  placeholder={t('Search medicine or generic name')}
                  value={query}
                  onFocus={() => search(true)}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    index(-1);
                    search(true);
                  }}
                  onKeyDown={(e) => {
                    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                      e.preventDefault();
                      search(true);
                      const direction = e.key === 'ArrowDown' ? 1 : -1;
                      let next = active < 0 && direction < 0 ? 0 : active;
                      for (let j = 0; j < items.length; j++) {
                        next = (next + direction + items.length) % items.length;
                        if (sellable(items[next])) {
                          index(next);
                          document.getElementById('option-' + next)?.scrollIntoView({ block: 'nearest' });
                          break;
                        }
                      }
                    } else if (e.key === 'Enter' && active >= 0 && sellable(items[active]))
                      select(items[active].sku);
                    else if (e.key === 'Escape') {
                      search(false);
                      index(-1);
                      setQuery('');
                    }
                  }}
                />
              </label>
              <div role="listbox" aria-label={t('Medicines')} id="medicines" hidden={!!item && !searching}>
                {items.map((i, k) => (
                  <button
                    type="button"
                    className="medicineOption between"
                    key={i.sku}
                    role="option"
                    id={'option-' + k}
                    disabled={!sellable(i)}
                    aria-selected={i.sku === rx.sku}
                    data-active={active === k}
                    onClick={() => select(i.sku)}
                  >
                    <span>
                      <strong>{i.name}</strong> · {i.generic}
                    </span>
                    <small>
                      {sellable(i) ? t('Available for sale') + ' · ' + n(sellable(i)) : t(availability(i))}
                    </small>
                  </button>
                ))}
              </div>
              {!items.length && <Empty />}
              {item && (
                <div className="rxSelection between">
                  <span>
                    <strong>{item.name}</strong> · {item.generic}
                  </span>
                  <Badge label={sellable(item) ? 'In stock' : availability(item)} />
                </div>
              )}
              <div className="formGrid rxFields">
                {field('dose', 'Dose')}
                {field('frequency', 'Frequency')}
                {field('duration', 'Duration')}
                <Field label={t('Instructions')} wide>
                  <textarea
                    aria-label={t('Instructions')}
                    rows={2}
                    value={rx.instructions}
                    onChange={(e) => update({ ...rx, instructions: e.target.value })}
                  />
                </Field>
                {field('follow', 'Follow-up date')}
                <small className="row wide">
                  <Calculator />
                  {t('Dose calculator · veterinary approval required')}
                </small>
              </div>
              <div role="status">
                <small>{t(issue || (dirty ? 'Changes kept in this tab until saved.' : 'Draft saved'))}</small>
              </div>
              <div className="row wrap rxActions">
                <Action tone="outline" onClick={() => setPreview(rx)}>
                  <Printer />
                  {t('Print preview')}
                </Action>
                <Action
                  tone="outline"
                  title={!dirty ? t('No unsaved changes') : undefined}
                  disabled={!dirty}
                  onClick={() => save()}
                >
                  <Save />
                  {t('Save draft')}
                </Action>
                <Action disabled={!!issue} onClick={() => setConfirm(true)}>
                  <Check />
                  {t(versions.length ? 'Finalize amendment' : 'Finalize')}
                </Action>
              </div>
            </div>
          </Panel>
        </div>
      </div>
      {context && (
        <Layer title={patient.name + ' · ' + id} close={() => showContext(false)}>
          {panel}
        </Layer>
      )}
      {replace && (
        <Confirm
          title={t('Replace draft fields?')}
          text={t('The template will replace the current medication and instructions.')}
          close={() => askReplace('')}
          confirm={() => {
            update(template(replace));
            askReplace('');
            search(false);
            setQuery('');
            index(-1);
          }}
        />
      )}
      {confirm && (
        <Confirm
          title={t(versions.length ? 'Finalize amendment' : 'Finalize')}
          text={
            patient.name +
            ' · ' +
            id +
            ' · ' +
            item.name +
            ' · v' +
            n(versions.length + 1) +
            ' — ' +
            t('Save a read-only demo version? Changes will create another version.')
          }
          close={() => setConfirm(false)}
          confirm={() => save(true)}
        />
      )}
      {preview && (
        <Layer title={t('Print preview')} close={() => setPreview(undefined)}>
          <div className="paper">
            <img src="/logo1.png" alt="PriyoPet" />
            <h2>
              {t('Prescriptions')} · {t('Demo')} ·{' '}
              {version ? 'v' + n(version) + ' ' + t(version > 1 ? 'Amended' : 'Finalized') : t(state)}
            </h2>
            <Detail label="Patient">
              {patient.name} · {id}
            </Detail>
            <Detail label="Guardian">{client(patient).name}</Detail>
            <Warnings patient={patient} />
            <Detail label="Doctor">
              {selected.doctor} · {day(selected.date)}
            </Detail>
            <Detail label="Medicine">{data.items.find((i) => i.sku === preview.sku)?.name ?? '—'}</Detail>
            {['dose', 'frequency', 'duration', 'instructions', 'follow'].map((key, i) => (
              <Detail
                key={key}
                label={['Dose', 'Frequency', 'Duration', 'Instructions', 'Follow-up date'][i]}
              >
                {key === 'follow' ? day(preview.follow) : preview[key] || '—'}
              </Detail>
            ))}
            <small>{t('QR verification inactive · sample only')}</small>
          </div>
        </Layer>
      )}
    </>
  );
}
