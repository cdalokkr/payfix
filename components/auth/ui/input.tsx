"use client";

import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

interface InputProps extends React.ComponentProps<"input"> {
  label: string;
  error?: string;
  icon?: React.ReactNode;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, icon, className, id, placeholder, ...props }, ref) => {
    const [focused, setFocused] = React.useState(false);
    const inputId = id ?? label.toLowerCase().replace(/\s+/g, "-");

    return (
      <div className="w-full">
        {/* Static label above */}
        <label
          htmlFor={inputId}
          className={cn(
            "block text-[14px] font-semibold mb-1.5 transition-colors duration-200",
            focused
              ? "text-[#5145E5] dark:text-[#818CF8]"
              : "text-[#101936] dark:text-slate-200"
          )}
        >
          {label}
        </label>
        <div
          className={cn(
            "glass-input relative flex items-center rounded-[12px] transition-all duration-200",
            focused &&
              "border-[#5145E5] ring-[3px] ring-[#5145E5]/15",
            error && "border-red-400 ring-[3px] ring-red-400/15",
            !focused && !error && "hover:border-[#CBD5E1] dark:hover:border-slate-600"
          )}
        >
          {icon && (
            <span
              className={cn(
                "absolute left-3.5 pointer-events-none transition-colors duration-200",
                focused
                  ? "text-[#5145E5] dark:text-[#818CF8]"
                  : "text-[#475569] dark:text-slate-400"
              )}
              aria-hidden
            >
              {icon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            onFocus={(e) => {
              setFocused(true);
              props.onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              props.onBlur?.(e);
            }}
            placeholder={placeholder || label}
            className={cn(
              "w-full rounded-[12px] bg-transparent h-[38px] px-3 text-[14px] placeholder:text-[13px] sm:placeholder:text-[14px] text-[#101936] placeholder-[#94A3B8] focus:outline-none dark:text-slate-100 dark:placeholder-slate-500",
              icon && "pl-9",
              className
            )}
            aria-invalid={!!error}
            aria-describedby={error ? `${inputId}-error` : undefined}
            {...props}
          />
        </div>
        <AnimatePresence>
          {error && (
            <motion.p
              id={`${inputId}-error`}
              role="alert"
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: "auto", marginTop: 4 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.2 }}
              className="text-[12px] text-red-500 overflow-hidden pl-1"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    );
  }
);

Input.displayName = "Input";

export { Input };
