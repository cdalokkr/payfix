import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

export default function HeroShowcase() {
  return (
    <section className="niyamo-home-hero-bg relative overflow-x-clip pt-[112px] pb-16 sm:pt-[128px] sm:pb-20 lg:pt-[144px] lg:pb-24">
      <div
        className="niyamo-hero-dots pointer-events-none absolute inset-x-0 bottom-0 h-[44%]"
        aria-hidden="true"
      />

      <div className="relative z-10 mx-auto max-w-[1160px] px-5 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[980px] text-center">
          {/* Single-pill section badge */}
          <div className="mb-6 flex justify-center">
            <span className="niyamo-dual-badge niyamo-badge-indigo">
              <span className="niyamo-dual-chip">Enterprise Workforce Management Platform</span>
            </span>
          </div>

          {/* 72px Desktop Main Heading (Bricolage Grotesque) */}
          <h1 className="niyamo-hero-h1 text-[#101936] dark:text-white">
            <span className="block">Your workforce, live.</span>
            <span className="niyamo-hero-gradient-text block">
              Your payroll, automated.
            </span>
          </h1>

          {/* Google Sans Lead Paragraph */}
          <p className="niyamo-hero-sub mx-auto mt-6 text-[#475569] dark:text-slate-300">
            Unify 512-d AI face verification, entrance kiosks, GPS geofencing, and eSSL biometric
            terminals—compiled directly into statutory payroll inside isolated tenant workspaces.
          </p>

          {/* Primary & Secondary SaaS CTA Pair (shadow-free primary) */}
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
            <Link href="/signup" className="niyamo-cta-primary w-full sm:w-auto">
              <span>Create Company Workspace</span>
              <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.2} />
            </Link>
            <Link href="/login" className="niyamo-signin-outline w-full sm:w-auto">
              <span>Sign In</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
