"use client";

import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface CheckboxProps
  extends Omit<React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>, "onChange"> {
  label?: React.ReactNode;
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
  onChange?: (checked: boolean) => void;
}

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  CheckboxProps
>(({ className, label, checked, onChange, onCheckedChange, ...props }, ref) => {
  const handleChange = (val: boolean | "indeterminate") => {
    onCheckedChange?.(val);
    if (onChange) {
      onChange(val === true);
    }
  };

  const checkboxNode = (
    <CheckboxPrimitive.Root
      ref={ref}
      checked={checked}
      onCheckedChange={handleChange}
      className={cn(
        "peer size-[18px] shrink-0 rounded-[5px] border border-[#CBD5E1] transition-all outline-none focus-visible:border-[#5145E5] focus-visible:ring-[3px] focus-visible:ring-[#5145E5]/15 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-[#5145E5] data-[state=checked]:bg-[#5145E5] data-[state=checked]:text-white shadow-xs dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-slate-600 cursor-pointer",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="grid place-content-center text-current transition-none">
        <Check size={12} strokeWidth={3} className="text-white" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );

  if (label) {
    return (
      <label
        className={cn(
          "flex cursor-pointer select-none items-center gap-2.5 text-[14px] text-[#334155] dark:text-slate-300",
          className
        )}
      >
        {checkboxNode}
        <span>{label}</span>
      </label>
    );
  }

  return checkboxNode;
});

Checkbox.displayName = "Checkbox";

export { Checkbox };
