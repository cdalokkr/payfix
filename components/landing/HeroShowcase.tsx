'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Cpu,
  Globe,
  MapPin,
  Pause,
  Play,
  Receipt,
  ScanFace,
  ShieldCheck,
  Timer,
  Wallet,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type HeroStep = {
  id: string;
  label: string;
  eyebrow: string;
  title: string;
  meta: string;
  accentBg: string;
  accentText: string;
};

const HERO_STEPS: HeroStep[] = [
  {
    id: 'attendance',
    label: 'Live Attendance',
    eyebrow: 'GPS Geofence • HQ Branch',
    title: '09:58 AM Check-in',
    meta: 'Inside 120m radius • On time',
    accentBg: 'bg-[#2563EB]',
    accentText: 'text-[#2563EB]',
  },
  {
    id: 'biometrics',
    label: 'AI Face & Kiosk',
    eyebrow: '512-d ArcFace + Liveness',
    title: 'Identity Verified',
    meta: '99.4% match • Lobby Kiosk 01',
    accentBg: 'bg-[#02A88E]',
    accentText: 'text-[#02A88E]',
  },
  {
    id: 'shifts',
    label: 'Shifts & Sync',
    eyebrow: 'eSSL / TimeWatch Bridge',
    title: '142 Punches Synced',
    meta: 'Night shift credited to Day-1',
    accentBg: 'bg-[#5145E5]',
    accentText: 'text-[#5145E5]',
  },
  {
    id: 'payroll',
    label: 'Payroll Ready',
    eyebrow: 'Statutory EPF / ESI',
    title: 'Payslips Compiled',
    meta: 'Audit-locked • PDF & XLSX ready',
    accentBg: 'bg-[#7C3AED]',
    accentText: 'text-[#7C3AED]',
  },
];

const FLANKING_LEFT = [
  {
    icon: MapPin,
    title: 'Geofence verified',
    meta: 'HQ Noida • Within 120m radius',
    iconBg: 'bg-[#2563EB]',
    offset: 'lg:-translate-x-4 xl:-translate-x-8',
    delay: '0s',
  },
  {
    icon: Cpu,
    title: 'eSSL terminal synced',
    meta: '142 punches • Live ADMS push',
    iconBg: 'bg-[#5145E5]',
    offset: 'lg:translate-x-4 xl:translate-x-6',
    delay: '-4.5s',
  },
  {
    icon: CalendarCheck2,
    title: 'Leave approved',
    meta: 'Casual Leave • Synced to payroll',
    iconBg: 'bg-[#EA580C]',
    offset: 'lg:-translate-x-2 xl:-translate-x-5',
    delay: '-1.8s',
  },
];

const FLANKING_RIGHT = [
  {
    icon: ScanFace,
    title: 'Face match 99.4%',
    meta: '3D liveness passed • Kiosk 01',
    iconBg: 'bg-[#02A88E]',
    offset: 'lg:translate-x-4 xl:translate-x-8',
    delay: '-4.5s',
  },
  {
    icon: Clock,
    title: 'Overnight shift aligned',
    meta: 'Day-1 attribution • 15m buffer',
    iconBg: 'bg-[#059669]',
    offset: 'lg:-translate-x-4 xl:-translate-x-6',
    delay: '-1.2s',
  },
  {
    icon: Wallet,
    title: 'Payroll compiled',
    meta: 'PF / ESI calculated • PDF ready',
    iconBg: 'bg-[#7C3AED]',
    offset: 'lg:translate-x-3 xl:translate-x-6',
    delay: '-6s',
  },
];

function HeroPhoneScreen({ stepIndex }: { stepIndex: number }) {
  if (stepIndex === 0) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-slate-400">Good morning,</p>
            <p className="text-[15px] font-bold text-[#101936]">Aarav Sharma</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[10px] font-bold text-[#02A88E]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#02A88E]" />
            In Office
          </span>
        </div>

        {/* Simulated Map Geofence Visual */}
        <div className="relative h-36 overflow-hidden rounded-2xl border border-[#DBEAFE] bg-gradient-to-br from-[#EFF6FF] via-[#EEF2FF] to-[#E0F2FE]">
          <div
            className="absolute inset-0 opacity-45"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(37,99,235,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,0.12) 1px, transparent 1px)',
              backgroundSize: '22px 22px',
            }}
          />
          <div className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#2563EB]/45 bg-[#2563EB]/12" />
          <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2563EB]/20" />
          <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#2563EB] text-white shadow-lg shadow-blue-600/35">
            <MapPin className="h-4 w-4" />
          </div>
          <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between rounded-xl bg-white/92 px-3 py-1.5 text-[10px] shadow-sm backdrop-blur-sm">
            <span className="font-semibold text-[#101936]">HQ • Sector 62</span>
            <span className="font-bold text-[#02A88E]">28m inside</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F8FF] p-2.5">
            <p className="text-[10px] font-medium text-slate-500">Check In</p>
            <p className="mt-0.5 text-[14px] font-extrabold text-[#101936]">09:58 AM</p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F8FF] p-2.5">
            <p className="text-[10px] font-medium text-slate-500">Shift Status</p>
            <p className="mt-0.5 text-[14px] font-extrabold text-[#02A88E]">On Time</p>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-gradient-to-r from-[#2563EB] via-[#5145E5] to-[#7C3AED] px-3.5 py-2.5 text-white shadow-md shadow-indigo-500/25">
          <span className="text-[12px] font-bold">Verified via Face + GPS</span>
          <CheckCircle2 className="h-4 w-4" />
        </div>
      </div>
    );
  }

  if (stepIndex === 1) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-bold text-[#101936]">Express Lobby Kiosk</span>
          <span className="rounded-full bg-[#EDEBFF] px-2 py-0.5 text-[10px] font-bold text-[#5145E5]">
            1:N Live
          </span>
        </div>

        <div className="relative flex h-44 flex-col items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#1E1B4B] p-4 text-white">
          <div className="relative flex h-24 w-24 items-center justify-center rounded-2xl border-2 border-[#0BDBB9]/80 bg-[#0BDBB9]/10">
            <ScanFace className="h-12 w-12 text-[#0BDBB9]" strokeWidth={1.6} />
            <span className="absolute -bottom-2.5 rounded-full bg-[#0BDBB9] px-2.5 py-0.5 text-[10px] font-extrabold text-[#0A1118]">
              99.4% Match
            </span>
          </div>
          <p className="mt-5 text-[11px] font-semibold text-slate-200">
            Passive 3D Liveness Verified
          </p>
        </div>

        <div className="rounded-xl border border-[#C6F6DE] bg-[#ECFDF5] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-[#065F46]">Attendance Recorded</span>
            <ShieldCheck className="h-4 w-4 text-[#059669]" />
          </div>
          <p className="mt-1 text-[10px] text-[#047857]">
            Single-use anti-replay token consumed in 180ms
          </p>
        </div>
      </div>
    );
  }

  if (stepIndex === 2) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-bold text-[#101936]">Shift &amp; Hardware Sync</span>
          <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-[#02A88E]">
            ADMS Online
          </span>
        </div>

        <div className="space-y-2">
          {[
            { name: 'Morning Shift', time: '09:00 – 18:00', count: '68 staff', color: 'bg-[#2563EB]' },
            { name: 'General Shift', time: '10:00 – 19:00', count: '52 staff', color: 'bg-[#5145E5]' },
            { name: 'Overnight Shift', time: '22:00 – 06:00', count: '22 staff', color: 'bg-[#7C3AED]' },
          ].map((shift) => (
            <div
              key={shift.name}
              className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#F7F8FF] p-2.5"
            >
              <div className="flex items-center gap-2.5">
                <span className={cn('h-7 w-1.5 rounded-full', shift.color)} />
                <div>
                  <p className="text-[11.5px] font-bold text-[#101936]">{shift.name}</p>
                  <p className="text-[10px] text-slate-500">{shift.time}</p>
                </div>
              </div>
              <span className="text-[10.5px] font-bold text-[#5145E5]">{shift.count}</span>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#101936]">
              <Cpu className="h-3.5 w-3.5 text-[#5145E5]" />
              eSSL + TimeWatch Bridge
            </span>
            <span className="font-bold text-[#02A88E]">142 synced</span>
          </div>
          <p className="mt-1 text-[10px] text-slate-500">Overnight punches credited cleanly to Day-1</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-bold text-[#101936]">Payroll Run • Nov 2026</span>
        <span className="rounded-full bg-[#F3EEFF] px-2 py-0.5 text-[10px] font-bold text-[#7C3AED]">
          Locked
        </span>
      </div>

      <div className="rounded-2xl bg-gradient-to-br from-[#101936] to-[#312E81] p-3.5 text-white">
        <p className="text-[10px] font-medium text-indigo-200">Net Disbursement</p>
        <p className="mt-1 text-[22px] font-extrabold tracking-tight">₹24.8 Lakh</p>
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-[94%] rounded-full bg-[#0BDBB9]" />
        </div>
        <p className="mt-1.5 text-[10px] text-indigo-100">
          Attendance, Leaves, Bonuses &amp; Advances reconciled
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F8FF] p-2.5">
          <p className="text-[10px] text-slate-500">EPF / EPS</p>
          <p className="mt-0.5 text-[12px] font-bold text-[#101936]">12% Auto</p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F8FF] p-2.5">
          <p className="text-[10px] text-slate-500">ESIC Calc</p>
          <p className="mt-0.5 text-[12px] font-bold text-[#101936]">0.75% / 3.25%</p>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-[#DDD8FF] bg-[#EDEBFF] px-3 py-2 text-[11px] font-bold text-[#5145E5]">
        <span>PDF Payslips &amp; Excel Register</span>
        <Receipt className="h-4 w-4" />
      </div>
    </div>
  );
}

export default function HeroShowcase() {
  const [activeStep, setActiveStep] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const mq = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (mq?.matches) return;

    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % HERO_STEPS.length);
    }, 4200);

    return () => window.clearInterval(timer);
  }, [paused]);

  const current = HERO_STEPS[activeStep];

  return (
    <section
      className={cn(
        'niyamo-home-hero-bg relative overflow-x-clip pt-12 pb-20 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-28',
        paused && 'niyamo-motion-paused'
      )}
    >
      {/* Subtle halftone dot matrix on lower gradient transition */}
      <div
        className="niyamo-hero-dots pointer-events-none absolute inset-x-0 bottom-0 h-[52%]"
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Centered Two-Tone Headline Stack */}
        <div className="mx-auto max-w-4xl text-center">
          {/* Eyebrow Tagline Pill */}
          <div className="mb-5 flex justify-center">
            <span className="niyamo-hero-pill text-[12.5px] font-semibold tracking-[-0.005em] sm:text-[13.5px]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>Enterprise Workforce Management Platform</span>
            </span>
          </div>

          <h1 className="text-[38px] font-extrabold leading-[1.055] tracking-[-0.045em] text-[#101936] dark:text-white sm:text-[54px] lg:text-[68px]">
            <span className="block sm:inline">Your workforce, live.</span>{' '}
            <span className="block bg-gradient-to-r from-[#2563EB] via-[#5145E5] to-[#7C3AED] bg-clip-text text-transparent sm:inline">
              Your payroll, automated.
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-[16px] font-normal leading-[1.55] tracking-[-0.015em] text-[#475569] dark:text-slate-300 sm:text-[18.5px]">
            Unify 512-d AI face verification, entrance kiosks, GPS geofencing, and eSSL biometric
            terminals—compiled directly into statutory payroll inside isolated tenant workspaces.
          </p>

          {/* Compact B2B Enterprise CTA Pair */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className="btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-[14px] font-bold"
            >
              <span>Create Workspace</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/login"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-[#CBD5E1] bg-white/90 px-6 text-[14px] font-semibold text-[#101936] shadow-xs backdrop-blur-sm transition-colors hover:border-[#1D4ED8] hover:bg-[#F7F8FF] hover:text-[#4C1D95] dark:border-slate-700 dark:bg-slate-900/80 dark:text-white dark:hover:border-[#60A5FA] dark:hover:bg-slate-800 dark:hover:text-[#C4B5FD]"
            >
              <span>Sign In</span>
            </Link>
          </div>

          {/* 3 Centered Hero Value Highlights (matching attached reference) */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-7 gap-y-3 sm:gap-x-10">
            {[
              { icon: Timer, label: 'Setup in Minutes' },
              { icon: Globe, label: 'Work from Anywhere' },
              { icon: BarChart3, label: 'Built for Growth' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="inline-flex items-center gap-2.5 select-none"
                >
                  <span className="niyamo-highlight-ring">
                    <Icon className="h-[15px] w-[15px]" strokeWidth={2.2} />
                  </span>
                  <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#101936] dark:text-slate-200 sm:text-[14px]">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* 4-Step Progress Dashes */}
          <div
            className="mt-10 flex items-center justify-center gap-2"
            role="tablist"
            aria-label="Product showcase steps"
          >
            {HERO_STEPS.map((step, idx) => {
              const isActive = idx === activeStep;
              return (
                <button
                  key={step.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Show ${step.label}`}
                  onClick={() => setActiveStep(idx)}
                  className={cn(
                    'h-[4px] rounded-full transition-all duration-300 cursor-pointer',
                    isActive
                      ? 'w-8 bg-[#5145E5] dark:bg-[#818CF8]'
                      : 'w-5 bg-[#CBD5E1] hover:bg-[#94A3B8] dark:bg-slate-700'
                  )}
                />
              );
            })}
          </div>
          <p className="mt-2.5 text-[12px] font-semibold tracking-wide text-[#5145E5] dark:text-[#A5B4FC]">
            {current.label}
          </p>
        </div>

        {/* Centerpiece App Frame + Flanking Staggered Live-Status Cards */}
        <div className="relative mt-8 grid grid-cols-1 items-center gap-8 lg:mt-10 lg:grid-cols-[1fr_340px_1fr] lg:gap-6 xl:grid-cols-[1fr_360px_1fr] xl:gap-10">
          {/* Left Flanking Column (Desktop) */}
          <div className="hidden space-y-6 lg:block">
            {FLANKING_LEFT.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  style={{ animationDelay: card.delay }}
                  className={cn(
                    'niyamo-ambient-card flex items-center gap-3.5 rounded-[18px] border border-white/85 bg-white/95 p-3.5 shadow-[0_18px_40px_-16px_rgba(16,25,54,0.22)] backdrop-blur-md dark:border-slate-700/70 dark:bg-slate-900/90',
                    card.offset
                  )}
                >
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-sm',
                      card.iconBg
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-bold text-[#101936] dark:text-white">
                      {card.title}
                    </p>
                    <p className="truncate text-[12.5px] text-[#64748B] dark:text-slate-400">
                      {card.meta}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Central Mobile App Showcase Frame */}
          <div className="mx-auto w-full max-w-[330px] sm:max-w-[350px] lg:max-w-full">
            <div className="relative rounded-[40px] border-[8px] border-[#0E1428] bg-[#FFFFFF] p-4 shadow-[0_32px_90px_-18px_rgba(9,13,26,0.58),0_0_0_1px_rgba(255,255,255,0.16)]">
              {/* Top Phone Speaker Pill */}
              <div className="mx-auto mb-3.5 h-5 w-24 rounded-full bg-[#0E1428]" aria-hidden="true" />

              {/* Mini App Chrome Header */}
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex h-6 w-6 items-center justify-center rounded-lg text-[10px] font-extrabold text-white',
                      current.accentBg
                    )}
                  >
                    N
                  </span>
                  <div className="leading-tight">
                    <p className="text-[11px] font-extrabold tracking-tight text-[#101936]">
                      NIYAMO Mobile
                    </p>
                    <p className={cn('text-[9.5px] font-semibold', current.accentText)}>
                      {current.eyebrow}
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-semibold text-slate-400">09:58</span>
              </div>

              {/* Active Step Screen */}
              <div className="min-h-[296px]">
                <HeroPhoneScreen stepIndex={activeStep} />
              </div>

              {/* Bottom Phone Home Indicator */}
              <div className="mx-auto mt-4 h-1 w-24 rounded-full bg-slate-200" aria-hidden="true" />
            </div>
          </div>

          {/* Right Flanking Column (Desktop) */}
          <div className="hidden space-y-6 lg:block">
            {FLANKING_RIGHT.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  style={{ animationDelay: card.delay }}
                  className={cn(
                    'niyamo-ambient-card flex items-center gap-3.5 rounded-[18px] border border-white/85 bg-white/95 p-3.5 shadow-[0_18px_40px_-16px_rgba(16,25,54,0.22)] backdrop-blur-md dark:border-slate-700/70 dark:bg-slate-900/90',
                    card.offset
                  )}
                >
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white shadow-sm',
                      card.iconBg
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-bold text-[#101936] dark:text-white">
                      {card.title}
                    </p>
                    <p className="truncate text-[12.5px] text-[#64748B] dark:text-slate-400">
                      {card.meta}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Compact Status Card Grid on Mobile / Tablet */}
        <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
          {[...FLANKING_LEFT.slice(0, 2), ...FLANKING_RIGHT.slice(0, 2)].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/95 p-3 shadow-lg"
              >
                <div
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white',
                    card.iconBg
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold text-[#101936]">{card.title}</p>
                  <p className="truncate text-[11.5px] text-[#64748B]">{card.meta}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Accessible Motion Pause/Play Toggle */}
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-pressed={paused}
        aria-label={paused ? 'Resume hero animations' : 'Pause hero animations'}
        className="absolute right-5 bottom-6 z-20 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-[#0E1428]/80 text-white backdrop-blur-md transition-colors hover:bg-[#5145E5] cursor-pointer"
      >
        {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
      </button>
    </section>
  );
}
