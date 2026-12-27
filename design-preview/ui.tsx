import { Button } from '@/components/ui/button';
import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  PawPrint,
  Search,
  X,
} from 'lucide-react';
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { usePortal } from './context';
import { today, type Pet } from './model';

export function Action({
  tone = '',
  busy,
  children,
  ...props
}: ComponentProps<typeof Button> & { tone?: string; busy?: boolean }) {
  return (
    <Button
      type="button"
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy}
      className={'action ' + tone}
    >
      {busy && <Loader2 className="spinner" />}
      {children}
    </Button>
  );
}
export function IconButton({
  label,
  children,
  onClick,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button className="iconBtn" type="button" aria-label={label} onClick={onClick}>
          {children}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="pp-tip" sideOffset={6}>
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
export function Drop({
  trigger,
  items,
  label,
}: {
  label: string;
  trigger: ReactNode;
  items: [string, () => void][];
}) {
  return (
    <Menu.Root>
      <Menu.Trigger className="dropTrigger" aria-label={label}>
        {trigger}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="pp-menu"
          align="end"
          sideOffset={8}
          collisionPadding={10}
          onCloseAutoFocus={(event) => {
            if (document.querySelector('[role=dialog]')) event.preventDefault();
          }}
        >
          {items.map(([text, fn]) => (
            <Menu.Item key={text} onSelect={fn}>
              {text}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
export function Layer({
  title,
  description,
  children,
  close,
  side = false,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  close: () => void;
  side?: boolean;
}) {
  const { t } = usePortal();
  const opener = useRef(document.activeElement);
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="pp-overlay" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current instanceof HTMLElement && opener.current.isConnected)
              opener.current.focus({ preventScroll: true });
          }}
          className={'pp-layer ' + (side ? 'drawer' : '')}
        >
          <div className="between layerTitle">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="iconBtn" aria-label={t('Close')}>
              <X />
            </Dialog.Close>
          </div>
          {description && <Dialog.Description>{description}</Dialog.Description>}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Page({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="pageHead between">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="row wrap">{children}</div>
    </div>
  );
}
export function Panel({
  title,
  tools,
  children,
  variant = '',
}: {
  title?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
  variant?: string;
}) {
  return (
    <section className={'panel ' + variant}>
      {title && (
        <div className="between panelTitle">
          <h2>{title}</h2>
          {tools}
        </div>
      )}
      {children}
    </section>
  );
}
export function Field({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={wide ? 'field wide' : 'field'}>
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Select({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: (string | [string, string])[];
  change: (value: string) => void;
}) {
  const { t } = usePortal();
  return (
    <select aria-label={t(label)} value={value} onChange={(e) => change(e.target.value)}>
      {options.map((option) => {
        const [key, name] = typeof option === 'string' ? [option, t(option)] : option;
        return (
          <option key={key} value={key}>
            {name}
          </option>
        );
      })}
    </select>
  );
}
export function Find({
  value,
  change,
  hint,
  autoFocus = false,
}: {
  value: string;
  change: (v: string) => void;
  hint: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="find">
      <Search />
      <input
        type="search"
        autoFocus={autoFocus}
        placeholder={hint}
        aria-label={hint}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
export function Tabs({
  value,
  options,
  change,
}: {
  value: string;
  options: string[];
  change: (s: string) => void;
}) {
  const { t } = usePortal();
  return (
    <div className="tabs">
      {options.map((item) => (
        <button key={item} type="button" aria-pressed={value === item} onClick={() => change(item)}>
          {t(item)}
        </button>
      ))}
    </div>
  );
}
export function Badge({ label, tone }: { label: string; tone?: string }) {
  const { t } = usePortal();
  const style =
    tone ??
    {
      Scheduled: 'blue',
      Arrived: 'amber',
      'In progress': 'purple',
      Completed: 'green',
      Cancelled: 'red',
      'No-show': 'gray',
      'Low stock': 'amber',
      Expired: 'red',
      'Expiring soon': 'amber',
      Available: 'green',
      'Available for sale': 'green',
      Verified: 'green',
      Paid: 'green',
      Partial: 'amber',
      Pending: 'amber',
      Unpaid: 'red',
      'In stock': 'green',
      'Out of stock': 'red',
      Quarantined: 'amber',
      'Review required': 'amber',
      'Unsaved changes': 'amber',
      Draft: 'blue',
      Finalized: 'green',
      Amended: 'purple',
    }[label] ??
    'gray';
  return <span className={'status ' + style}>{t(label)}</span>;
}
export function Alert({
  children,
  danger = false,
  ok = false,
}: {
  children: ReactNode;
  danger?: boolean;
  ok?: boolean;
}) {
  const Icon = danger ? AlertTriangle : ok ? CheckCircle2 : Info;
  return (
    <div className={'notice ' + (danger ? 'red' : ok ? 'green' : 'amber')} role={danger ? 'alert' : 'status'}>
      <Icon />
      {children}
    </div>
  );
}
export function Portrait({ patient, large = false }: { patient: Pet; large?: boolean }) {
  const index = patient.portrait;
  const placeholder = index === undefined || index >= 9;
  return (
    <span
      className={'portrait ' + (large ? 'large' : '')}
      style={
        patient.photos.length
          ? {
              backgroundImage: 'url(' + patient.photos[0].src + ')',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }
          : !placeholder
            ? { backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 50 + '%' }
            : {
                backgroundImage: 'none',
                backgroundColor: ['#d8f3e9', '#f7ead9', '#e6edff'][index % 3] ?? '#e3f1ef',
                color: '#234b4d',
                display: 'inline-grid',
                placeItems: 'center',
              }
      }
    >
      {placeholder && !patient.photos.length && <b aria-hidden>{patient.name.slice(0, 2)}</b>}
    </span>
  );
}
export function Patient({
  patient,
  large = false,
  detail,
}: {
  patient: Pet;
  large?: boolean;
  detail?: ReactNode;
}) {
  const { t, go, n } = usePortal();
  const months = patient.birth ? Math.floor((Date.parse(today) - Date.parse(patient.birth)) / 2629800000) : 0;
  return (
    <button type="button" className="patient row" onClick={() => go('pets/' + patient.id)}>
      <Portrait patient={patient} large={large} />
      <span>
        <strong>{patient.name}</strong>
        <small>
          {detail ??
            [
              t(patient.species),
              patient.breed,
              large &&
                patient.birth &&
                (months >= 12 ? n(Math.floor(months / 12)) + t(' yr') : n(months) + t(' mo')),
            ]
              .filter(Boolean)
              .join(' · ')}
        </small>
      </span>
    </button>
  );
}
export function Warnings({ patient }: { patient: Pet }) {
  const { role, t } = usePortal();
  if (!patient.allergy && !patient.behavior) return null;
  return (
    <Alert danger>
      <div>
        {role === 'doctor' ? (
          <>
            {patient.allergy && (
              <div>
                <b>{t('Allergy alert')}</b> · {patient.allergy}
              </div>
            )}
            {patient.behavior && (
              <div>
                <b>{t('Handling alert')}</b> · {t(patient.behavior)}
              </div>
            )}
          </>
        ) : (
          t('Medical alert · Ask the doctor before handling')
        )}
      </div>
    </Alert>
  );
}
export function Empty({ text }: { text?: string }) {
  const { t } = usePortal();
  return (
    <div className="empty">
      <PawPrint />
      {text ?? t('No matching records')}
    </div>
  );
}
export function Pager({
  page,
  count,
  size,
  setPage,
}: {
  page: number;
  count: number;
  size: number;
  setPage: (page: number) => void;
}) {
  const { n, t } = usePortal();
  if (!count) return null;
  return (
    <div className="between pager">
      <span>
        {n(count ? page * size + 1 : 0)}–{n(Math.min((page + 1) * size, count))} / {n(count)}
      </span>
      <div className="row">
        <button
          className="iconBtn"
          aria-label={t('Previous page')}
          disabled={!page}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft />
        </button>
        <b>{n(page + 1)}</b>
        <button
          className="iconBtn"
          aria-label={t('Next page')}
          disabled={(page + 1) * size >= count}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  );
}
export function DataTable({ headers, rows }: { headers: ReactNode[]; rows: ReactNode[][] }) {
  const { t } = usePortal();
  const labels = headers.map((h) => (typeof h === 'string' ? t(h) : h));
  return (
    <div className="records">
      <table>
        <thead>
          <tr>
            {labels.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} data-label={typeof labels[j] === 'string' ? labels[j] : ''}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <Empty />}
    </div>
  );
}
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  const { t } = usePortal();
  return (
    <div className="between detail">
      <span>{t(label)}</span>
      <strong>{children}</strong>
    </div>
  );
}
export function Confirm({
  title,
  text,
  confirm,
  close,
}: {
  title: string;
  text: string;
  confirm: () => void;
  close: () => void;
}) {
  const { t } = usePortal();
  return (
    <Layer title={title} description={text} close={close}>
      <div className="end">
        <Action tone="outline" onClick={close}>
          {t('Cancel')}
        </Action>
        <Action onClick={confirm}>{t('Confirm')}</Action>
      </div>
    </Layer>
  );
}
