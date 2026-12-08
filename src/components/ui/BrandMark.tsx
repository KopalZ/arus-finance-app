import { BRAND } from "../../config/brand";

interface BrandMarkProps {
  size?: "sm" | "md";
  showTagline?: boolean;
}

/**
 * Minimal geometric wordmark for Arus.
 * Built with clean architectural lines representing balanced cash flow.
 */
export function BrandMark({ size = "md", showTagline = false }: BrandMarkProps) {
  const iconBoxClass = size === "sm" ? "h-7 w-7" : "h-8 w-8";
  const titleClass = size === "sm" ? "text-base font-semibold" : "text-lg font-semibold";

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${iconBoxClass} flex items-center justify-center rounded-md bg-slate-900 text-white`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            d="M4 9.5H16.5L13.5 6.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 14.5H7.5L10.5 17.5"
            stroke="#34D399"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <span className={`${titleClass} tracking-tight text-slate-900`}>{BRAND.name}</span>
        {showTagline ? (
          <span className="mt-0.5 text-[11px] font-medium text-slate-500">{BRAND.tagline}</span>
        ) : null}
      </div>
    </div>
  );
}
