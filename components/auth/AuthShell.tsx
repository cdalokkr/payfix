"use client";

import { motion } from "framer-motion";
import ThemeToggle from "@/components/auth/ui/ThemeToggle";
import BrandHeader from "@/components/auth/BrandHeader";
import HeroContent from "@/components/auth/HeroContent";
import FeatureList from "@/components/brand/FeatureList";
import { CircleCheck } from "lucide-react";

const REGISTER_BENEFITS = [
  "Fast multi-tenant workspace setup",
  "Enterprise-grade security & RLS isolation",
  "Scales effortlessly for growing teams",
  "Built for modern HR & Finance teams",
];

function RegisterBenefitsList() {
  return (
    <ul className="space-y-4 lg:space-y-5">
      {REGISTER_BENEFITS.map((item, index) => (
        <motion.li
          key={item}
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{
            delay: 0.16 + index * 0.055,
            duration: 0.38,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="flex items-center gap-3.5 text-[15px] lg:text-[16px] font-medium text-[#334155] dark:text-slate-300"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DDD8FF] bg-[#EDEBFF] shadow-[0_6px_16px_-6px_rgba(16,25,54,0.12)] dark:border-indigo-800/50 dark:bg-indigo-950/50">
            <CircleCheck
              className="h-[19px] w-[19px] text-[#5145E5] dark:text-[#818CF8]"
              strokeWidth={2}
            />
          </span>
          <span>{item}</span>
        </motion.li>
      ))}
    </ul>
  );
}

export default function AuthShell({
  variant = "login",
  children,
}: {
  variant?: "login" | "register";
  children: React.ReactNode;
}) {
  return (
    <div className="auth-bg relative min-h-screen min-h-dvh w-full overflow-x-clip">
      {/* Subtle abstract flowing blue & lavender waves */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden z-0"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-full w-full opacity-95 dark:opacity-25"
        >
          <defs>
            <linearGradient id="niyamo-wave-1" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#DDD6FE" stopOpacity="0.45" />
              <stop offset="50%" stopColor="#C7D2FE" stopOpacity="0.30" />
              <stop offset="100%" stopColor="#EDEBFF" stopOpacity="0.10" />
            </linearGradient>
            <linearGradient id="niyamo-wave-2" x1="15%" y1="100%" x2="100%" y2="20%">
              <stop offset="0%" stopColor="#BFDBFE" stopOpacity="0.42" />
              <stop offset="52%" stopColor="#C4B5FD" stopOpacity="0.36" />
              <stop offset="100%" stopColor="#818CF8" stopOpacity="0.22" />
            </linearGradient>
            <linearGradient id="niyamo-wave-3" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#DBEAFE" stopOpacity="0.38" />
              <stop offset="100%" stopColor="#DDD6FE" stopOpacity="0.18" />
            </linearGradient>
          </defs>
          {/* Soft upper-left veil */}
          <path
            d="M0 0H660C540 130 390 250 180 310C100 332 45 342 0 345V0Z"
            fill="url(#niyamo-wave-3)"
          />
          {/* Broad sweeping lavender ribbon behind the login card */}
          <path
            d="M280 900C470 760 660 660 880 620C1120 576 1290 500 1440 365V900H280Z"
            fill="url(#niyamo-wave-1)"
          />
          {/* Deeper flowing blue-violet accent wave */}
          <path
            d="M460 900C645 775 820 715 1030 695C1215 677 1345 645 1440 590V900H460Z"
            fill="url(#niyamo-wave-2)"
          />
          {/* Subtle upper-right halo */}
          <circle cx="1280" cy="140" r="320" fill="#EDEBFF" fillOpacity="0.55" />
        </svg>
      </div>

      {/* Minimal unobtrusive theme toggle */}
      <div className="fixed top-4 right-4 z-30">
        <ThemeToggle />
      </div>

      {/* Main Layout */}
      <main className="relative z-10 mx-auto flex min-h-screen min-h-dvh w-full max-w-[1380px] flex-col justify-center px-5 py-6 sm:px-8 lg:justify-start lg:px-12 xl:px-16 lg:pt-5 lg:pb-6">
        {/* Top Brand Row (Desktop) */}
        <div className="hidden lg:block lg:mb-5 xl:mb-6">
          <BrandHeader />
        </div>

        {/* MOBILE / TABLET HEADER & COMPACT HERO */}
        <div className="mb-6 lg:hidden pr-10">
          <BrandHeader />
          <div className="mt-5">
            <HeroContent variant={variant} compact />
          </div>
        </div>

        {/* Two-Column Row: Main Heading & Features aligned with Auth Card */}
        <div className="flex flex-col lg:grid lg:grid-cols-[56fr_44fr] lg:items-start lg:gap-10 xl:gap-16">
          {/* LEFT SECTION — Main Heading & Features (Desktop) */}
          <section className="hidden lg:flex flex-col pr-2 xl:pr-6">
            <HeroContent variant={variant} />

            <div className="mt-5 xl:mt-6">
              {variant === "login" ? <FeatureList /> : <RegisterBenefitsList />}
            </div>
          </section>

          {/* RIGHT SECTION — Authentication Card */}
          <section className="flex w-full items-start justify-center lg:justify-end">
            {children}
          </section>
        </div>

        {/* MOBILE / TABLET FEATURE LIST BELOW CARD */}
        <section className="mt-9 lg:hidden">
          {variant === "login" ? <FeatureList /> : <RegisterBenefitsList />}
        </section>
      </main>
    </div>
  );
}
