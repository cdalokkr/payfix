import Link from "next/link";
import { cn } from "@/lib/utils";

interface AuthFooterProps {
  promptText: string;
  linkText: string;
  href: string;
  className?: string;
}

export default function AuthFooter({
  promptText,
  linkText,
  href,
  className,
}: AuthFooterProps) {
  return (
    <p
      className={cn(
        "mt-6 text-center text-[14px] text-[#475569] dark:text-slate-400 select-none",
        className
      )}
    >
      {promptText}{" "}
      <Link
        href={href}
        prefetch={true}
        className="font-semibold text-[#5145E5] transition-colors hover:text-[#3D31D1] hover:underline underline-offset-4 dark:text-[#818CF8] dark:hover:text-[#A5B4FC]"
      >
        {linkText}
      </Link>
    </p>
  );
}
