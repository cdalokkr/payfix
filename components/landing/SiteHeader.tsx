'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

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
          ? 'is-scrolled bg-white border-b border-slate-200/80 shadow-xs dark:bg-[#090D1A] dark:border-white/10'
          : 'is-idle bg-transparent border-b border-transparent'
      )}
    >
      {children}
    </header>
  );
}
