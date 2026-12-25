import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  Layers,
  Lock,
  Plus,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import Logo from '@/components/brand/Logo';
import BrandHeader from '@/components/auth/BrandHeader';
import { ThemeToggle } from '@/components/theme-toggle';
import HeroShowcase from '@/components/landing/HeroShowcase';
import PlatformShowcases from '@/components/landing/PlatformShowcases';
import FloatingDock from '@/components/landing/FloatingDock';
import ScrollToTopButton from '@/components/landing/ScrollToTopButton';
import './landing.css';

const FAQS = [
  {
    q: 'How does NIYAMO isolate each company’s data?',
    a: 'Every tenant operates inside a dedicated PostgreSQL schema with Row-Level Security (RLS), isolated subdomain routing (<company>.niyamo.auravics.com), and custom white-label branding.',
  },
  {
    q: 'Can employees mark attendance offline or from multiple branches?',
    a: 'Yes. The installable Mobile PWA caches offline punches safely in IndexedDB and validates branch check-ins using Haversine GPS geofencing with branch-specific timings and holiday calendars.',
  },
  {
    q: 'Do you support physical biometric devices like eSSL or TimeWatch?',
    a: 'Yes. NIYAMO supports native ADMS/iClock push as well as a local TCP/SQL sync bridge for eSSL, TimeWatch, and ZKTeco terminals—without extra cloud VM billing.',
  },
  {
    q: 'How does the Express Lobby Kiosk prevent proxy punches?',
    a: 'It combines 512-d ArcFace facial matching with passive 3D liveness detection and consumes a single-use server-issued cryptographic proof token for every verified check-in.',
  },
  {
    q: 'Does payroll automatically calculate statutory EPF, EPS, and ESI?',
    a: 'Yes. Attendance compilation feeds directly into audit-locked payroll runs with 12% PF (including ₹15,000 ceiling and 8.33% EPS split), 0.75% / 3.25% ESIC, advances, bonuses, and branded PDF/Excel exports.',
  },
  {
    q: 'What portals are included for our team?',
    a: 'You get dedicated surfaces for Superadmin, Company Admin, HR Moderator, Employee Mobile PWA (with MPIN / WebAuthn unlock), and the touchless Entrance Kiosk terminal.',
  },
];

export default function NiyamoHomeSite() {
  return (
    <div className="min-h-screen overflow-x-clip bg-white text-[#101936] antialiased dark:bg-[#090D1A] dark:text-slate-100">
      {/* Clean Airy 3-Zone Header */}
      <header className="niyamo-header-surface sticky top-0 z-30 border-b border-slate-200 dark:border-white/10">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:h-[84px] lg:px-8">
          <Link href="/" className="shrink-0 focus:outline-none">
            <BrandHeader showTagline={false} />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 text-[14.5px] font-medium text-[#475569] dark:text-slate-300 lg:flex xl:gap-8"
          >
            <a href="#attendance" className="transition-colors hover:text-[#101936] dark:hover:text-white">
              Attendance
            </a>
            <a href="#modules" className="transition-colors hover:text-[#101936] dark:hover:text-white">
              Modules
            </a>
            <a href="#security" className="transition-colors hover:text-[#101936] dark:hover:text-white">
              Security
            </a>
            <a href="#faq" className="transition-colors hover:text-[#101936] dark:hover:text-white">
              FAQ
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <Link
              href="/login"
              className="hidden h-9 items-center whitespace-nowrap rounded-full border border-transparent px-3 text-[14px] font-semibold text-[#101936] transition-colors hover:border-[#1D4ED8] hover:text-[#4C1D95] dark:text-slate-200 dark:hover:border-[#60A5FA] dark:hover:text-[#C4B5FD] sm:inline-flex"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="niyamo-navy-surface inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-bold transition-colors hover:bg-[#5145E5] sm:px-4 sm:text-[13.5px] dark:bg-[#5145E5] dark:hover:bg-[#4338CA]"
            >
              <span>Get Started</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* BAND 1: RailVista-Inspired Hero with Unified NIYAMO Color Tokens */}
        <HeroShowcase />

        {/* BANDS 2 & 3: Dark 2-Column Split + 6-Module 3-Panel Fanned Showcase */}
        <PlatformShowcases />

        {/* BAND 4: Rounded Floating Enterprise Isolation Banner */}
        <section
          id="security"
          className="niyamo-modules-light-bg relative scroll-mt-20 overflow-x-clip py-16 lg:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="niyamo-isolation-banner relative overflow-hidden text-white">
              {/* Subtle background grid lines */}
              <div
                className="pointer-events-none absolute inset-0 opacity-15"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.18) 1px, transparent 1px)',
                  backgroundSize: '42px 42px',
                  maskImage: 'radial-gradient(circle at 18% 50%, black 0%, transparent 60%)',
                  WebkitMaskImage: 'radial-gradient(circle at 18% 50%, black 0%, transparent 60%)',
                }}
                aria-hidden="true"
              />

              <div className="niyamo-iso-layout relative z-10">
                {/* Left: Glowing 3-Layer Isometric Stacked Plates */}
                <div className="mx-auto flex items-center justify-center">
                  <svg
                    viewBox="0 0 260 220"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="niyamo-iso-svg"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="iso-top" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#FFFFFF" />
                        <stop offset="100%" stopColor="#E0E7FF" />
                      </linearGradient>
                      <linearGradient id="iso-mid" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#C4B5FD" stopOpacity="0.88" />
                        <stop offset="100%" stopColor="#6366F1" stopOpacity="0.58" />
                      </linearGradient>
                      <linearGradient id="iso-bot" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#818CF8" stopOpacity="0.52" />
                        <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.28" />
                      </linearGradient>
                      <filter id="iso-glow" x="-30%" y="-30%" width="160%" height="160%">
                        <feGaussianBlur stdDeviation="8" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>

                    {/* Soft violet halo */}
                    <ellipse cx="130" cy="128" rx="95" ry="52" fill="#8B5CF6" fillOpacity="0.34" filter="url(#iso-glow)" />

                    {/* Bottom translucent plate */}
                    <path
                      d="M46 144 C32 136 32 126 46 118 L116 78 C126 72 138 72 148 78 L214 116 C228 124 228 134 214 142 L144 182 C134 188 122 188 112 182 Z"
                      fill="url(#iso-bot)"
                      stroke="#A5B4FC"
                      strokeOpacity="0.45"
                      strokeWidth="1.2"
                    />
                    {/* Middle glowing violet plate */}
                    <path
                      d="M46 116 C32 108 32 98 46 90 L116 50 C126 44 138 44 148 50 L214 88 C228 96 228 106 214 114 L144 154 C134 160 122 160 112 154 Z"
                      fill="url(#iso-mid)"
                      stroke="#DDD6FE"
                      strokeOpacity="0.65"
                      strokeWidth="1.3"
                    />
                    {/* Top crisp white plate side thickness */}
                    <path
                      d="M36 74 L36 82 C36 86 40 90 46 93 L112 131 C122 137 134 137 144 131 L214 91 C220 88 224 84 224 80 L224 72 Z"
                      fill="#C7D2FE"
                    />
                    {/* Top crisp white plate surface */}
                    <path
                      d="M46 84 C32 76 32 66 46 58 L116 18 C126 12 138 12 148 18 L214 56 C228 64 228 74 214 82 L144 122 C134 128 122 128 112 122 Z"
                      fill="url(#iso-top)"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    {/* Isometric emblem on top plate */}
                    <g transform="translate(130, 70) scale(1, 0.58) rotate(-45)">
                      <rect
                        x="-26"
                        y="-26"
                        width="52"
                        height="52"
                        rx="14"
                        fill="none"
                        stroke="#5B21B6"
                        strokeWidth="4.2"
                      />
                      <path
                        d="M-11 -2 L-3 6 L13 -10"
                        fill="none"
                        stroke="#5145E5"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle cx="0" cy="0" r="17" fill="none" stroke="#6366F1" strokeWidth="2.8" strokeDasharray="78 30" />
                    </g>
                  </svg>
                </div>

                {/* Center: Copy Stack */}
                <div>
                  <p className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#C4B5FD]">
                    <ShieldCheck className="h-4 w-4 text-[#A5B4FC]" />
                    <span>Enterprise Architecture &amp; Alerts</span>
                  </p>
                  <h2 className="mt-3 text-[28px] font-extrabold leading-[1.12] tracking-[-0.03em] text-white sm:text-[34px] xl:text-[38px]">
                    Isolated by design.
                    <br />
                    Instant across every device.
                  </h2>
                  <p className="mt-3.5 max-w-lg text-[14.5px] leading-[1.6] text-indigo-100/85">
                    Your HR, attendance, biometric templates, and payroll data stay secure in a
                    dedicated workspace with real-time sync across web, mobile PWA, and kiosks.
                  </p>
                </div>

                {/* Right: 2x2 Glass Feature Badges */}
                <div className="niyamo-iso-badges">
                  {[
                    {
                      icon: Lock,
                      title: 'Secure & Isolated',
                      desc: 'Per company workspace',
                      iconStyle: {
                        color: '#C4B5FD',
                        background: 'rgba(109, 40, 217, 0.35)',
                        borderColor: 'rgba(167, 139, 250, 0.4)',
                      },
                    },
                    {
                      icon: Zap,
                      title: 'Real-time Sync',
                      desc: 'Across all devices',
                      iconStyle: {
                        color: '#F0ABFC',
                        background: 'rgba(162, 28, 175, 0.32)',
                        borderColor: 'rgba(232, 121, 249, 0.4)',
                      },
                    },
                    {
                      icon: Layers,
                      title: 'Scalable & Flexible',
                      desc: 'Add teams, sites, anytime',
                      iconStyle: {
                        color: '#7DD3FC',
                        background: 'rgba(2, 132, 199, 0.32)',
                        borderColor: 'rgba(56, 189, 248, 0.4)',
                      },
                    },
                    {
                      icon: Bell,
                      title: 'Smart Alerts',
                      desc: 'Approvals, shifts & payroll',
                      iconStyle: {
                        color: '#FCD34D',
                        background: 'rgba(180, 83, 9, 0.32)',
                        borderColor: 'rgba(251, 191, 36, 0.4)',
                      },
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.title} className="niyamo-iso-badge">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                          style={item.iconStyle}
                        >
                          <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-bold text-white">{item.title}</p>
                          <p className="truncate text-[11.5px] text-indigo-100/75">{item.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ & Conversion Wrapper — Floating Dock hides cleanly here */}
        <div id="dock-hide-zone">
          {/* BAND 5: Clean White FAQ Accordion */}
          <section id="faq" className="scroll-mt-20 bg-white py-20 dark:bg-[#090D1A] lg:py-24">
            <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
              <h2 className="text-[28px] font-extrabold tracking-[-0.03em] text-[#101936] dark:text-white sm:text-[34px]">
                Frequently asked questions
              </h2>

              <div className="mt-8 divide-y divide-[#E2E8F0] border-y border-[#E2E8F0] dark:divide-white/10 dark:border-white/10">
                {FAQS.map((item) => (
                  <details key={item.q} className="niyamo-faq-item group py-4">
                    <summary className="flex cursor-pointer items-center justify-between gap-4 text-left text-[#101936] dark:text-white">
                      <span>{item.q}</span>
                      <Plus
                        className="niyamo-faq-icon h-4 w-4 shrink-0 text-[#5145E5] dark:text-[#818CF8]"
                        strokeWidth={2.2}
                      />
                    </summary>
                    <p className="niyamo-faq-answer mt-2.5 pr-8 text-[#475569] dark:text-slate-400">
                      {item.a}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          {/* BAND 6: Clean Conversion Band (#F7F8FF) */}
          <section id="get-started" className="scroll-mt-20 bg-[#F7F8FF] py-20 dark:bg-[#0B1020] lg:py-24">
            <div className="mx-auto max-w-3xl px-4 text-center sm:px-6 lg:px-8">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[20px] border border-[#DDD8FF] bg-white shadow-[0_14px_34px_-10px_rgba(81,69,229,0.28)] dark:border-slate-700 dark:bg-slate-900">
                <Logo size="md" showText={false} className="text-[#5145E5] dark:text-[#818CF8]" />
              </div>

              <h2 className="mt-6 text-[32px] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#101936] dark:text-white sm:text-[44px]">
                Ready to launch your NIYAMO workspace?
              </h2>
              <p className="mx-auto mt-3.5 max-w-xl text-[16px] text-[#475569] dark:text-slate-400">
                Provision your isolated company subdomain in minutes—with biometric check-in,
                geofencing, shifts, and automated payroll ready from day one.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/signup"
                  className="btn-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-[14.5px] font-bold whitespace-nowrap"
                >
                  <span>Create Company Workspace</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex h-12 items-center justify-center rounded-full border border-slate-300 bg-white px-7 text-[14.5px] font-semibold text-[#101936] shadow-xs transition-colors hover:border-[#1D4ED8] hover:text-[#4C1D95] dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:border-[#60A5FA] dark:hover:text-[#C4B5FD]"
                >
                  Sign In
                </Link>
              </div>
              <p className="mt-4 text-[12.5px] text-[#64748B] dark:text-slate-500">
                Dedicated tenant schema • Installable Mobile PWA • No credit card required for setup
              </p>
            </div>
          </section>

          {/* BAND 7: Deep Navy Footer */}
          <footer className="niyamo-navy-surface py-12">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col items-start justify-between gap-6 border-b border-white/12 pb-8 sm:flex-row sm:items-center">
                <Logo
                  size="md"
                  className="text-[#818CF8]"
                  textClassName="text-[22px] font-extrabold tracking-[-0.025em] text-white"
                />
                <div className="flex flex-wrap items-center gap-6 text-[14px] font-medium text-slate-300">
                  <Link href="/login" className="transition-colors hover:text-white">
                    Sign In
                  </Link>
                  <Link href="/signup" className="transition-colors hover:text-white">
                    Create Workspace
                  </Link>
                  <Link href="/kiosk" className="transition-colors hover:text-white">
                    Kiosk Terminal
                  </Link>
                </div>
              </div>
              <div className="mt-6 flex flex-col items-start justify-between gap-2 text-[13px] text-[#C8D3FF]/80 sm:flex-row sm:items-center">
                <span>Enterprise Workforce, Biometric Attendance &amp; Payroll Cloud</span>
                <span>&copy; 2026 NIYAMO • Auravics</span>
              </div>
            </div>
          </footer>
        </div>
      </main>

      {/* Bottom Floating Glass Pill Navigation Dock */}
      <FloatingDock />

      {/* Bottom-Right Go To Top Button with Scroll Progress Ring */}
      <ScrollToTopButton />
    </div>
  );
}
