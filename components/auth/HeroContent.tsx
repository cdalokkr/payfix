"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface HeroContentProps {
  variant?: "login" | "register";
  compact?: boolean;
  className?: string;
}

export default function HeroContent({
  variant = "login",
  compact = false,
  className,
}: HeroContentProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className={cn("select-none", className)}
    >
      <h1
        className={cn(
          "font-extrabold tracking-[-0.03em] text-[#101936] dark:text-white",
          compact
            ? "text-[30px] sm:text-[38px] leading-[1.1]"
            : "text-[38px] lg:text-[46px] xl:text-[54px] leading-[1.07]"
        )}
      >
        {variant === "login" ? (
          <>
            <span className="block">Run Your Workforce.</span>
            <span className="relative inline-block mt-1">
              <span className="bg-gradient-to-r from-[#2563EB] via-[#5145E5] to-[#7C3AED] bg-clip-text text-transparent">
                Smarter. Faster. Better.
              </span>
              {!compact && (
                <svg
                  viewBox="0 0 180 14"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-2 right-0 w-[30%] max-w-[155px] h-auto"
                >
                  <defs>
                    <linearGradient
                      id="niyamo-headline-accent"
                      x1="0%"
                      y1="0%"
                      x2="100%"
                      y2="0%"
                    >
                      <stop offset="0%" stopColor="#5145E5" stopOpacity="0.6" />
                      <stop offset="100%" stopColor="#9333EA" stopOpacity="0.22" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M3 10.5C48 3.2 118 2.2 177 8.5"
                    stroke="url(#niyamo-headline-accent)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </span>
          </>
        ) : (
          <>
            <span className="block">One Platform.</span>
            <span className="block mt-1 bg-gradient-to-r from-[#2563EB] via-[#5145E5] to-[#7C3AED] bg-clip-text text-transparent">
              All Your Workforce Needs.
            </span>
          </>
        )}
      </h1>

      <p
        className={cn(
          "text-[#475569] dark:text-slate-400 leading-[1.55] max-w-[470px]",
          compact
            ? "mt-2.5 text-[14px] sm:text-[15px]"
            : "mt-3.5 text-[15px] lg:text-[16.5px]"
        )}
      >
        {variant === "login"
          ? "Access attendance, payroll, leave, tasks and HR operations from one secure workspace."
          : "Create your company's secure workspace and manage attendance, payroll, leaves, and HR operations in minutes."}
      </p>
    </motion.div>
  );
}
