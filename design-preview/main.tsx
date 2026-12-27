import * as Tooltip from '@radix-ui/react-tooltip';
import { CheckCircle2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { BookingDrawer, Calendar, Emergency } from './CalendarScreens';
import { ClientProfile, Directory, PetProfile, Registration } from './ClientScreens';
import { Consultation, Prescriptions } from './clinical';
import { Batch, Billing, CashActions, Inventory, InvoicePreview } from './commerce';
import { Context, display, languageKey, type Overlay } from './context';
import { Admin, DashboardDrawer, Doctor, Manager, Reception } from './dashboards';
import { initialDemo } from './fixtures';
import { Language } from './language';
import { activeVisit, resolveScreen, type Role, roles } from './model';
import './portal.css';
import './responsive.css';
import './refinement.css';
import { GlobalSearch, Header, Sidebar } from './shell';
import { Showcase } from './showcase';
import { Alert, Confirm, Layer } from './ui';

function startRole(path: string): Role {
  const first = path.split('/')[0];
  if (roles.includes(first as Role)) return first as Role;
  if (['consultation', 'prescriptions', 'pets'].includes(first)) return 'doctor';
  return first === 'billing' ? 'reception' : 'admin';
}
export function Preview() {
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname.slice(1).replace(/\/$/, '');
  useEffect(() => {
    const viewport = window.visualViewport;
    function size() {
      document.documentElement.style.setProperty(
        '--visible-height',
        (viewport?.height ?? window.innerHeight) + 'px',
      );
      document.documentElement.style.setProperty('--visible-top', (viewport?.offsetTop ?? 0) + 'px');
      document.documentElement.classList.toggle(
        'shortViewport',
        (viewport?.height ?? window.innerHeight) < 500,
      );
    }
    size();
    viewport?.addEventListener('resize', size);
    viewport?.addEventListener('scroll', size);
    return () => {
      viewport?.removeEventListener('resize', size);
      viewport?.removeEventListener('scroll', size);
    };
  }, []);
  const [role, setRole] = useState<Role>(() => startRole(path));
  const screen = resolveScreen(path, role);
  const id = path.split('/')[1];
  const [data, setData] = useState(initialDemo);
  const [overlay, open] = useState<Overlay | null>(null);
  const [collapsed, collapse] = useState(false);
  const [notice, notify] = useState('');
  const [locale, setLocale] = useState(() => display(localStorage.getItem(languageKey)).locale);
  const dirty = Object.keys(data.edits).length > 0 || Object.keys(data.notesInProgress).length > 0;
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const formatting = display(locale);
  const { t, bn } = formatting;
  const [generation, setGeneration] = useState(0);
  function go(to: string) {
    open(null);
    if (roles.includes(to as Role) && to !== role) {
      notify('');
      setRole(to as Role);
    }
    navigate('/' + to);
  }
  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.setItem(languageKey, locale);
  }, [locale]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open({ type: 'search' });
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    open(null);
    window.scrollTo(0, 0);
    document.querySelector('h1')?.focus({ preventScroll: true });
  }, [location.key]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => notify(''), 2600);
    return () => clearTimeout(timeout);
  }, [notice]);
  const clinical = screen === 'consultation' || screen === 'prescriptions';
  const selected = activeVisit(data.appointments, clinical ? id : undefined);
  const unavailableVisit = clinical && id && !selected;
  const views = {
    admin: <Admin />,
    manager: <Manager />,
    reception: <Reception />,
    doctor: <Doctor />,
    clients: id ? <ClientProfile id={id} /> : <Directory />,
    pets: id ? <PetProfile id={id} /> : <Directory petsOnly />,
    'clients/new': <Registration />,
    appointments: <Calendar />,
    consultation: selected ? <Consultation /> : <Calendar />,
    prescriptions: selected ? <Prescriptions /> : <Calendar />,
    billing: <Billing />,
    inventory: <Inventory />,
    'design-system': <Showcase />,
  };
  const close = () => open(null);
  function showOverlay() {
    if (!overlay) return null;
    switch (overlay.type) {
      case 'navigation':
        return (
          <Layer title={t('Workspace')} close={close} side>
            <Sidebar screen={screen} />
          </Layer>
        );
      case 'search':
        return (
          <Layer title={t('Global search')} close={close}>
            <GlobalSearch />
          </Layer>
        );
      case 'reset':
        return (
          <Confirm
            title={t('Reset demo data')}
            text={t('Discard local changes and restore the sample records?')}
            close={close}
            confirm={() => {
              data.pets.forEach((p) => p.photos.forEach((photo) => URL.revokeObjectURL(photo.src)));
              setData(initialDemo());
              setGeneration((g) => g + 1);
              go(role);
              notify('Demo data restored');
            }}
          />
        );
      case 'appointment':
        return <BookingDrawer />;
      case 'emergency':
        return <Emergency />;
      case 'invoice':
        return <InvoicePreview invoice={data.invoices.find((i) => i.id === overlay.id)} close={close} />;
      case 'closing':
      case 'return':
        return <CashActions />;
      case 'batch':
        return <Batch />;
      default:
        return <DashboardDrawer />;
    }
  }
  return (
    <Context.Provider
      value={{
        ...formatting,
        data,
        setData,
        role,
        go,
        overlay,
        open,
        notify,
        selected,
        pet: (id) => data.pets.find((p) => p.id === id),
        client: (pet) => data.clients.find((c) => c.id === pet.client),
      }}
    >
      <Language.Provider value={() => setLocale(bn ? 'en-BD' : 'bn-BD')}>
        <Tooltip.Provider delayDuration={300}>
          <div className={'portal ' + (collapsed ? 'collapsed' : '')}>
            <aside>
              <Sidebar
                key={screen + role}
                screen={screen}
                collapsed={collapsed}
                expand={() => collapse(false)}
              />
            </aside>
            <div className="workspace">
              <Header screen={screen} collapse={() => collapse((v) => !v)} />
              <main data-screen={screen} key={location.key + generation}>
                {unavailableVisit && (
                  <Alert>
                    {t(
                      'This visit is no longer available to edit. Open the schedule and select an active visit.',
                    )}
                  </Alert>
                )}
                {views[screen]}
              </main>
            </div>
            {showOverlay()}
            {notice && (
              <div className="noticeToast row" role="status">
                <CheckCircle2 />
                {t(notice)}
              </div>
            )}
          </div>
        </Tooltip.Provider>
      </Language.Provider>
    </Context.Provider>
  );
}
createRoot(document.getElementById('root')!).render(
  <BrowserRouter basename="/design-preview">
    <Routes>
      <Route path="*" element={<Preview />} />
    </Routes>
  </BrowserRouter>,
);
