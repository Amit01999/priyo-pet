import { Suspense } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarClock,
  ListChecks,
  LogOut,
  PawPrint,
  Store,
  Package,
  FolderTree,
  ShoppingCart,
  Users,
  Settings,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { postgresWorkspace } from '@/lib/api/publicClient';
import {Locale,useCommand,useLocale,useText,useWorkspace} from '@/workspace/ui';
import type {WorkspacePreferences} from '@/workspace/Governance';
import '@/workspace/workspace.css';
import {
  AdminCampaignProvider,
  useAdminCampaign,
} from '@/contexts/AdminCampaignContext';

const NAV_ITEMS = [
  { to: '/admin/dashboard', label: 'Campaign Dashboard', bn: 'ক্যাম্পেইন ড্যাশবোর্ড', icon: LayoutDashboard },
  { to: '/admin/appointments', label: 'Appointments', bn: 'অ্যাপয়েন্টমেন্ট', icon: CalendarClock },
  { to: '/admin/slots', label: 'Slot Management', bn: 'সময় ব্যবস্থাপনা', icon: ListChecks },
];

const SHOP_NAV_ITEMS = [
  { to: '/admin/shop-dashboard', label: 'Shop Dashboard', bn: 'দোকানের ড্যাশবোর্ড', icon: Store },
  { to: '/admin/products', label: 'Products', bn: 'পণ্য', icon: Package },
  { to: '/admin/categories', label: 'Categories', bn: 'পণ্যের বিভাগ', icon: FolderTree },
  { to: '/admin/shop-orders', label: 'Shop Orders', bn: 'দোকানের অর্ডার', icon: ShoppingCart },
  { to: '/admin/customers', label: 'Customers', bn: 'ক্রেতা', icon: Users },
  { to: '/admin/shop-settings', label: 'Shop Settings', bn: 'দোকানের সেটিংস', icon: Settings },
];

const NAV_LINK_BASE =
  'text-[#EFFDF0]/70 hover:bg-white/[0.06] hover:text-white rounded-xl transition-colors duration-200';
const NAV_LINK_ACTIVE =
  'bg-[#E86A10] !text-white font-semibold shadow-sm hover:!bg-[#E86A10] hover:!text-white';

const CampaignSelector = () => {
  const t=useText();
  const { campaigns, selectedSlug, setSelectedSlug, isLoading } =
    useAdminCampaign();

  if (isLoading || campaigns.length === 0) return null;

  return (
    <Select value={selectedSlug ?? undefined} onValueChange={setSelectedSlug}>
      <SelectTrigger className="w-full bg-white/[0.06] border-white/10 text-[#EFFDF0] focus:ring-[#E86A10]">
        <SelectValue placeholder={t('Select campaign','ক্যাম্পেইন নির্বাচন করুন')} />
      </SelectTrigger>
      <SelectContent>
        {campaigns.map(c => (
          <SelectItem key={c.slug} value={c.slug}>
            {c.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

const ALL_NAV_ITEMS = [...NAV_ITEMS, ...SHOP_NAV_ITEMS];

const AdminLayoutInner = ({changeLocale,languageBusy=false}:{changeLocale?:(locale:'bn-BD'|'en-BD')=>void;languageBusy?:boolean}) => {
  const { admin, logout } = useAdminAuth();
  const t=useText(), locale=useLocale();
  const location = useLocation();
  const currentItem=ALL_NAV_ITEMS.find(item=>item.to===location.pathname);
  const currentLabel=currentItem?t(currentItem.label,currentItem.bn):t('Dashboard','ড্যাশবোর্ড');

  return (
    <SidebarProvider lang={locale} className={postgresWorkspace?'clinic-admin':undefined}>
      <Sidebar className="border-r-0">
        <SidebarHeader className="p-4">
          <div className="flex items-center gap-2.5 font-poppins font-bold text-white text-lg mb-4 px-1">
            <span className="w-8 h-8 rounded-xl bg-[#E86A10] flex items-center justify-center flex-shrink-0">
              <PawPrint className="w-4 h-4 text-white" />
            </span>
            {t('PriyoPet Admin','প্রিয় পেট প্রশাসন')}
          </div>
        </SidebarHeader>
        <SidebarContent className="px-1">
          {postgresWorkspace && <NavLink to="/admin/workspace" className="clinic-admin-workspace mx-3 rounded-md px-3 py-2 text-sm text-white">
            {t('Staff workspace','কর্মীদের কর্মক্ষেত্র')}</NavLink>}
          <SidebarGroup>
            <SidebarGroupLabel className="text-[#EFFDF0]/40 uppercase tracking-wider text-[10px] font-semibold px-3">
              {t('Shop','দোকান')}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {SHOP_NAV_ITEMS.map(item => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild className={NAV_LINK_BASE}>
                      <NavLink
                        to={item.to}
                        className={({ isActive }) =>
                          isActive ? NAV_LINK_ACTIVE : ''
                        }
                      >
                        <item.icon />
                        <span>{t(item.label,item.bn)}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <CampaignSelector />
          <SidebarGroup>
            <SidebarGroupLabel className="text-[#EFFDF0]/40 uppercase tracking-wider text-[10px] font-semibold px-3">
              {t('Campaign','ক্যাম্পেইন')}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV_ITEMS.map(item => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild className={NAV_LINK_BASE}>
                      <NavLink
                        to={item.to}
                        className={({ isActive }) =>
                          isActive ? NAV_LINK_ACTIVE : ''
                        }
                      >
                        <item.icon />
                        <span>{t(item.label,item.bn)}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="p-4 space-y-2.5 border-t border-white/[0.06]">
          <p className="text-xs text-[#EFFDF0]/50 truncate px-1">
            {admin?.email}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="w-full bg-transparent border-white/10 text-[#EFFDF0]/80 hover:bg-white/[0.06] hover:text-white rounded-xl"
            onClick={() => logout()}
          >
            <LogOut className="w-4 h-4 mr-2" /> {t('Sign out','লগ আউট')}
          </Button>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="bg-[#F5FBF6]">
        <header className="flex items-center gap-3 border-b border-[#1a3d1a]/[0.06] bg-white/80 backdrop-blur-sm px-4 py-3 sticky top-0 z-10">
          <SidebarTrigger className="text-[#1a3d1a] hover:bg-[#1a3d1a]/5" />
          <div className="hidden sm:flex items-center gap-1.5 text-sm text-[#1a3d1a]/45">
            <span>{t('Admin','প্রশাসন')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="text-[#1a3d1a] font-medium">{currentLabel}</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {changeLocale&&<select className="rounded-md border bg-white px-2 py-1.5 text-sm" value={locale} disabled={languageBusy}
              aria-label={t('Administration language','প্রশাসনের ভাষা')} onChange={event=>changeLocale(event.target.value==='bn-BD'?'bn-BD':'en-BD')}>
              <option value="bn-BD" lang="bn">বাংলা</option><option value="en-BD" lang="en">English</option>
            </select>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-full pl-1 pr-3 py-1 hover:bg-[#1a3d1a]/5 transition-colors">
                  <span className="w-8 h-8 rounded-full bg-[#1a3d1a] text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
                    {admin?.email?.[0]?.toUpperCase() ?? 'A'}
                  </span>
                  <span className="hidden sm:block text-sm text-[#1a3d1a]/70 max-w-[160px] truncate">
                    {admin?.email}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="text-xs font-normal text-[#1a3d1a]/50 truncate">
                  {admin?.email}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => logout()}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="w-4 h-4 mr-2" /> {t('Sign out','লগ আউট')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-8 max-w-[1400px] w-full mx-auto animate-fade-in">
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-64">
                <Loader2 className="w-8 h-8 animate-spin text-[#1a3d1a]" />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
};

function IsolatedAdminLayout() {
  const preferences=useWorkspace<WorkspacePreferences>('/preferences');
  const command=useCommand();
  return <Locale.Provider value={preferences.data?.locale??'en-BD'}>
    <AdminLayoutInner languageBusy={command.busy||!preferences.data}
      changeLocale={locale=>{void command.run('patch','/preferences',{locale});}}/>
  </Locale.Provider>;
}

const AdminLayout = () => {
  const {admin}=useAdminAuth();
  if (postgresWorkspace && admin && admin.role!=='admin' && admin.role!=='superadmin') {
    return <Navigate to="/admin/workspace" replace />;
  }
  return <AdminCampaignProvider>{postgresWorkspace?<IsolatedAdminLayout/>:<Locale.Provider value="en-BD"><AdminLayoutInner/></Locale.Provider>}</AdminCampaignProvider>;
};

export default AdminLayout;
