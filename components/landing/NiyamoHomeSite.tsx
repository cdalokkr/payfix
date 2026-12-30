import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Globe,
  Layers,
  Lock,
  Mail,
  Phone,
  Plus,
  Timer,
  Zap,
} from 'lucide-react';
import Logo from '@/components/brand/Logo';
import BrandHeader from '@/components/auth/BrandHeader';
import { ThemeToggle } from '@/components/theme-toggle';
import SiteHeader from '@/components/landing/SiteHeader';
import HeroShowcase from '@/components/landing/HeroShowcase';
import PlatformShowcases from '@/components/landing/PlatformShowcases';
import FloatingDock from '@/components/landing/FloatingDock';
import ScrollToTopButton from '@/components/landing/ScrollToTopButton';
import './landing.css';

const VALUE_HIGHLIGHTS = [
  { icon: Timer, label: 'Setup in Minutes' },
  { icon: Globe, label: 'Work from Anywhere' },
  { icon: BarChart3, label: 'Built for Growth' },
];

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
    <div className="niyamo-home min-h-screen overflow-x-clip bg-white text-[#101936] antialiased dark:bg-[#090D1A] dark:text-slate-100">
      {/* Scroll-aware Header — transparent idle over hero, crisp frosted surface on scroll */}
      <SiteHeader>
        <div className="mx-auto flex h-[68px] max-w-[1160px] items-center justify-between gap-3 px-5 sm:gap-4 sm:px-6 lg:h-[78px] lg:px-8">
          <Link href="/" className="shrink-0 focus:outline-none">
            <BrandHeader showTagline={false} />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1.5 lg:flex"
          >
            <a href="#attendance" className="niyamo-nav-link">
              Attendance
            </a>
            <a href="#modules" className="niyamo-nav-link">
              Modules
            </a>
            <a href="#security" className="niyamo-nav-link">
              Security
            </a>
            <a href="#faq" className="niyamo-nav-link">
              FAQ
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <Link
              href="/login"
              className="niyamo-signin-ghost hidden h-10 items-center whitespace-nowrap rounded-full px-3.5 text-[14.5px] font-semibold sm:inline-flex"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="niyamo-header-cta inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13.5px] font-bold sm:px-5 sm:text-[14px]"
            >
              <span>Get Started</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </SiteHeader>

      <main>
        {/* BAND 1: RailVista-Inspired Hero with Unified NIYAMO Color Tokens */}
        <HeroShowcase />

        {/* BANDS 2 & 3: Dark 2-Column Split + 6-Module 3-Panel Fanned Showcase */}
        <PlatformShowcases />

        {/* BAND 4: Rounded Floating Enterprise Isolation Banner */}
        <section
          id="security"
          className="niyamo-modules-light-bg niyamo-section relative scroll-mt-20 overflow-x-clip"
        >
          <div className="mx-auto max-w-[1160px] px-5 sm:px-6 lg:px-8">
            <div className="niyamo-isolation-banner relative overflow-hidden text-white">
              {/* Subtle background grid lines */}
              <div
                className="pointer-events-none absolute inset-0 opacity-15"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.18) 1px, transparent 1px)',
                  backgroundSize: '42px 42px',
                  maskImage: 'radial-gradient(circle at 15% 32%, black 0%, transparent 46%)',
                  WebkitMaskImage: 'radial-gradient(circle at 15% 32%, black 0%, transparent 46%)',
                }}
                aria-hidden="true"
              />

              <div className="niyamo-iso-layout relative z-10">
                {/* Top row: Big Isometric Plates on Left + Spacious Heading & Copy on Right */}
                <div className="niyamo-iso-top">
                  <div className="mx-auto flex items-center justify-center md:mx-0 md:justify-start">
                    <svg
                      viewBox="-16 -8 292 246"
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

                      {/* Soft violet base halo cradling the entire bottom layer */}
                      <ellipse cx="130" cy="144" rx="116" ry="62" fill="#8B5CF6" fillOpacity="0.38" filter="url(#iso-glow)" />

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

                  <div className="text-center md:text-left">
                    <span className="niyamo-dual-badge niyamo-badge-violet-dark">
                      <span className="niyamo-dual-chip">Enterprise Architecture</span>
                    </span>
                    <h2 className="mt-4 text-[clamp(26px,3.6vw,40px)] font-bold leading-[1.12] tracking-[-0.015em] text-white">
                      Isolated by design.
                      <br />
                      Instant across every device.
                    </h2>
                    <p className="mx-auto mt-4 max-w-2xl text-[16px] leading-[1.6] text-indigo-100/90 md:mx-0">
                      Your HR, attendance, biometric templates, and payroll data stay secure in a
                      dedicated workspace with real-time sync across web, mobile PWA, and kiosks.
                    </p>
                  </div>
                </div>

                {/* Bottom row: Full-width cards starting beneath the big icon (1 col mobile / 2x2 tablet / 4 col desktop) */}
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
                          <p className="text-[14.5px] font-bold leading-snug text-white">{item.title}</p>
                          <p className="mt-0.5 text-[12.5px] leading-snug text-indigo-100/80">{item.desc}</p>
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
          {/* BAND 5: FAQ Accordion (760px reading measure, matched 17px/18px Google Sans scale) */}
          <section id="faq" className="niyamo-section scroll-mt-20 bg-white dark:bg-[#090D1A]">
            <div className="mx-auto max-w-[760px] px-5 sm:px-6">
              <div className="text-center">
                <div className="mb-4 flex justify-center">
                  <span className="niyamo-dual-badge niyamo-badge-slate">
                    <span className="niyamo-dual-chip">Support</span>
                  </span>
                </div>
                <h2 className="niyamo-section-h2 text-[#101936] dark:text-white">
                  Frequently asked questions
                </h2>
                <p className="niyamo-section-lede mx-auto mt-3 text-[#475569] dark:text-slate-400">
                  Clear answers on tenant isolation, biometric hardware, and automated payroll.
                </p>
              </div>

              <div className="mt-10 space-y-3">
                {FAQS.map((item) => (
                  <details key={item.q} className="niyamo-faq-item group">
                    <summary className="flex cursor-pointer items-center justify-between gap-4 text-left text-[#101936] dark:text-white">
                      <span>{item.q}</span>
                      <Plus
                        className="niyamo-faq-icon h-5 w-5 shrink-0 text-[#5145E5] dark:text-[#818CF8]"
                        strokeWidth={2.2}
                      />
                    </summary>
                    <p className="niyamo-faq-answer text-[#475569] dark:text-slate-300">
                      {item.a}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          {/* BAND 6: Clean Conversion Band (#F7F8FF) */}
          <section id="get-started" className="niyamo-section niyamo-get-started-bg scroll-mt-20">
            <div className="mx-auto max-w-[1060px] px-5 text-center sm:px-6">
              <div className="flex justify-center">
                <span className="niyamo-dual-badge niyamo-badge-emerald">
                  <span className="niyamo-dual-chip">Go Live in 3 steps</span>
                </span>
              </div>

              <h2 className="niyamo-get-started-h2 mt-6">
                <span className="block">Run your workforce</span>
                <span className="niyamo-hero-gradient-text block">smarter with NIYAMO.</span>
              </h2>
              <p className="niyamo-get-started-sub mx-auto mt-4">
                From biometric attendance to automated payroll, everything your business needs to
                manage its people—all in one place.
              </p>

              <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
                <Link href="/signup" className="niyamo-cta-primary w-full sm:w-auto">
                  <span>Create Your Workspace</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
                </Link>
                <Link href="/login" className="niyamo-signin-outline w-full sm:w-auto">
                  Sign In
                </Link>
              </div>

              {/* Moved from Hero: 3 Value Highlights (dual-halo emerald icon rings matching Get Started badge) */}
              <div className="mt-9 flex flex-wrap items-center justify-center gap-x-7 gap-y-3 sm:gap-x-10">
                {VALUE_HIGHLIGHTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label} className="inline-flex items-center gap-2.5 select-none">
                      <span className="niyamo-highlight-ring-emerald">
                        <span className="niyamo-highlight-ring-emerald-inner">
                          <Icon className="h-[14px] w-[14px]" strokeWidth={2.2} />
                        </span>
                      </span>
                      <span className="text-[14.5px] font-semibold text-[#101936] dark:text-slate-200">
                        {item.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* BAND 7: Enterprise Footer (PDF Official Details & High-Contrast Logo) */}
          <footer className="niyamo-footer-surface">
            <div className="mx-auto max-w-[1160px] px-5 pt-14 pb-6 sm:px-6 lg:px-8 lg:pt-16 lg:pb-7">
              <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-12 lg:gap-8">
                {/* Col 1: Brand + Company Identity */}
                <div className="lg:col-span-5">
                  <Link href="/" className="inline-flex flex-col items-start gap-2 focus:outline-none">
                    <Logo
                      size="lg"
                      className="niyamo-footer-logo text-[#818CF8]"
                      textClassName="text-[28px] sm:text-[32px] font-extrabold tracking-[-0.025em] text-white"
                    />
                    <span className="text-[12.5px] font-medium text-[#A5B4FC]">
                      Workforce, Biometric &amp; Payroll Cloud
                    </span>
                  </Link>

                  <p className="mt-4 max-w-sm text-[13.5px] leading-[1.6] text-slate-300">
                    Enterprise multi-tenant workforce SaaS unifying AI 512-d facial verification,
                    GPS geofencing, biometric device sync, duty rosters, leave accounting, and
                    audit-locked payroll.
                  </p>
                </div>

                {/* Col 2: Platform Links */}
                <div className="lg:col-span-2">
                  <h3 className="text-[12px] font-bold uppercase tracking-[0.12em] text-white">
                    Platform
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-[13.5px]">
                    <li>
                      <a href="#attendance" className="niyamo-footer-link">
                        Attendance Capture
                      </a>
                    </li>
                    <li>
                      <a href="#modules" className="niyamo-footer-link">
                        Platform Modules
                      </a>
                    </li>
                    <li>
                      <a href="#security" className="niyamo-footer-link">
                        Tenant Isolation
                      </a>
                    </li>
                    <li>
                      <a href="#faq" className="niyamo-footer-link">
                        FAQ
                      </a>
                    </li>
                  </ul>
                </div>

                {/* Col 3: Portal Access */}
                <div className="lg:col-span-2">
                  <h3 className="text-[12px] font-bold uppercase tracking-[0.12em] text-white">
                    Portals
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-[13.5px]">
                    <li>
                      <Link href="/login" className="niyamo-footer-link">
                        Workspace Sign In
                      </Link>
                    </li>
                    <li>
                      <Link href="/signup" className="niyamo-footer-link">
                        Create Workspace
                      </Link>
                    </li>
                    <li>
                      <Link href="/kiosk" className="niyamo-footer-link">
                        Entrance Kiosk
                      </Link>
                    </li>
                    <li>
                      <a href="#get-started" className="niyamo-footer-link">
                        Get Started
                      </a>
                    </li>
                  </ul>
                </div>

                {/* Col 4: Contact & Sales */}
                <div className="lg:col-span-3">
                  <h3 className="text-[12px] font-bold uppercase tracking-[0.12em] text-white">
                    Sales &amp; Support
                  </h3>
                  <ul className="mt-4 space-y-3 text-[13.5px]">
                    <li>
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Sales &amp; Demos
                      </span>
                      <a
                        href="mailto:info@auravics.com"
                        className="niyamo-footer-link mt-0.5 inline-flex items-center gap-2 font-medium"
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
                        info@auravics.com
                      </a>
                    </li>
                    <li>
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Support
                      </span>
                      <a
                        href="mailto:support@auravics.com"
                        className="niyamo-footer-link mt-0.5 inline-flex items-center gap-2 font-medium"
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
                        support@auravics.com
                      </a>
                    </li>
                    <li>
                      <a
                        href="tel:+919598067626"
                        className="niyamo-footer-link inline-flex items-center gap-2 font-medium"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
                        +91 95980 67626
                      </a>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="mt-8 flex flex-col items-start justify-between gap-2 border-t border-white/12 pt-4 text-[12.5px] text-slate-400 sm:flex-row sm:items-center">
                <span>
                  &copy; 2026 <strong className="font-semibold text-white">NIYAMO</strong> &middot;
                  Product by AURAVICS TECH SYSTEMS
                </span>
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