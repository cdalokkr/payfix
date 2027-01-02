'use client';

import { type CSSProperties, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock,
  Cpu,
  Headset,
  History,
  Home,
  IndianRupee,
  MapPin,
  MoreVertical,
  Pause,
  Play,
  Receipt,
  ScanFace,
  Settings,
  ShieldCheck,
  Smartphone,
  Tablet,
  Ticket,
  User,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

type CaptureMode = 'mobile' | 'kiosk' | 'hardware';

const CAPTURE_MODES: Array<{
  id: CaptureMode;
  label: string;
  cardTitle: string;
  cardMeta: string;
  accentBg: string;
  title: string;
  detail: string;
  status: string;
  badge: string;
  icon: typeof Smartphone;
}> = [
  {
    id: 'mobile',
    label: 'Mobile PWA',
    cardTitle: 'Mobile PWA & Geofence',
    cardMeta: 'GPS radius & offline cache',
    accentBg: 'bg-[#2563EB]',
    title: 'Geofenced selfie check-in on any phone',
    detail:
      'Install directly from the browser with MPIN or passkey unlock, GPS geofence validation, active session tracking, and quick access to leaves and payslips.',
    status: 'GPS Radius Validated',
    badge: 'Offline Capable',
    icon: Smartphone,
  },
  {
    id: 'kiosk',
    label: 'Express Kiosk',
    cardTitle: '512-d Face Kiosk',
    cardMeta: 'Passive 3D liveness',
    accentBg: 'bg-[#02A88E]',
    title: 'Touchless 1:N lobby kiosk terminal',
    detail:
      'Pair any lobby tablet with a 6-digit code for touchless 1:N face matching, passive 3D liveness checks, and single-use anti-replay check-in proofs.',
    status: 'Kiosk 01 • Online',
    badge: 'Anti-Replay Proof',
    icon: ScanFace,
  },
  {
    id: 'hardware',
    label: 'eSSL Bridge',
    cardTitle: 'eSSL & ADMS Sync',
    cardMeta: 'Live hardware push',
    accentBg: 'bg-[#5145E5]',
    title: 'Stream physical biometric terminals live',
    detail:
      'Connect eSSL, TimeWatch, and ZKTeco terminals via ADMS push or local SQL sync—streaming live punches with overnight Day-1 shift attribution.',
    status: 'ADMS Push Active',
    badge: 'Zero Cloud VM Cost',
    icon: Cpu,
  },
];
const MODULE_BLOCKS = [
  {
    id: 'attendance',
    title: 'Real-time Attendance',
    description: 'Geo-fenced, selfie-verified attendance with live tracking.',
    icon: UserCheck,
    gradient: 'linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)',
    shadow: '0 8px 18px -6px rgba(37, 99, 235, 0.55)',
  },
  {
    id: 'biometrics',
    title: 'Face Biometrics & Kiosk',
    description: 'AI face verification for secure and contactless check-in.',
    icon: ScanFace,
    gradient: 'linear-gradient(135deg, #34D399 0%, #059669 100%)',
    shadow: '0 8px 18px -6px rgba(5, 150, 105, 0.50)',
  },
  {
    id: 'geofencing',
    title: 'GPS Geofencing',
    description: 'Location-based attendance for multiple offices/sites.',
    icon: MapPin,
    gradient: 'linear-gradient(135deg, #A855F7 0%, #7C3AED 100%)',
    shadow: '0 8px 18px -6px rgba(124, 58, 237, 0.55)',
  },
  {
    id: 'shifts',
    title: 'Shifts & Duty Roster',
    description: 'Plan shifts, rotations, and team coverage easily.',
    icon: CalendarDays,
    gradient: 'linear-gradient(135deg, #FB923C 0%, #EA580C 100%)',
    shadow: '0 8px 18px -6px rgba(234, 88, 12, 0.50)',
  },
  {
    id: 'hardware',
    title: 'eSSL & Hardware Sync',
    description: 'Connect eSSL / biometric devices and keep data in sync.',
    icon: Tablet,
    gradient: 'linear-gradient(135deg, #A855F7 0%, #6D28D9 100%)',
    shadow: '0 8px 18px -6px rgba(109, 40, 217, 0.55)',
  },
  {
    id: 'payroll',
    title: 'Payroll & PF / ESI',
    description: 'Run payroll, PF, ESI, and statutory reports in two clicks.',
    icon: Wallet,
    gradient: 'linear-gradient(135deg, #2DD4BF 0%, #0D9488 100%)',
    shadow: '0 8px 18px -6px rgba(13, 148, 136, 0.50)',
  },
  {
    id: 'leaves',
    title: 'Leaves & Approvals',
    description: 'Define leave policies, apply and approve in real time.',
    icon: CalendarCheck2,
    gradient: 'linear-gradient(135deg, #F472B6 0%, #DB2777 100%)',
    shadow: '0 8px 18px -6px rgba(219, 39, 119, 0.50)',
  },
  {
    id: 'servicedesk',
    title: 'Service Desk & Tenants',
    description: 'Raise, track, and resolve employee service requests.',
    icon: Headset,
    gradient: 'linear-gradient(135deg, #60A5FA 0%, #2563EB 100%)',
    shadow: '0 8px 18px -6px rgba(37, 99, 235, 0.55)',
  },
];

/* Morphed compact demo replica of the real NIYAMO Mobile PWA home screen */
function MobilePwaScreen() {
  const quickTiles = [
    { icon: CalendarDays, label: 'Leaves', bg: '#F3EEFF', color: '#7C3AED' },
    { icon: IndianRupee, label: 'Advances', bg: '#ECFDF5', color: '#059669' },
    { icon: Receipt, label: 'Pay Slips', bg: '#FFF4EC', color: '#EA580C' },
    { icon: Ticket, label: 'My Tickets', bg: '#ECFEFF', color: '#0891B2' },
    { icon: History, label: 'History', bg: '#EFF6FF', color: '#2563EB' },
    { icon: Settings, label: 'Settings', bg: '#F1F5F9', color: '#475569' },
  ];

  return (
    <div className="niyamo-demo-phone bg-[#F8FAFC] text-[#101936]">
      {/* Top App Bar */}
      <div className="flex items-center justify-between border-b border-slate-100 bg-white px-3 py-2">
        <div className="flex items-center gap-2">
          <div className="relative flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#5145E5] text-[10px] font-extrabold text-white">
            AS
            <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#10B981]" />
          </div>
          <div className="leading-tight">
            <p className="text-[8.5px] font-medium text-slate-400">Welcome back</p>
            <p className="text-[11px] font-extrabold text-[#101936]">Aarav</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#EDEBFF] text-[8.5px] font-black text-[#5145E5]">
            A
          </span>
          <div className="relative">
            <Bell className="h-3.5 w-3.5 text-slate-600" />
            <span className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-rose-500" />
          </div>
          <MoreVertical className="h-3.5 w-3.5 text-slate-500" />
        </div>
      </div>

      {/* Main Gradient Today's Attendance Card */}
      <div className="p-2.5">
        <div
          className="rounded-[18px] p-2.5 text-white shadow-lg"
          style={{
            background: 'linear-gradient(155deg, #0EA5E9 0%, #2563EB 52%, #4338CA 100%)',
          }}
        >
          {/* GPU Pill */}
          <div className="flex items-center justify-center gap-1 rounded-full bg-[#0A1328]/85 px-2.5 py-1 text-[8.5px] font-bold tracking-wide text-[#7DD3FC]">
            <Cpu className="h-3 w-3" />
            <span>GPU: Neural Engine Ready</span>
          </div>

          <div className="mt-2.5 flex items-start justify-between gap-2">
            <div>
              <p className="inline-flex items-center gap-1 text-[8.5px] font-extrabold uppercase tracking-[0.07em] text-white/95">
                <CalendarDays className="h-3 w-3" />
                <span>Today&apos;s Attendance</span>
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/15 px-2 py-0.5 text-[8.5px] font-semibold">
                <MapPin className="h-2.5 w-2.5" />
                <span>28.62795, 77.36486</span>
              </div>
            </div>
            <div className="shrink-0 rounded-lg bg-white px-2 py-1 text-center text-[#101936] shadow-sm">
              <p className="text-[7px] font-extrabold uppercase tracking-wider text-rose-500">DEC</p>
              <p className="text-[12.5px] font-extrabold leading-none">25</p>
              <p className="text-[7px] font-bold text-slate-500">FRI</p>
            </div>
          </div>

          {/* Demo Workspace Bar */}
          <div className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/15 px-2 py-1 text-[8px] font-bold uppercase tracking-wide">
            <span className="flex h-3.5 w-3.5 items-center justify-center rounded bg-white/20">
              <MapPin className="h-2 w-2" />
            </span>
            <span className="truncate">Acme Tech HQ • Sector 62</span>
          </div>

          {/* IN / OUT Row */}
          <div className="mt-1.5 grid grid-cols-2 divide-x divide-white/20 rounded-lg border border-white/20 bg-white/15 py-1 text-[8px]">
            <div className="flex items-center gap-1 px-1.5">
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-white">
                <Clock className="h-2 w-2" />
              </span>
              <div>
                <p className="text-[6.5px] font-semibold text-white/80">IN</p>
                <p className="text-[8.5px] font-extrabold leading-none">09:58 AM</p>
              </div>
            </div>
            <div className="flex items-center gap-1 px-1.5">
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-white/20 text-white">
                <Clock className="h-2 w-2" />
              </span>
              <div>
                <p className="text-[6.5px] font-semibold text-white/80">OUT</p>
                <p className="text-[8.5px] font-extrabold leading-none text-white/75">--:-- --</p>
              </div>
            </div>
          </div>

          {/* Action CTA Row */}
          <div className="mt-1.5 flex items-center justify-between rounded-lg border border-white/25 bg-white/18 px-2 py-1">
            <div className="flex items-center gap-1.5">
              <span className="flex h-4 w-4 items-center justify-center rounded bg-[#F43F5E] text-white">
                <Clock className="h-2.5 w-2.5" />
              </span>
              <span className="text-[8px] font-extrabold uppercase tracking-wide">
                Mark Office Out
              </span>
            </div>
            <ArrowRight className="h-2.5 w-2.5" />
          </div>

          <p className="mt-1 text-[7.5px] font-semibold text-white/90">Session 1 • Active</p>
        </div>

        {/* Quick Access 3x2 Tiles */}
        <p className="mt-2 mb-1 text-[7.5px] font-extrabold uppercase tracking-[0.1em] text-slate-500">
          Quick Access
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {quickTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <div
                key={tile.label}
                className="flex flex-col items-center gap-1 rounded-xl border border-slate-100 bg-white py-1.5 shadow-2xs"
              >
                <span
                  className="flex h-5 w-5 items-center justify-center rounded-full"
                  style={{ background: tile.bg, color: tile.color }}
                >
                  <Icon className="h-2.5 w-2.5" strokeWidth={2.2} />
                </span>
                <span className="text-[8px] font-bold text-[#101936]">{tile.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Mobile Nav Bar */}
      <div className="grid grid-cols-3 border-t border-slate-200/80 bg-white px-2 py-1.5 text-[8px] font-semibold">
        <div className="flex flex-col items-center gap-0.5 text-[#5145E5]">
          <span className="flex h-5 w-8 items-center justify-center rounded-full bg-[#EDEBFF]">
            <Home className="h-3 w-3" />
          </span>
          <span>Home</span>
        </div>
        <div className="flex flex-col items-center gap-0.5 text-slate-400">
          <span className="flex h-5 w-8 items-center justify-center">
            <Ticket className="h-3 w-3" />
          </span>
          <span>Tickets</span>
        </div>
        <div className="flex flex-col items-center gap-0.5 text-slate-400">
          <span className="flex h-5 w-8 items-center justify-center">            <User className="h-3 w-3" />
          </span>
          <span>Profile</span>
        </div>
      </div>
    </div>
  );
}

/* Morphed compact demo replica of the real NIYAMO "Identify Yourself" Face Verification Screen */
function KioskVerifyScreen() {
  return (
    <div className="niyamo-demo-phone bg-[#070E21] p-3.5 text-white">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/25 bg-sky-500/15 text-[#38BDF8]">
            <ScanFace className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[12px] font-extrabold leading-tight text-white">Identify Yourself</p>
            <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/10 px-1.5 py-0.5 text-[8px] font-bold text-[#34D399]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
              Guidance AI: Ready
            </span>
          </div>
        </div>
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-400">
          <X className="h-3 w-3" />
        </span>
      </div>

      {/* Anonymous Biometric Portrait Preview */}
      <div className="relative mx-auto mt-3.5 flex h-[132px] w-[132px] items-center justify-center overflow-hidden rounded-[18px] border-2 border-[#10B981] bg-gradient-to-b from-[#0F2438] via-[#12263F] to-[#0B172B]">
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(52,211,153,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(52,211,153,0.35) 1px, transparent 1px)',
            backgroundSize: '16px 16px',
          }}
          aria-hidden="true"
        />
        <span className="absolute top-2 left-2 right-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#0B1324]/88 px-1.5 py-0.5 text-[8px] font-semibold text-slate-100 backdrop-blur-sm">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
          Server processed
        </span>
        <svg
          viewBox="0 0 100 100"
          className="mt-5 h-20 w-20 text-[#34D399]"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="50" cy="36" r="18" fill="currentColor" fillOpacity="0.22" stroke="currentColor" strokeWidth="2.2" />
          <path
            d="M20 84c3-18 15-27 30-27s27 9 30 27"
            fill="currentColor"
            fillOpacity="0.16"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="43" cy="34" r="1.8" fill="currentColor" />
          <circle cx="57" cy="34" r="1.8" fill="currentColor" />
          <path d="M44 43c2 2.2 10 2.2 12 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>

      {/* Verification Success Card */}
      <div className="mt-3 rounded-xl border border-[#10B981]/55 bg-[#052E22]/55 p-2.5 text-center">
        <p className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#34D399]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Verification Success
        </p>
        <p className="mt-0.5 text-[9.5px] font-bold text-white">25 Dec 2026, 09:58:14 AM</p>
        <p className="mt-0.5 font-mono text-[8.5px] text-slate-300">
          Similarity: 98.4% • Duration: 312ms
        </p>
      </div>

      {/* Demo Verified User Row */}
      <div className="mt-2.5 flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0E1830] px-2.5 py-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#5145E5] text-[10px] font-extrabold text-white">
          AS
        </div>
        <div className="min-w-0">
          <p className="truncate text-[11px] font-bold text-white">Aarav Sharma</p>
          <p className="truncate text-[9px] text-slate-400">aarav.sharma@acme.demo</p>
        </div>
      </div>

      <div className="mt-2 rounded-lg border border-white/10 bg-[#0E1830] px-2.5 py-1.5 text-[9px] font-semibold text-[#7DD3FC]">
        ▸ Daily biometric verification details
      </div>

      <div
        className="mt-2.5 flex h-8 items-center justify-center gap-1.5 rounded-lg text-[10.5px] font-extrabold text-white shadow-lg"
        style={{ background: 'linear-gradient(95deg, #10B981 0%, #059669 100%)' }}
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
        DONE
      </div>
    </div>
  );
}

/* Morphed compact demo replica of the real NIYAMO eSSL / TimeWatch Hardware Bridge */
function HardwareBridgeScreen() {
  const terminals = [
    { name: 'HQ Lobby — eSSL X990', logs: '68 logs today', status: 'Online' },
    { name: 'Warehouse B — TimeWatch', logs: '44 logs today', status: 'Online' },
    { name: 'Unit 2 Gate — ZKTeco K40', logs: '30 logs today', status: 'Online' },
  ];

  return (
    <div className="niyamo-demo-phone bg-[#0B1224] p-3.5 text-white">
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/15 text-[#34D399]">
            <Cpu className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[11.5px] font-extrabold text-white">Biometric Bridge</p>
            <p className="text-[8.5px] text-slate-400">ADMS / iClock Live Push</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[8px] font-bold text-[#34D399]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
          Live
        </span>
      </div>

      {/* Sync Metrics */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-white/10 bg-[#121C36] p-2.5">
          <p className="text-[8.5px] font-medium text-slate-400">Today Synced</p>
          <p className="mt-0.5 text-[17px] font-extrabold text-[#0BDBB9]">142</p>
          <p className="text-[8px] text-slate-400">Verified punches</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#121C36] p-2.5">
          <p className="text-[8.5px] font-medium text-slate-400">Cloud VM Cost</p>
          <p className="mt-0.5 text-[17px] font-extrabold text-[#818CF8]">₹0</p>
          <p className="text-[8px] text-slate-400">Local PC Bridge</p>
        </div>
      </div>

      {/* Connected Terminals */}
      <p className="mt-3 mb-1.5 text-[8px] font-extrabold uppercase tracking-[0.12em] text-slate-400">
        Connected Terminals
      </p>
      <div className="space-y-1.5">
        {terminals.map((t) => (
          <div
            key={t.name}
            className="flex items-center justify-between rounded-xl border border-white/10 bg-[#121C36] px-2.5 py-2"
          >
            <div className="min-w-0">
              <p className="truncate text-[9.5px] font-bold text-white">{t.name}</p>
              <p className="text-[8px] text-slate-400">{t.logs}</p>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[7.5px] font-bold text-[#34D399]">
              {t.status}
            </span>
          </div>
        ))}
      </div>

      {/* Listener Summary */}
      <div className="mt-3 rounded-xl border border-[#5145E5]/35 bg-[#5145E5]/12 p-2.5">
        <p className="text-[8px] font-bold uppercase tracking-wider text-[#A5B4FC]">
          Tenant Listener Endpoint
        </p>
        <p className="mt-0.5 truncate font-mono text-[8.5px] text-white">
          acme.niyamo.auravics.com/api/biometric/sync
        </p>
      </div>

      <div className="mt-2.5 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[9px]">
        <span className="inline-flex items-center gap-1.5 text-slate-200">
          <ShieldCheck className="h-3 w-3 text-[#0BDBB9]" />
          Overnight Day-1 attribution
        </span>
        <CheckCircle2 className="h-3 w-3 text-[#0BDBB9]" />
      </div>
    </div>
  );
}

export default function PlatformShowcases() {
  const [modeIndex, setModeIndex] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const isPaused = userPaused || isHovered;
  const mode = CAPTURE_MODES[modeIndex].id;
  const currentMode = CAPTURE_MODES[modeIndex];

  useEffect(() => {
    if (isPaused) return;
    const mq =
      typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (mq?.matches) return;

    const timer = window.setInterval(() => {
      setModeIndex((prev) => (prev + 1) % CAPTURE_MODES.length);
    }, 3800);

    return () => window.clearInterval(timer);
  }, [isPaused, modeIndex]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    // Rounded pixel offsets keep text crisp and unblurred
    el.style.setProperty('--px', `${Math.round(nx * 10)}px`);
    el.style.setProperty('--py', `${Math.round(ny * 8)}px`);
  };

  const resetPointer = () => {
    const el = stageRef.current;
    if (!el) return;
    el.style.setProperty('--px', '0px');
    el.style.setProperty('--py', '0px');
  };

  const getSlideRole = (idx: number): 'is-active' | 'is-prev' | 'is-next' => {
    if (idx === modeIndex) return 'is-active';
    if (idx === (modeIndex - 1 + CAPTURE_MODES.length) % CAPTURE_MODES.length) return 'is-prev';
    return 'is-next';
  };

  const screens = [
    <MobilePwaScreen key="mobile" />,
    <KioskVerifyScreen key="kiosk" />,
    <HardwareBridgeScreen key="hardware" />,
  ];

  return (
    <div>
      {/* BAND 2: Deep Violet (#4C1D95) 2-Column Split + Auto-Running Parallax 3-Screen Showcase */}
      <div className="niyamo-att-brand-bg text-white">
        <section
          id="attendance"
          className="niyamo-section mx-auto max-w-[1160px] scroll-mt-20 overflow-x-clip px-5 sm:px-6 lg:px-8"
        >
          <div className="mb-8 flex justify-center lg:mb-10">
            <span className="niyamo-dual-badge niyamo-badge-teal-dark">
              <span className="niyamo-dual-chip">Unified Attendance Capture</span>
            </span>
          </div>

          <div className="niyamo-att-grid">
            <div>
              <h2 className="niyamo-section-h2 text-white">
                One attendance log.{' '}
                <span className="niyamo-att-accent block">Every way teams punch in.</span>
              </h2>
              <p className="niyamo-att-desc niyamo-section-lede mt-4 text-indigo-50/95">
                {currentMode.detail}
              </p>

              {/* 3 Interactive Capture Cards (moved from Hero, wired directly to the 3 screens) */}
              <div
                className="mt-7 grid max-w-[460px] grid-cols-1 gap-2.5 sm:max-w-none sm:grid-cols-3 lg:max-w-[460px] lg:grid-cols-1"
                role="tablist"
                aria-label="Attendance capture mode"
              >
                {CAPTURE_MODES.map((item, idx) => {
                  const isSelected = item.id === mode;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setModeIndex(idx)}
                      className={cn('niyamo-att-mode-card', isSelected && 'is-active')}
                    >
                      <span
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-white',
                          item.accentBg
                        )}
                      >
                        <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            'text-[14px] font-bold leading-snug',
                            isSelected ? 'text-[#101936]' : 'text-white'
                          )}
                        >
                          {item.cardTitle}
                        </p>
                        <p
                          className={cn(
                            'text-[12.5px] leading-snug',
                            isSelected ? 'text-[#475569]' : 'text-indigo-200/80'
                          )}
                        >
                          {item.cardMeta}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Compact High-Contrast Live Status Line + Auto-Switch Pause/Play */}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setUserPaused((p) => !p)}
                  aria-pressed={userPaused}
                  aria-label={userPaused ? 'Resume auto switch' : 'Pause auto switch'}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/12 text-white transition-colors hover:bg-white hover:text-[#5145E5] cursor-pointer"
                >
                  {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                </button>
                <div className="niyamo-att-badge-row">
                  <span className="niyamo-att-badge niyamo-att-badge-live">
                    <span className="niyamo-att-dot" aria-hidden="true" />
                    {currentMode.status}
                  </span>
                  <span className="niyamo-att-badge niyamo-att-badge-info">
                    <ShieldCheck className="h-3 w-3 text-[#5EEAD4]" aria-hidden="true" />
                    {currentMode.badge}
                  </span>
                  {isHovered && !userPaused && (
                    <span className="text-[11.5px] font-semibold text-[#5EEAD4]">Paused on hover</span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: 3-Screen Layered Crisp Parallax Stage (hover pause strictly on phone screen) */}
            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerLeave={resetPointer}
              className="niyamo-att-stage"
            >
              {CAPTURE_MODES.map((item, idx) => {
                const roleClass = getSlideRole(idx);
                return (
                  <div
                    key={item.id}
                    className={cn('niyamo-att-slide', roleClass)}
                    onMouseEnter={() => setIsHovered(true)}
                    onMouseLeave={() => setIsHovered(false)}
                    onClick={() => {
                      if (idx !== modeIndex) setModeIndex(idx);
                    }}
                    aria-hidden={idx !== modeIndex}
                  >
                    {screens[idx]}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* BAND 3: Light Platform Modules Grid (Responsive Mobile Row -> 2-Col Tablet -> 4-Col Desktop) */}
      <section
        id="modules"
        className="niyamo-modules-light-bg relative scroll-mt-20 overflow-x-clip pt-16 pb-4 sm:pt-20 lg:pt-24 lg:pb-8"
      >
        <div className="relative z-10 mx-auto max-w-[1160px] px-5 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[760px] text-center">
            <span className="niyamo-dual-badge niyamo-badge-indigo">
              <span className="niyamo-dual-chip">Platform Modules</span>
            </span>
            <h2 className="niyamo-section-h2 mt-4 text-[#101936] dark:text-white">
              Every module,{' '}
              <span className="niyamo-modules-gradient-text">working together.</span>
            </h2>
            <p className="niyamo-section-lede mx-auto mt-4 text-[#475569] dark:text-slate-400">
              A fully integrated workforce suite that connects your people, processes, and payroll —
              with zero spreadsheets.
            </p>
          </div>

          {/* 4x2 Responsive Module Cards */}
          <div className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:mt-12 lg:grid-cols-4 lg:gap-5">
            {MODULE_BLOCKS.map((mod) => {
              const Icon = mod.icon;
              return (
                <article key={mod.id} className="niyamo-module-card">
                  <div
                    className="niyamo-module-icon"
                    style={
                      {
                        background: mod.gradient,
                        '--mod-shadow': mod.shadow,
                      } as CSSProperties
                    }
                  >
                    <Icon className="h-5 w-5" strokeWidth={2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[16px] font-bold leading-[1.28] text-[#101936] dark:text-white sm:text-[16.5px]">
                      {mod.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[1.48] text-[#475569] dark:text-slate-400 sm:text-[14.5px]">
                      {mod.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
