"use client";

import {
  CalendarCheck2,
  Coins,
  CalendarDays,
  CheckCircle2,
} from "lucide-react";
import FeatureItem from "@/components/brand/FeatureItem";
import { cn } from "@/lib/utils";

const FEATURES = [
  {
    icon: CalendarCheck2,
    title: "Real-time Attendance",
    description: "Track presence with accuracy",
    iconClassName: "text-[#2563EB] dark:text-[#60A5FA]",
    containerClassName:
      "bg-[#EFF6FF] border-[#DBEAFE] dark:bg-blue-950/50 dark:border-blue-800/50",
  },
  {
    icon: Coins,
    title: "Payroll & Payslips",
    description: "Automated salary management",
    iconClassName: "text-[#6D28D9] dark:text-[#A78BFA]",
    containerClassName:
      "bg-[#F3EEFF] border-[#E4DAFF] dark:bg-violet-950/50 dark:border-violet-800/50",
  },
  {
    icon: CalendarDays,
    title: "Leave Management",
    description: "Simple leave tracking & approval",
    iconClassName: "text-[#EA580C] dark:text-[#FB923C]",
    containerClassName:
      "bg-[#FFF4EC] border-[#FFE3CE] dark:bg-orange-950/50 dark:border-orange-800/50",
  },
  {
    icon: CheckCircle2,
    title: "Task & Project Management",
    description: "Assign, track and complete tasks",
    iconClassName: "text-[#059669] dark:text-[#34D399]",
    containerClassName:
      "bg-[#ECFDF5] border-[#C6F6DE] dark:bg-emerald-950/50 dark:border-emerald-800/50",
  },
];

interface FeatureListProps {
  className?: string;
}

export default function FeatureList({ className }: FeatureListProps) {
  return (
    <ul className={cn("space-y-4 lg:space-y-5", className)}>
      {FEATURES.map((feature, index) => (
        <FeatureItem key={feature.title} {...feature} index={index} />
      ))}
    </ul>
  );
}
