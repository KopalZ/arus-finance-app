import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Calendar, ChevronDown, LogOut, Menu, Plus, Settings, User } from "lucide-react";
import { useAppState } from "../../context/useAppState";
import { useAuth } from "../../context/useAuth";
import { formatFullDateID } from "../../utils/date";
import { Button } from "../ui/Button";

interface TopHeaderProps {
  title: string;
  onOpenMobileNav: () => void;
  onQuickAddTransaction: () => void;
}

export function TopHeader({
  title,
  onOpenMobileNav,
  onQuickAddTransaction,
}: TopHeaderProps) {
  const { profile } = useAppState();
  const { signOut, authMode } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const displayDate = formatFullDateID(new Date());

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const initials = profile.fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
      setMenuOpen(false);
      navigate("/login", { replace: true });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-20 flex h-15 w-full min-w-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Buka menu navigasi"
          className="shrink-0 rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 lg:hidden"
        >
          <Menu className="h-4 w-4" strokeWidth={1.75} />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">{title}</h1>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="hidden md:flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
          <Calendar className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
          <span>{displayDate}</span>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={onQuickAddTransaction}
          className="shrink-0"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          <span className="hidden sm:inline">Catat transaksi</span>
          <span className="sm:hidden">Catat</span>
        </Button>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="Menu akun"
            className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded bg-slate-900 text-[11px] font-semibold text-white">
              {initials || <User className="h-3.5 w-3.5" strokeWidth={1.75} />}
            </span>
            <span className="hidden sm:block max-w-[120px] truncate text-xs font-medium text-slate-700">
              {profile.fullName}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
          </button>

          {menuOpen ? (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-md"
            >
              <div className="border-b border-slate-100 px-3 py-2">
                <p className="truncate text-xs font-semibold text-slate-900">{profile.fullName}</p>
                <p className="truncate text-[11px] text-slate-500">{profile.email}</p>
              </div>

              <div className="py-1">
                <Link
                  to="/app/settings"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                >
                  <Settings className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                  Pengaturan &amp; Preferensi
                </Link>
              </div>

              <div className="border-t border-slate-100 py-1">
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSigningOut}
                  onClick={() => {
                    void handleSignOut();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isSigningOut
                    ? "Keluar..."
                    : authMode === "supabase"
                      ? "Keluar"
                      : "Keluar (Demo)"}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
