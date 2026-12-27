import {
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Globe2,
  LayoutDashboard,
  Menu,
  MessagesSquare,
  Package,
  PanelLeft,
  PanelsTopLeft,
  Search,
  Settings2,
  ShoppingBag,
  Siren,
  Stethoscope,
  Syringe,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { usePortal } from './context';
import { useLanguage } from './language';
import { currentNav, allowed, matches, roles, screens, staff, today, type Role, type Screen } from './model';
import { Action, Drop, Empty, Find } from './ui';
type Group = {
  label: string;
  icon: LucideIcon;
  screen?: Screen;
  links?: Screen[];
  future?: string[];
  roles?: Role[];
};
const groups: Group[] = [
  { label: 'Clients & pets', icon: Users, links: ['clients', 'pets', 'clients/new'] },
  {
    label: 'Clinic',
    icon: Stethoscope,
    links: ['appointments', 'consultation'],
    future: ['Medical records', 'Laboratory reports'],
  },
  {
    label: 'Preventive care',
    icon: Syringe,
    future: ['Vaccination', 'Deworming', 'Checkup', 'Upcoming & overdue'],
  },
  {
    label: 'Prescriptions',
    icon: FileText,
    links: ['prescriptions'],
    future: ['Templates', 'Consent forms'],
    roles: ['doctor'],
  },
  {
    label: 'Billing & POS',
    icon: CircleDollarSign,
    links: ['billing'],
    future: ['Invoices', 'Payments', 'Returns & refunds', 'Cash closing'],
    roles: ['admin', 'reception'],
  },
  {
    label: 'Pharmacy',
    icon: Package,
    links: ['inventory'],
    future: [
      'Products',
      'Medicines',
      'Categories',
      'Suppliers',
      'Purchases',
      'Stock batches',
      'Stock adjustments',
      'Stock & expiry alerts',
    ],
    roles: ['admin', 'manager', 'reception'],
  },
  {
    label: 'Online shop',
    icon: ShoppingBag,
    future: ['Shop overview', 'Orders', 'Shop settings'],
    roles: ['admin'],
  },
  {
    label: 'Campaigns',
    icon: Siren,
    future: ['Campaign overview', 'Registrations', 'Slot management'],
    roles: ['admin'],
  },
  {
    label: 'Communication',
    icon: MessagesSquare,
    future: ['Messages', 'Templates', 'Reminders', 'Emergency broadcasts', 'Delivery history'],
    roles: ['admin', 'reception'],
  },
  {
    label: 'Reports',
    icon: ChartNoAxesCombined,
    future: ['Sales', 'Revenue', 'Inventory', 'Clinical reports', 'Doctor commissions', 'Profitability'],
    roles: ['admin', 'manager'],
  },
  {
    label: 'Administration',
    icon: Settings2,
    future: ['Staff', 'Roles & permissions', 'Audit logs', 'System settings', 'Backup'],
    roles: ['admin'],
  },
];
export function Sidebar({
  screen,
  collapsed = false,
  expand,
}: {
  screen: Screen;
  collapsed?: boolean;
  expand?: () => void;
}) {
  const { role, t, open } = usePortal();
  const [expanded, setExpanded] = useState<string>();
  const active = groups.find((g) => g.links?.includes(screen))?.label;
  function link(to: Screen, name: string, Icon?: LucideIcon) {
    return (
      <Link
        key={to}
        to={'/' + to}
        className="navItem"
        aria-label={t(name)}
        aria-current={currentNav(screen, to, to === 'appointments' && !!Icon) ? 'page' : undefined}
        title={t(name)}
        onClick={() => open(null)}
      >
        {Icon && <Icon />}
        <span>{t(name)}</span>
      </Link>
    );
  }
  return (
    <div className="rail">
      <Link className="logo row" to={'/' + role} onClick={() => open(null)}>
        <img src="/logo1.png" alt="PriyoPet" />
        <span>
          Priyo<span>Pet</span>
        </span>
      </Link>
      <nav aria-label={t('Workspace')}>
        <p>{t('Overview')}</p>
        {link(role, 'Dashboard', LayoutDashboard)}
        {link('appointments', 'Today’s schedule', CalendarDays)}
        <p>{t('Workspace')}</p>
        {groups
          .filter((g) => !g.roles || g.roles.includes(role))
          .map((group) => {
            const isOpen = !collapsed && (expanded ?? active) === group.label;
            return (
              <div key={group.label}>
                <button
                  className={'navItem ' + (active === group.label ? 'current' : '')}
                  title={t(group.label)}
                  aria-label={t(group.label)}
                  aria-expanded={isOpen}
                  onClick={() => {
                    expand?.();
                    setExpanded(isOpen ? '' : group.label);
                  }}
                >
                  <group.icon />
                  <span>{t(group.label)}</span>
                  <ChevronDown className="chev" />
                </button>
                {isOpen && (
                  <div className="subnav">
                    {group.links?.filter((key) => allowed(role, key)).map((key) => link(key, screens[key]))}
                    {group.future && (
                      <>
                        <small>{t('Planned')}</small>
                        {group.future
                          .filter(
                            (key) =>
                              role !== 'reception' ||
                              !['Purchases', 'Stock adjustments', 'Suppliers'].includes(key),
                          )
                          .map((key) => (
                            <span key={key}>{t(key)}</span>
                          ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
      </nav>
      <div className="railFoot">{link('design-system', 'Design system', PanelsTopLeft)}</div>
    </div>
  );
}

export function Header({ screen, collapse }: { screen: Screen; collapse: () => void }) {
  const { role, t, go, open } = usePortal();
  const member = staff[role];
  const { pathname } = useLocation();
  const details =
    pathname.split('/').filter(Boolean).length > 1 && (screen === 'clients' || screen === 'pets');
  const menu = t('Toggle sidebar');
  const locale = t('Switch language');
  return (
    <header className="topbar">
      <button className="iconBtn desktopToggle" aria-label={menu} onClick={collapse}>
        <PanelLeft />
      </button>
      <button
        className="iconBtn mobileToggle"
        aria-haspopup="dialog"
        aria-label={menu}
        onClick={() => open({ type: 'navigation' })}
      >
        <Menu />
      </button>
      <div className="crumb">
        <Link to={'/' + role}>{t('Workspace')}</Link>
        <ChevronRight />
        {details ? (
          <>
            <Link to={'/' + screen}>{t(screens[screen])}</Link>
            <ChevronRight />
            {t(screen === 'pets' ? 'Pet profile' : 'Client details')}
          </>
        ) : (
          t(screens[screen])
        )}
      </div>
      <button className="command" aria-label={t('Global search')} onClick={() => open({ type: 'search' })}>
        <Search />
        <span>{t('Search anything…')}</span>
        <kbd>Ctrl K</kbd>
      </button>
      <div className="tools">
        <Drop
          label={t('Demo role')}
          trigger={
            <span className="roleSwitch">
              <span>{t('Demo')}</span>
              {t(member.role)}
              <ChevronDown />
            </span>
          }
          items={roles.map((r) => [t(staff[r].role), () => go(r)])}
        />
        <LanguageButton label={locale} />
        <button
          className="iconBtn bell"
          aria-label={t('Notifications')}
          onClick={() => open({ type: 'notifications' })}
        >
          <Bell />
        </button>
        <Drop
          label={t('Profile')}
          trigger={
            <span className="row profile">
              <b>
                {member.name
                  .replace('Dr. ', '')
                  .split(' ')
                  .map((s) => s[0])
                  .join('')}
              </b>
              <span>
                {member.name}
                <small>{t(member.role)}</small>
              </span>
              <ChevronDown />
            </span>
          }
          items={[
            [member.name + ' · ' + t(member.role), () => go(role)],
            [t('Design system'), () => go('design-system')],
            [t('Reset demo data'), () => open({ type: 'reset' })],
          ]}
        />
      </div>
    </header>
  );
}
function LanguageButton({ label }: { label: string }) {
  const { bn } = usePortal();
  const switchLocale = useLanguage();
  return (
    <button className="langToggle" aria-label={label} title={label} onClick={switchLocale}>
      <Globe2 />
      {bn ? 'EN' : 'বাংলা'}
    </button>
  );
}
export function GlobalSearch() {
  const { role, t, data, pet, go, open, day, time } = usePortal();
  const [query, setQuery] = useState('');
  const groups: [string, [string, () => void][]][] = [
    [
      'Clients',
      data.clients
        .filter((c) => matches(query, c.name, c.phone, c.id))
        .map((c) => [c.name + ' · ' + c.phone, () => go('clients/' + c.id)]),
    ],
    [
      'Pets',
      data.pets
        .filter((p) => matches(query, p.name, p.id))
        .map((p) => [p.name + ' · ' + p.breed, () => go('pets/' + p.id)]),
    ],
    [
      'Appointments',
      data.appointments
        .filter(
          (a) =>
            a.date >= today &&
            (role !== 'doctor' || a.doctor === staff.doctor.name) &&
            matches(query, a.id, pet(a.pet).name, a.doctor, a.reason, t(a.reason)),
        )
        .map((a) => [
          a.id + ' · ' + pet(a.pet).name + ' · ' + day(a.date) + ' ' + time(a.time),
          () => open({ type: 'appointment', id: a.id }),
        ]),
    ],
  ];
  if (allowed(role, 'billing') || role === 'manager')
    groups.push([
      'Invoices',
      data.invoices
        .filter((i) => matches(query, i.id, pet(i.pet).name))
        .map((i) => [i.id + ' · ' + pet(i.pet).name, () => open({ type: 'invoice', id: i.id })]),
    ]);
  if (allowed(role, 'inventory'))
    groups.push([
      'Products',
      data.items
        .filter((i) => i.category !== 'Service' && matches(query, i.sku, i.name, i.generic, i.barcode))
        .map((i) => [i.name + ' · ' + i.sku, () => open({ type: 'batch', id: i.sku })]),
    ]);
  const first = groups.find((group) => group[1].length)?.[1][0];
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) first?.[1]();
      }}
    >
      <Find value={query} hint={t('Search by name, phone or ID')} change={setQuery} autoFocus />
      {allowed(role, 'clients/new') && (
        <Action tone="ghost" onClick={() => go('clients/new')}>
          <UserPlus />
          {t('New registration')}
        </Action>
      )}
      {!first && <Empty />}
      {groups
        .filter(([, items]) => items.length)
        .map(([label, items]) => (
          <div className="searchResults" key={label}>
            <h3>{t(label)}</h3>
            {items.slice(0, query ? 6 : 2).map(([text, click]) => (
              <button className="between" key={text} onClick={click}>
                {text}
                <ChevronRight />
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}
