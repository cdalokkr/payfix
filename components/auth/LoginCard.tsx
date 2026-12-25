"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface LoginCardProps {
  children: React.ReactNode;
  className?: string;
}

export default function LoginCard({ children, className }: LoginCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "relative w-full max-w-[540px] overflow-hidden rounded-[26px] border border-white/95 bg-white p-6 sm:p-9 lg:p-10",
        "shadow-[0_24px_70px_-18px_rgba(81,69,229,0.20),0_10px_28px_-12px_rgba(16,25,54,0.08)]",
        "dark:border-slate-800/80 dark:bg-slate-900/95 dark:shadow-[0_28px_80px_-20px_rgba(0,0,0,0.55)]",
        className
      )}
    >
      {/* Subtle top-right abstract lavender curve accent */}
      <svg
        viewBox="0 0 260 150"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="pointer-events-none absolute -top-2 -right-2 h-[120px] w-[220px] opacity-80 dark:opacity-20"
      >
        <defs>
          <linearGradient id="card-accent-1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#DDD6FE" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#A5B4FC" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id="card-accent-2" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#EDEBFF" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#C4B5FD" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <path
          d="M70 -10C105 55 170 72 270 110V-10H70Z"
          fill="url(#card-accent-2)"
        />
        <path
          d="M155 -10C165 42 205 68 270 86V-10H155Z"
          fill="url(#card-accent-1)"
        />
      </svg>

      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}
