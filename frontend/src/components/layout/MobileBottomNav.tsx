'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChefHat,
  ClipboardList,
  Grid3X3,
  LayoutDashboard,
  MoreHorizontal,
  Package,
  ShoppingCart,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations, type AppConfig } from 'use-intl';
import { useAuthStore } from '@/store/auth';
import { usePosSettingsStore } from '@/store/pos-settings';
import { useSidebar } from '@/components/ui/sidebar';
import { tenantCan } from '@/lib/permissions';
import { cn, normalizePathname } from '@/lib/utils';
import type { PermissionId } from '@shared/permissions';

type NavKey = keyof AppConfig['Messages']['nav'];

interface MobileTabItem {
  href: string;
  labelKey: NavKey;
  icon: LucideIcon;
  permission: PermissionId;
}

export default function MobileBottomNav() {
  const pathname = normalizePathname(usePathname());
  const currentTenant = useAuthStore((s) => s.currentTenant);
  const tablesRequired = usePosSettingsStore((s) => s.tablesRequired);
  const kdsEnabled = usePosSettingsStore((s) => s.kdsEnabled);
  const { setOpenMobile } = useSidebar();
  const t = useTranslations('nav');
  const tCommon = useTranslations('common');

  const businessType = currentTenant?.business_type || 'restaurant';

  const candidates: MobileTabItem[] = [
    { href: '/pos', labelKey: 'pos', icon: ShoppingCart, permission: 'pos.use' },
    { href: '/dashboard', labelKey: 'dashboard', icon: LayoutDashboard, permission: 'dashboard.view' },
    { href: '/orders', labelKey: 'orders', icon: ClipboardList, permission: 'orders.read' },
    ...(businessType === 'restaurant' && tablesRequired
      ? [{ href: '/tables', labelKey: 'tables' as const, icon: Grid3X3, permission: 'tables.view' as const }]
      : businessType === 'restaurant' && kdsEnabled
        ? [{ href: '/kds', labelKey: 'kds' as const, icon: ChefHat, permission: 'kitchen.use' as const }]
        : [{ href: '/products', labelKey: 'products' as const, icon: Package, permission: 'catalog.view' as const }]),
  ];

  const tabs = candidates
    .filter((item) => tenantCan(currentTenant, item.permission))
    .slice(0, 4);

  return (
    <nav
      aria-label={tCommon('menu')}
      data-testid="mobile-bottom-nav"
      className="md:hidden shrink-0 border-t border-sidebar-border bg-sidebar/95 backdrop-blur-md px-1.5 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] shadow-[0_-6px_24px_-8px_rgba(0,0,0,0.35)]"
    >
      <div className="flex items-stretch justify-around gap-1">
        {tabs.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(item.href + '/');
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1 text-[11px] font-medium transition-all duration-200',
                isActive
                  ? 'bg-sidebar-accent/85 text-sidebar-accent-foreground font-semibold shadow-xs'
                  : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/40 hover:text-sidebar-foreground',
              )}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 h-0.5 w-7 rounded-full bg-sidebar-primary"
                />
              )}
              <item.icon
                className={cn('size-4.5 shrink-0', isActive && 'text-sidebar-primary')}
              />
              <span className="max-w-full truncate leading-tight">{t(item.labelKey)}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpenMobile(true)}
          className="flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1 text-[11px] font-medium text-sidebar-foreground/75 transition-all duration-200 hover:bg-sidebar-accent/40 hover:text-sidebar-foreground"
        >
          <MoreHorizontal className="size-4.5 shrink-0" />
          <span className="max-w-full truncate leading-tight">{tCommon('more')}</span>
        </button>
      </div>
    </nav>
  );
}
