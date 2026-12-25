"use client";

import type { LucideIcon } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export interface FeatureItemProps {
  icon: LucideIcon;
  title: string;
  description: string;
  iconClassName: string;
  containerClassName: string;
  index?: number;
}

export default function FeatureItem({
  icon: Icon,
  title,
  description,
  iconClassName,
  containerClassName,
  index = 0,
}: FeatureItemProps) {
  return (
    <motion.li
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        delay: 0.16 + index * 0.055,
        duration: 0.38,
        ease: [0.16, 1, 0.3, 1],
      }}
      className="flex items-center gap-3.5"
    >
      <div
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border shadow-[0_6px_16px_-6px_rgba(16,25,54,0.12)]",
          containerClassName
        )}
      >
        <Icon className={cn("h-[20px] w-[20px]", iconClassName)} strokeWidth={2} />
      </div>
      <div className="min-w-0">
        <p className="text-[16px] lg:text-[17.5px] font-semibold leading-[1.28] tracking-[-0.01em] text-[#101936] dark:text-slate-100">
          {title}
        </p>
        <p className="mt-0.5 text-[13px] lg:text-[13.5px] font-normal leading-[1.4] text-[#475569] dark:text-slate-400">
          {description}
        </p>
      </div>
    </motion.li>
  );
}
