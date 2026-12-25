import Logo from "@/components/brand/Logo";
import { cn } from "@/lib/utils";

interface BrandHeaderProps {
  className?: string;
  showTagline?: boolean;
}

export default function BrandHeader({
  className,
  showTagline = true,
}: BrandHeaderProps) {
  return (
    <div className={cn("flex items-center gap-4 sm:gap-5 select-none", className)}>
      <Logo
        size="lg"
        className="text-[#5145E5] dark:text-[#818CF8]"
        textClassName="text-[28px] sm:text-[32px] font-extrabold tracking-[-0.025em] text-[#101936] dark:text-white"
      />
      {showTagline && (
        <>
          <div
            className="hidden sm:block h-9 w-px shrink-0 bg-[#CBD5E1] dark:bg-slate-700"
            aria-hidden="true"
          />
          <p className="hidden sm:block text-[13.5px] lg:text-[14.5px] font-medium leading-[1.32] text-[#334155] dark:text-slate-300">
            Enterprise Workforce
            <br />
            Management Platform
          </p>
        </>
      )}
    </div>
  );
}
