import { NavLink } from "react-router-dom";
import {
  ArrowLeftRight,
  BarChart3,
  Landmark,
  LayoutDashboard,
  Settings,
  Sparkles,
  Tags,
  X,
} from "lucide-react";
import { BRAND } from "../../config/brand";
import { resolveDisplayUserName } from "../../context/authHelpers";
import { useAuth } from "../../context/useAuth";
import { BrandMark } from "../ui/BrandMark";

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS = [
  { to: "/app/dashboard", label: "Dasbor", icon: LayoutDashboard },
  { to: "/app/accounts", label: "Rekening & Akun", icon: Landmark },
  { to: "/app/transactions", label: "Transaksi", icon: ArrowLeftRight },
  { to: "/app/categories", label: "Kategori", icon: Tags },
  { to: "/app/reports", label: "Laporan", icon: BarChart3 },
  { to: "/app/advisor", label: "Asisten AI", icon: Sparkles },
  { to: "/app/settings", label: "Pengaturan", icon: Settings },
] as const;

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const { authMode, user, profileName } = useAuth();
  const displayName = resolveDisplayUserName({ profileName, user });

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="flex h-15 items-center justify-between border-b border-slate-200 px-5">
          <BrandMark size="sm" showTagline />
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu navigasi"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <nav aria-label="Navigasi utama" className="px-3 py-4">
          <p className="px-2.5 pb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Menu
          </p>
          <ul className="space-y-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-slate-100 text-slate-900"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? "text-emerald-600" : "text-slate-400"
                        }`}
                        strokeWidth={1.75}
                      />
                      <span>{label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="border-t border-slate-200 px-4 py-3.5">
        {authMode === "supabase" ? (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-slate-700">{displayName}</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Supabase Auth
              </span>
            </div>
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {user?.email ?? "Sesi aktif"}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Seluruh data profil, kategori, rekening, transaksi, &amp; penyesuaian tersinkronisasi dengan Supabase Cloud.
            </p>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">{BRAND.phaseLabel}</span>
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Data simulasi
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              State memori sesi. Perubahan akan reset saat halaman dimuat ulang.
            </p>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-60 lg:border-r lg:border-slate-200 lg:bg-white">
        {navContent}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu navigasi">
          <div
            className="fixed inset-0 bg-slate-900/35"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-64 border-r border-slate-200 bg-white shadow-lg">
            {navContent}
          </aside>
        </div>
      ) : null}
    </>
  );
}
