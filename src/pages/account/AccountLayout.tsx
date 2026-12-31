import { Suspense } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import {postgresWorkspace} from '@/lib/api/publicClient';
import { CalendarDays, LayoutDashboard, ShoppingBag, ShoppingCart, UserCircle, LogOut, ChevronRight, Loader2 } from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { AccountLanguageProvider } from './AccountLocale';
import logo from '../../../public/logo1.png';

const NAV_ITEMS = [
  { to: '/account', en:'Overview',bn:'ওভারভিউ', icon: LayoutDashboard, end: true },
  ...(postgresWorkspace?[{to:'/account/appointments',en:'My appointments',bn:'আমার অ্যাপয়েন্টমেন্ট',icon:CalendarDays,end:false}]:[]),
  { to: '/account/orders', en:'My orders',bn:'আমার অর্ডার', icon: ShoppingBag, end: false },
  { to: '/account/cart', en:'Cart',bn:'কার্ট', icon: ShoppingCart, end: false },
  { to: '/account/profile', en:'Profile',bn:'প্রোফাইল', icon: UserCircle, end: false },
];

const NAV_LINK_BASE =
  'text-[#EFFDF0]/70 hover:bg-white/[0.06] hover:text-white rounded-xl transition-colors duration-200';
const NAV_LINK_ACTIVE = 'bg-[#E86A10] text-white font-medium hover:bg-[#E86A10] hover:text-white';

const AccountLayout = () => {
  const { customer, generation, logout } = useCustomerAuth();
  const location = useLocation();
  const current = NAV_ITEMS.find(item=>item.end?item.to===location.pathname:location.pathname.startsWith(item.to))??NAV_ITEMS[0];
  if(!customer)return null;

  return (
    <AccountLanguageProvider key={customer.id+':'+generation} accountId={customer.id}>{(locale,changeLocale)=>{
      const t=(en:string,bn:string)=>locale==='en-BD'?en:bn;
      const currentLabel=t(current.en,current.bn);
      return <SidebarProvider lang={locale}>
      <Sidebar className="border-r-0">
        <SidebarHeader className="p-4">
          <Link to="/" className="flex items-center gap-2 mb-1">
            <img src={logo} alt="Priyo Pet & Vet Care" className="h-10 w-auto" />
          </Link>
          <p className="text-xs text-[#EFFDF0]/70 font-hero-inter uppercase tracking-wider">{t('My account','আমার অ্যাকাউন্ট')}</p>
        </SidebarHeader>
        <SidebarContent className="px-1">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV_ITEMS.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton asChild className={NAV_LINK_BASE}>
                      <NavLink to={item.to} end={item.end} className={({ isActive }) => (isActive ? NAV_LINK_ACTIVE : '')}>
                        <item.icon />
                        <span>{t(item.en,item.bn)}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="p-4 space-y-2.5 border-t border-white/[0.06]">
          <div className="flex items-center gap-2.5 px-1">
            <span className="w-8 h-8 rounded-full bg-[#E86A10] text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
              {customer?.name?.[0]?.toUpperCase() ?? 'A'}
            </span>
            <p className="text-xs text-[#EFFDF0]/50 truncate font-hero-inter">{customer?.email}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full rounded-full bg-transparent border-white/10 text-[#EFFDF0]/80 hover:bg-white/[0.06] hover:text-white"
            onClick={() => logout()}
          >
            <LogOut className="w-4 h-4 mr-2" /> {t('Sign out','লগআউট')}
          </Button>
        </SidebarFooter>
      </Sidebar>

      <SidebarInset className="min-w-0 bg-[#F5FBF6]">
        <header className="sticky top-0 z-10 flex min-w-0 items-center gap-2 border-b border-[#1a3d1a]/[0.06] bg-white/80 px-3 py-3 backdrop-blur-sm sm:gap-3 sm:px-4">
          <SidebarTrigger className="shrink-0 text-[#1a3d1a] hover:bg-[#1a3d1a]/5" />
          <div className="hidden min-w-0 items-center gap-1.5 text-sm text-[#1a3d1a]/70 sm:flex">
            <span className="truncate">{t('My account','আমার অ্যাকাউন্ট')}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate text-[#1a3d1a] font-medium">{currentLabel}</span>
          </div>
          <span className="min-w-0 truncate font-serif-display text-[#1a3d1a] sm:hidden">{t('My account','আমার অ্যাকাউন্ট')}</span>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <select aria-label={t('Account language','অ্যাকাউন্টের ভাষা')} value={locale}
              className="h-9 min-w-0 rounded-md border bg-white px-2 text-sm"
              onChange={event=>changeLocale(event.target.value==='en-BD'?'en-BD':'bn-BD')}>
              <option value="bn-BD" lang="bn">বাংলা</option><option value="en-BD" lang="en">English</option>
            </select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button aria-label={t('Account menu','অ্যাকাউন্ট মেনু')} className="flex items-center gap-2 rounded-full pl-1 pr-3 py-1 hover:bg-[#1a3d1a]/5 transition-colors">
                  <span className="w-8 h-8 rounded-full bg-[#1a3d1a] text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
                    {customer?.name?.[0]?.toUpperCase() ?? 'A'}
                  </span>
                  <span className="hidden lg:block text-sm text-[#1a3d1a]/70 max-w-[160px] truncate">
                    {customer?.email}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="text-xs font-normal text-[#1a3d1a]/50 truncate">
                  {customer?.email}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => logout()} className="text-destructive focus:text-destructive">
                  <LogOut className="w-4 h-4 mr-2" /> {t('Sign out','লগআউট')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-8 max-w-5xl w-full mx-auto font-hero-inter animate-fade-in">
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
    </SidebarProvider>;
    }}</AccountLanguageProvider>
  );
};

export default AccountLayout;
