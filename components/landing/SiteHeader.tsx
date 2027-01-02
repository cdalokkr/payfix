'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { id: 'attendance', label: 'Attendance', href: '#attendance' },
  { id: 'modules', label: 'Modules', href: '#modules' },
  { id: 'security', label: 'Security', href: '#security' },
  { id: 'faq', label: 'FAQ', href: '#faq' },
];

export function HeaderNav() {
  const [activeId, setActiveId] = useState<string>('');

  useEffect(() => {
    const sections = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      Boolean
    ) as HTMLElement[];

    const updateTopReset = () => {
      if (window.scrollY <= 240) {
        setActiveId('');
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (window.scrollY <= 240) {
          setActiveId('');
          return;
        }
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-25% 0px -45% 0px',
        threshold: [0.1, 0.35, 0.6],
      }
    );

    sections.forEach((sec) => observer.observe(sec));
    window.addEventListener('scroll', updateTopReset, { passive: true });
    updateTopReset();

    return () => {
      window.removeEventListener('scroll', updateTopReset);
      observer.disconnect();
    };
  }, []);

  return (
    <nav aria-label="Primary navigation" className="hidden items-center gap-1.5 lg:flex">
      {NAV_ITEMS.map((item) => {
        const isActive = activeId === item.id;
        return (
          <a
            key={item.id}
            href={item.href}
            aria-current={isActive ? 'true' : undefined}
            className={cn('niyamo-nav-link', isActive && 'is-active')}
          >
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}

interface SiteHeaderProps {
  children: React.ReactNode;
}

export default function SiteHeader({ children }: SiteHeaderProps) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      setScrolled(window.scrollY > 24);
    };

    const onScroll = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <header
      className={cn(
        'niyamo-site-header fixed inset-x-0 top-0 z-50 transition-colors duration-150',
        scrolled
          ? 'is-scrolled bg-[#0E1432] border-b border-white/10 shadow-xs dark:bg-[#090D1A] dark:border-white/10'
          : 'is-idle bg-transparent border-b border-transparent'
      )}
    >
      {children}
    </header>
  );
}
