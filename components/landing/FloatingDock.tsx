'use client';

import { useEffect, useState } from 'react';
import { CalendarCheck2, ScanFace, Wallet, Rocket } from 'lucide-react';
import { cn } from '@/lib/utils';

const DOCK_ITEMS = [
  { id: 'attendance', label: 'Attendance', href: '#attendance', icon: CalendarCheck2 },
  { id: 'modules', label: 'Modules', href: '#modules', icon: ScanFace },
  { id: 'security', label: 'Isolation', href: '#security', icon: Wallet },
  { id: 'get-started', label: 'Get Started', href: '#get-started', icon: Rocket },
];

export default function FloatingDock() {
  const [activeId, setActiveId] = useState<string>('attendance');
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const sections = DOCK_ITEMS.map((item) => document.getElementById(item.id)).filter(
      Boolean
    ) as HTMLElement[];

    const attendanceEl = document.getElementById('attendance');
    const hideTrigger = document.getElementById('dock-hide-zone');

    let rafId = 0;
    const updateVisibility = () => {
      const vh = window.innerHeight;
      const enteredAttendance =
        window.scrollY > 280 &&
        (attendanceEl ? attendanceEl.getBoundingClientRect().top <= vh * 0.85 : false);
      const reachedHideZone = hideTrigger
        ? hideTrigger.getBoundingClientRect().top <= vh * 0.85
        : false;

      setVisible(enteredAttendance && !reachedHideZone);
    };

    const onScrollOrResize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateVisibility);
    };

    // Set initial state on mount (hidden across hero, visible if loaded mid-page)
    updateVisibility();

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    const sectionObserver = new IntersectionObserver(
      (entries) => {
        const visibleEntries = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visibleEntries[0]?.target.id) {
          setActiveId(visibleEntries[0].target.id);
        }
      },
      {
        rootMargin: '-25% 0px -45% 0px',
        threshold: [0.1, 0.35, 0.6],
      }
    );

    sections.forEach((sec) => sectionObserver.observe(sec));

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      sectionObserver.disconnect();
    };
  }, []);

  return (
    <nav
      aria-label="Section quick navigation"
      aria-hidden={!visible}
      className={cn(
        'fixed bottom-5 left-1/2 z-40 hidden -translate-x-1/2 transition-all duration-300 ease-out lg:block',
        visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-[140%] opacity-0'
      )}
    >
      <div className="flex items-center gap-1 rounded-full border border-white/15 bg-[#0E1428]/92 p-1.5 shadow-[0_18px_48px_-12px_rgba(9,13,26,0.58)] backdrop-blur-lg">
        {DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeId === item.id;
          return (
            <a
              key={item.id}
              href={item.href}
              tabIndex={visible ? 0 : -1}
              aria-current={isActive ? 'true' : undefined}
              className={cn(
                'inline-flex items-center gap-2 rounded-full px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors duration-200 sm:px-4',
                isActive
                  ? 'bg-[#5145E5] text-white shadow-[0_6px_18px_-4px_rgba(81,69,229,0.6)]'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{item.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
