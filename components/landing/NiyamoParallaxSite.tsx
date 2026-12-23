/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, X, ShieldCheck, MapPin, Banknote, Cpu, Smartphone, Layers, Users } from 'lucide-react';
import './parallax.css';

type ModalId = 'modules' | 'biometrics' | 'mobility' | 'payroll' | null;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const ALL_LAYER_PATHS = [
  '/parallax/layers/s1-scene-3840.webp',
  '/parallax/layers/s1-mid-3840.webp',
  '/parallax/layers/s1-near-left-3840.webp',
  '/parallax/layers/s1-near-right-3840.webp',
  '/parallax/layers/s2-scene-3840.webp',
  '/parallax/layers/s2-mid-3840.webp',
  '/parallax/layers/s2-near-3840.webp',
  '/parallax/layers/t2-wipe-3840.webp',
  '/parallax/layers/s3-scene-3840.webp',
  '/parallax/layers/s3-mid-3840.webp',
  '/parallax/layers/s3-near-3840.webp',
  '/parallax/layers/t3-wipe-3840.webp',
  '/parallax/layers/s4-scene-3840.webp',
  '/parallax/layers/s4-near-3840.webp',
  '/parallax/layers/s5-scene-3840.webp',
  '/parallax/layers/s5-mid-3840.webp',
  '/parallax/layers/s5-near-left-3840.webp',
  '/parallax/layers/s5-near-right-3840.webp',
];

const PLATFORM_MODALS: Record<Exclude<ModalId, null>, { title: string; cards: Array<{ title: string; detail: string }> }> = {
  modules: {
    title: 'NIYAMO Workforce Cloud Architecture',
    cards: [
      {
        title: 'Multi-Tenant Isolation',
        detail: 'Every company operates inside a dedicated PostgreSQL schema with Row-Level Security, custom subdomain routing, and white-label PWA branding.',
      },
      {
        title: 'AI Face Biometrics & Kiosk',
        detail: '512-d ArcFace ONNX and MediaPipe 3D liveness verify employees on mobile cameras and touchless entrance lobby kiosks.',
      },
      {
        title: 'eSSL & TimeWatch Bridge',
        detail: 'Native ADMS/iClock push and local TCP/SQL sync bridges stream punches directly from physical biometric terminals into daily logs.',
      },
      {
        title: 'Geofencing, Shifts & Roster',
        detail: 'Haversine GPS branch boundaries, overnight Day-1 shift attribution, 15-minute grace buffers, and weekly department duty rosters.',
      },
      {
        title: 'Automated Payroll & PF/ESI',
        detail: 'Monthly attendance compilation, audit-locked payslip generation, statutory EPF/EPS and ESI math, advances, bonuses, and Salary Book ledgers.',
      },
      {
        title: 'Service Desk & Mobile PWA',
        detail: 'Client CRM, SLA complaints, multi-assignee tickets, and an offline-capable Mobile PWA with 6-digit MPIN and WebAuthn unlock.',
      },
    ],
  },
  biometrics: {
    title: 'Biometric Vision & Entrance Kiosk',
    cards: [
      {
        title: '512-d ArcFace + 3D Liveness',
        detail: 'MediaPipe landmark alignment crops canonical 112x112 portraits and extracts 512-d vectors paired with passive anti-spoofing quality checks.',
      },
      {
        title: 'Express Lobby Kiosk Terminal',
        detail: 'Pair lobby tablets with a 6-digit code for continuous 1:N touchless recognition, GPU acceleration badges, and offline punch queueing.',
      },
      {
        title: 'Single-Use Anti-Replay Proofs',
        detail: 'Every verified punch consumes a server-issued cryptographic proof token and logs similarity telemetry for compliance audits.',
      },
      {
        title: 'Photo Approval Queue',
        detail: 'Employees submit updated selfies through the mobile portal while admins review SHA-256 diagnostics before updating biometric templates.',
      },
    ],
  },
  mobility: {
    title: 'Geofencing, Shifts & Hardware Sync',
    cards: [
      {
        title: 'Haversine GPS Branch Fencing',
        detail: 'Define multiple office coordinates and radius thresholds with branch-specific timings, off-days, and holiday closure calendars.',
      },
      {
        title: 'Overnight & Rotational Shifts',
        detail: 'Configure single, multi, or weekly/biweekly/monthly rotational shifts where overnight punches credit cleanly to Day-1.',
      },
      {
        title: 'Department Duty Roster',
        detail: 'Managers allot weekly schedules, track swaps or absences, and call in full or half extra shifts that flow directly into payroll.',
      },
      {
        title: 'Offline Mobile PWA & Hardware',
        detail: 'Dexie IndexedDB queues mobile punches offline while eSSL, TimeWatch, and ZKTeco terminals stream live logs via ADMS/iClock.',
      },
    ],
  },
  payroll: {
    title: 'Automated Payroll, PF/ESI & Salary Book',
    cards: [
      {
        title: 'Versioned Salary Structures',
        detail: 'Maintain Basic, HRA, DA, TA, special allowances, and deductions with effective month/year increment history.',
      },
      {
        title: 'Statutory EPF/EPS & ESIC Rules',
        detail: 'Calculate 12% PF (with Rs.15,000 ceiling and 8.33% EPS split) and 0.75% / 3.25% ESI automatically per company or employee policy.',
      },
      {
        title: 'Monthly Compilation & Audit Lock',
        detail: 'Reconcile leaves, LOP splits, advances, and bulk bonuses, then lock finalized payslip runs against accidental re-compilation.',
      },
      {
        title: 'Salary Book, PDF & Excel Exports',
        detail: 'Record multi-tranche disbursements with idempotency keys and export branded PDF payslips and Excel salary registers.',
      },
    ],
  },
};

export default function NiyamoParallaxSite() {
  const [activeModal, setActiveModal] = useState<ModalId>(null);
  const [loaderReady, setLoaderReady] = useState(false);
  const [isScreenshotMode, setIsScreenshotMode] = useState(false);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  // Stage & Layer DOM refs for zero-rerender 60fps imperative updates
  const s1Ref = useRef<HTMLDivElement | null>(null);
  const s1SceneRef = useRef<HTMLImageElement | null>(null);
  const s1TitleRef = useRef<HTMLDivElement | null>(null);
  const s1MidRef = useRef<HTMLImageElement | null>(null);
  const s1NearLRef = useRef<HTMLImageElement | null>(null);
  const s1NearRRef = useRef<HTMLImageElement | null>(null);

  const s2Ref = useRef<HTMLDivElement | null>(null);
  const s2SceneRef = useRef<HTMLImageElement | null>(null);
  const s2MidRef = useRef<HTMLImageElement | null>(null);
  const s2NearRef = useRef<HTMLImageElement | null>(null);

  const t2WipeRef = useRef<HTMLImageElement | null>(null);

  const s3Ref = useRef<HTMLDivElement | null>(null);
  const s3SceneRef = useRef<HTMLImageElement | null>(null);
  const s3MidRef = useRef<HTMLImageElement | null>(null);
  const s3NearRef = useRef<HTMLImageElement | null>(null);

  const t3WipeRef = useRef<HTMLImageElement | null>(null);

  const s4Ref = useRef<HTMLDivElement | null>(null);
  const s4SceneRef = useRef<HTMLImageElement | null>(null);
  const s4NearRef = useRef<HTMLImageElement | null>(null);

  const t4WipeRef = useRef<HTMLImageElement | null>(null);

  const s5Ref = useRef<HTMLDivElement | null>(null);
  const s5SceneRef = useRef<HTMLImageElement | null>(null);
  const s5MidRef = useRef<HTMLImageElement | null>(null);
  const s5NearLRef = useRef<HTMLImageElement | null>(null);
  const s5NearRRef = useRef<HTMLImageElement | null>(null);

  // Copy beat refs
  const beat2Ref = useRef<HTMLDivElement | null>(null);
  const beat3Ref = useRef<HTMLDivElement | null>(null);
  const beat4Ref = useRef<HTMLDivElement | null>(null);
  const beat5Ref = useRef<HTMLDivElement | null>(null);

  // Pointer parallax state
  const pointerRef = useRef({ targetX: 0, targetY: 0, x: 0, y: 0 });
  const forcedPRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);

  // Open/close native <dialog>
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (activeModal) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [activeModal]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const screenshot = params.get('screenshot') === '1';
    const pQuery = params.get('p');
    const reducedParam = params.get('reducedMotion') === '1';
    const prefersReduced =
      reducedParam ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    reducedMotionRef.current = prefersReduced;
    if (pQuery !== null && pQuery.trim() !== '') {
      const parsed = Number(pQuery);
      if (Number.isFinite(parsed)) {
        forcedPRef.current = clamp01(parsed);
      }
    }

    if (screenshot) {
      setIsScreenshotMode(true);
      setLoaderReady(true);
    }

    const hideOrShowBeat = (el: HTMLElement | null, opacity: number, translateY = 0) => {
      if (!el) return;
      if (opacity <= 0.02) {
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.classList.remove('is-active');
      } else {
        el.style.opacity = opacity.toFixed(3);
        el.style.visibility = 'visible';
        if (opacity > 0.35) el.classList.add('is-active');
        else el.classList.remove('is-active');
      }
      if (el.classList.contains('niyamo-beat-s3') || el.classList.contains('niyamo-beat-s5')) {
        el.style.transform = `translate3d(-50%, ${translateY.toFixed(1)}px, 0)`;
      } else {
        el.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0)`;
      }
    };

    const setLayerTransform = (
      el: HTMLElement | null,
      txPct: number,
      tyPct: number,
      scale = 1,
      pointerMult = 0,
      blurPx = 0
    ) => {
      if (!el) return;
      const px = reducedMotionRef.current ? 0 : pointerRef.current.x * pointerMult;
      const py = reducedMotionRef.current ? 0 : pointerRef.current.y * pointerMult;
      el.style.transform = `translate3d(${(txPct + px).toFixed(3)}%, ${(tyPct + py).toFixed(3)}%, 0) scale(${scale.toFixed(4)})`;
      if (blurPx > 0.2 && !reducedMotionRef.current) {
        el.style.filter = `blur(${blurPx.toFixed(2)}px)`;
      } else {
        el.style.filter = 'none';
      }
    };

    const renderAtProgress = (p: number) => {
      const rm = reducedMotionRef.current;

      // Header visibility: strictly hidden at p = 0 (< 0.03)
      if (headerRef.current) {
        const showHeader = p >= 0.03;
        headerRef.current.classList.toggle('is-visible', showHeader);
        if (showHeader) {
          headerRef.current.removeAttribute('inert');
        } else {
          headerRef.current.setAttribute('inert', '');
        }
        // Switch header contrast tone when entering dark twilight Scene 5
        headerRef.current.classList.toggle('is-dark-scene', p >= 0.82);
      }

      // ---------------------------------------------------------
      // SCENE 1 (0.00 .. 0.21) + TRANSITION 1 (0.14 .. 0.21)
      // ---------------------------------------------------------
      const s1Visible = p < 0.21;
      if (s1Ref.current) {
        s1Ref.current.style.visibility = s1Visible ? 'visible' : 'hidden';
      }
      if (s1Visible) {
        const tLocal = rm ? 0 : clamp01(p / 0.14);
        const t1 = rm ? 0 : clamp01((p - 0.14) / 0.07);

        // Giant Z-sandwiched cover title drifts & fades out early in scroll
        if (s1TitleRef.current) {
          const titleFade = p < 0.03 ? 1 : 1 - smoothstep(0.03, 0.135, p);
          const titleTy = rm ? 0 : -tLocal * 9 - t1 * 12;
          s1TitleRef.current.style.opacity = titleFade.toFixed(3);
          s1TitleRef.current.style.visibility = titleFade <= 0.01 ? 'hidden' : 'visible';
          s1TitleRef.current.style.transform = `translate3d(${(rm ? 0 : -pointerRef.current.x * 0.45).toFixed(3)}%, ${(titleTy + (rm ? 0 : -pointerRef.current.y * 0.45)).toFixed(3)}%, 0)`;
        }

        // z-scene zooms subtly forward
        setLayerTransform(s1SceneRef.current, 0, -tLocal * 1.2, 1 + tLocal * 0.04 + t1 * 0.14, -0.35);
        // z-mid turnstile console shifts faster & tucks downward during transition
        setLayerTransform(s1MidRef.current, tLocal * 1.6, tLocal * 2.5 + t1 * 48, 1 + t1 * 0.18, 0.85);
        // z-near portal mullions part outward left/right
        setLayerTransform(s1NearLRef.current, -tLocal * 2.2 - t1 * 46, 0, 1 + t1 * 0.12, 1.4, t1 * 4);
        setLayerTransform(s1NearRRef.current, tLocal * 2.2 + t1 * 46, 0, 1 + t1 * 0.12, 1.4, t1 * 4);
      }

      // ---------------------------------------------------------
      // SCENE 2 (0.15 .. 0.42) + TRANSITION 2 (0.36 .. 0.42)
      // ---------------------------------------------------------
      const s2Visible = p >= 0.15 && p < 0.42;
      if (s2Ref.current) {
        if (!s2Visible) {
          s2Ref.current.style.visibility = 'hidden';
          s2Ref.current.style.clipPath = 'none';
        } else {
          s2Ref.current.style.visibility = 'visible';
          if (p < 0.21) {
            const openT = smoothstep(0.15, 0.205, p);
            const insetX = Math.max(0, 50 * (1 - openT));
            s2Ref.current.style.clipPath = `inset(0% ${insetX.toFixed(2)}% 0% ${insetX.toFixed(2)}%)`;
          } else {
            s2Ref.current.style.clipPath = 'none';
          }
          const t2 = rm ? 0.5 : clamp01((p - 0.20) / 0.16);
          setLayerTransform(s2SceneRef.current, -1.2 + t2 * 2.4, 0, 1.03, -0.35);
          setLayerTransform(s2MidRef.current, 1.8 - t2 * 3.8, 0.6 - t2 * 0.6, 1.0, 0.9);
          setLayerTransform(s2NearRef.current, 2.6 - t2 * 5.2, 0, 1.02, 1.5);
        }
      }

      // Beat 2 Copy (rest window 0.20 .. 0.365)
      let b2Op = 0;
      if (p >= 0.195 && p < 0.365) {
        if (p < 0.22) b2Op = smoothstep(0.195, 0.22, p);
        else if (p > 0.34) b2Op = 1 - smoothstep(0.34, 0.365, p);
        else b2Op = 1;
      }
      hideOrShowBeat(beat2Ref.current, rm && p >= 0.195 && p < 0.365 ? 1 : b2Op, rm ? 0 : (1 - b2Op) * 14);

      // ---------------------------------------------------------
      // TRANSITION 2 WIPE (0.36 .. 0.42) — Lateral Basalt Pier (Right -> Left)
      // ---------------------------------------------------------
      let t2CenterX = p >= 0.42 ? -20 : 120;
      if (p >= 0.36 && p < 0.42 && !rm) {
        const tw2 = clamp01((p - 0.36) / 0.06);
        const tx = 68 - 136 * tw2; // +68% -> -68%
        t2CenterX = 50 + tx;
        if (t2WipeRef.current) {
          t2WipeRef.current.style.visibility = 'visible';
          t2WipeRef.current.style.transform = `translate3d(${tx.toFixed(3)}%, 0, 0)`;
        }
      } else if (t2WipeRef.current) {
        t2WipeRef.current.style.visibility = 'hidden';
      }

      // ---------------------------------------------------------
      // SCENE 3 (0.36 .. 0.64) + TRANSITION 3 (0.58 .. 0.64)
      // ---------------------------------------------------------
      const s3Visible = rm ? (p >= 0.39 && p < 0.61) : (p >= 0.36 && p < 0.64 && t2CenterX < 100);
      if (s3Ref.current) {
        if (!s3Visible) {
          s3Ref.current.style.visibility = 'hidden';
          s3Ref.current.style.clipPath = 'none';
        } else {
          s3Ref.current.style.visibility = 'visible';
          if (!rm && p < 0.42) {
            const leftClip = Math.max(0, Math.min(100, t2CenterX));
            s3Ref.current.style.clipPath = `inset(0 0 0 ${leftClip.toFixed(2)}%)`;
          } else {
            s3Ref.current.style.clipPath = 'none';
          }
          const t3 = rm ? 0.5 : clamp01((p - 0.42) / 0.16);
          setLayerTransform(s3SceneRef.current, 0, 1.2 - t3 * 2.4, 1.03, -0.35);
          setLayerTransform(s3MidRef.current, -1.2 + t3 * 2.4, 1.8 - t3 * 1.6, 1.0, 0.85);
          setLayerTransform(s3NearRef.current, -t3 * 3.8, -t3 * 2.8, 1.04, 1.45);
        }
      }

      // Beat 3 Copy (rest window 0.415 .. 0.585)
      let b3Op = 0;
      if (p >= 0.415 && p < 0.585) {
        if (p < 0.44) b3Op = smoothstep(0.415, 0.44, p);
        else if (p > 0.56) b3Op = 1 - smoothstep(0.56, 0.585, p);
        else b3Op = 1;
      }
      hideOrShowBeat(beat3Ref.current, rm && p >= 0.415 && p < 0.585 ? 1 : b3Op, rm ? 0 : (1 - b3Op) * 14);

      // ---------------------------------------------------------
      // TRANSITION 3 WIPE (0.58 .. 0.64) — Vertical Beam Tilt (Bottom -> Top)
      // ---------------------------------------------------------
      let t3CenterY = p >= 0.64 ? -20 : 120;
      if (p >= 0.58 && p < 0.64 && !rm) {
        const tw3 = clamp01((p - 0.58) / 0.06);
        const ty = 68 - 136 * tw3; // +68% -> -68%
        t3CenterY = 50 + ty;
        if (t3WipeRef.current) {
          t3WipeRef.current.style.visibility = 'visible';
          t3WipeRef.current.style.transform = `translate3d(0, ${ty.toFixed(3)}%, 0)`;
        }
      } else if (t3WipeRef.current) {
        t3WipeRef.current.style.visibility = 'hidden';
      }

      // ---------------------------------------------------------
      // SCENE 4 (0.58 .. 0.86) + TRANSITION 4 (0.80 .. 0.86)
      // ---------------------------------------------------------
      const s4Visible = rm ? (p >= 0.61 && p < 0.83) : (p >= 0.58 && p < 0.86 && t3CenterY < 100);
      if (s4Ref.current) {
        if (!s4Visible) {
          s4Ref.current.style.visibility = 'hidden';
          s4Ref.current.style.clipPath = 'none';
        } else {
          s4Ref.current.style.visibility = 'visible';
          if (!rm && p < 0.64) {
            const topClip = Math.max(0, Math.min(100, t3CenterY));
            s4Ref.current.style.clipPath = `inset(${topClip.toFixed(2)}% 0 0 0)`;
          } else {
            s4Ref.current.style.clipPath = 'none';
          }
          const t4 = rm ? 0.5 : clamp01((p - 0.64) / 0.16);
          setLayerTransform(s4SceneRef.current, 1.2 - t4 * 2.4, 0, 1.03, -0.35);
          setLayerTransform(s4NearRef.current, -2.5 + t4 * 2.5, 0, 1.02, 1.45);
        }
      }

      // Beat 4 Copy (rest window 0.635 .. 0.805)
      let b4Op = 0;
      if (p >= 0.635 && p < 0.805) {
        if (p < 0.66) b4Op = smoothstep(0.635, 0.66, p);
        else if (p > 0.78) b4Op = 1 - smoothstep(0.78, 0.805, p);
        else b4Op = 1;
      }
      hideOrShowBeat(beat4Ref.current, rm && p >= 0.635 && p < 0.805 ? 1 : b4Op, rm ? 0 : (1 - b4Op) * 14);

      // ---------------------------------------------------------
      // TRANSITION 4 WIPE (0.80 .. 0.86) — Lateral Basalt Pier (Left -> Right)
      // ---------------------------------------------------------
      let t4CenterX = p >= 0.86 ? 120 : -20;
      if (p >= 0.80 && p < 0.86 && !rm) {
        const tw4 = clamp01((p - 0.80) / 0.06);
        const tx = -68 + 136 * tw4; // -68% -> +68%
        t4CenterX = 50 + tx;
        if (t4WipeRef.current) {
          t4WipeRef.current.style.visibility = 'visible';
          t4WipeRef.current.style.transform = `translate3d(${tx.toFixed(3)}%, 0, 0)`;
        }
      } else if (t4WipeRef.current) {
        t4WipeRef.current.style.visibility = 'hidden';
      }

      // ---------------------------------------------------------
      // SCENE 5 (0.80 .. 1.00) — Closing Finale
      // ---------------------------------------------------------
      const s5Visible = rm ? (p >= 0.83) : (p >= 0.80 && t4CenterX > 0);
      if (s5Ref.current) {
        if (!s5Visible) {
          s5Ref.current.style.visibility = 'hidden';
          s5Ref.current.style.clipPath = 'none';
        } else {
          s5Ref.current.style.visibility = 'visible';
          if (!rm && p < 0.86) {
            const rightClip = Math.max(0, Math.min(100, 100 - t4CenterX));
            s5Ref.current.style.clipPath = `inset(0 ${rightClip.toFixed(2)}% 0 0)`;
          } else {
            s5Ref.current.style.clipPath = 'none';
          }
          const t5 = rm ? 0.5 : clamp01((p - 0.86) / 0.14);
          setLayerTransform(s5SceneRef.current, 0, 1.0 - t5 * 1.8, 1.03, -0.35);
          setLayerTransform(s5MidRef.current, 0, 2.0 - t5 * 1.8, 1.0, 0.85);
          setLayerTransform(s5NearLRef.current, -1.8 + t5 * 1.4, 0, 1.02, 1.4);
          setLayerTransform(s5NearRRef.current, 1.8 - t5 * 1.4, 0, 1.02, 1.4);
        }
      }

      // Beat 5 Copy (finale 0.855 .. 1.00)
      let b5Op = 0;
      if (p >= 0.855) {
        b5Op = p < 0.885 ? smoothstep(0.855, 0.885, p) : 1;
      }
      hideOrShowBeat(beat5Ref.current, rm && p >= 0.855 ? 1 : b5Op, rm ? 0 : (1 - b5Op) * 14);
    };

    const getScrollProgress = () => {
      if (forcedPRef.current !== null) return forcedPRef.current;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      return clamp01(window.scrollY / maxScroll);
    };

    // Wait for Beat 0 images, then warm-decode rest
    const beat0Images = [s1SceneRef.current, s1MidRef.current, s1NearLRef.current, s1NearRRef.current].filter(
      Boolean
    ) as HTMLImageElement[];

    let bootDone = false;
    const finishBoot = async () => {
      if (bootDone) return;
      bootDone = true;
      setLoaderReady(true);

      // Warm-decode Scenes 2-5 offscreen after Beat 0 is live
      if (!screenshot) {
        ALL_LAYER_PATHS.slice(4).forEach((src) => {
          const img = new window.Image();
          img.src = src;
          img.decode?.().catch(() => {});
        });
      }

      if (screenshot) {
        // Ensure every image required at forcedP is loaded before marking ready
        const pNow = getScrollProgress();
        renderAtProgress(pNow);
        const visibleImgs = Array.from(document.querySelectorAll<HTMLImageElement>('.niyamo-stage-16-9 img')).filter(
          (img) => window.getComputedStyle(img).visibility !== 'hidden'
        );
        await Promise.all(
          visibleImgs.map(
            (img) =>
              new Promise<void>((resolve) => {
                if (img.complete && img.naturalWidth > 0) return resolve();
                img.addEventListener('load', () => resolve(), { once: true });
                img.addEventListener('error', () => resolve(), { once: true });
                setTimeout(resolve, 6000);
              })
          )
        );
      }

      if (document.fonts?.ready) {
        await document.fonts.ready.catch(() => {});
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document.body.id = 'screenshot-ready';
        });
      });
    };

    if (screenshot) {
      finishBoot();
    } else {
      const bootTimer = setTimeout(finishBoot, 3200);
      Promise.all(
        beat0Images.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete && img.naturalWidth > 0) return resolve();
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            })
        )
      ).then(() => {
        clearTimeout(bootTimer);
        finishBoot();
      });
    }

    // Fine-pointer parallax listener (disabled on coarse pointers & reduced motion)
    const isFinePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches && !prefersReduced && !screenshot;

    const onPointerMove = (e: PointerEvent) => {
      if (!isFinePointer) return;
      pointerRef.current.targetX = ((e.clientX / window.innerWidth) - 0.5) * 1.4;
      pointerRef.current.targetY = ((e.clientY / window.innerHeight) - 0.5) * 1.4;
    };

    if (isFinePointer) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }

    let rafId = 0;
    const tick = () => {
      pointerRef.current.x += (pointerRef.current.targetX - pointerRef.current.x) * 0.08;
      pointerRef.current.y += (pointerRef.current.targetY - pointerRef.current.y) * 0.08;
      renderAtProgress(getScrollProgress());
      if (!screenshot) {
        rafId = requestAnimationFrame(tick);
      }
    };

    renderAtProgress(getScrollProgress());
    if (!screenshot) {
      rafId = requestAnimationFrame(tick);
    }

    const onScroll = () => {
      if (screenshot) return;
      renderAtProgress(getScrollProgress());
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: reducedMotionRef.current ? 'auto' : 'smooth' });
  };

  const modalContent = activeModal ? PLATFORM_MODALS[activeModal] : null;

  return (
    <div className="niyamo-parallax-root">
      {/* Boot Loader */}
      <div
        id="stage-loader"
        className={`niyamo-stage-loader ${loaderReady ? 'is-ready' : ''}`}
        style={isScreenshotMode ? { display: 'none' } : undefined}
        aria-hidden={loaderReady}
      >
        <img
          src="/logo.png"
          alt="NIYAMO"
          className="h-14 w-14 rounded-2xl object-contain shadow-xl shadow-blue-500/20"
        />
        <div className="niyamo-loader-wordmark">NIYAMO</div>
        <div className="niyamo-loader-bar">
          <div className="niyamo-loader-fill" />
        </div>
      </div>

      {/* Minimal Bar-Free Corner Header (Hidden at p = 0) */}
      <header ref={headerRef} className="niyamo-corner-header">
        <button type="button" onClick={scrollToTop} className="niyamo-brand-anchor brand-mark">
          <img
            src="/logo.png"
            alt="NIYAMO"
            className="h-6 w-6 shrink-0 rounded-md object-contain"
          />
          <span>NIYAMO</span>
        </button>
        <div className="niyamo-corner-actions">
          <button type="button" onClick={() => setActiveModal('modules')} className="niyamo-glass-btn">
            <Layers className="h-3.5 w-3.5" />
            <span className="hide-mobile">Modules</span>
          </button>
          <Link href="/login" className="niyamo-glass-btn">
            <span>Sign In</span>
          </Link>
          <Link href="/signup" className="niyamo-solid-btn">
            <span>Create Workspace</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {/* Fixed Full-Viewport 4K Multi-Plane Stage */}
      <div className="niyamo-stage-viewport">
        <div className="niyamo-stage-16-9">
          {/* SCENE 1: Opening Cover — Z-Sandwiched "NIYAMO" */}
          <div ref={s1Ref} className="niyamo-scene" style={{ zIndex: 10 }}>
            <img
              ref={s1SceneRef}
              src="/parallax/layers/s1-scene-3840.webp"
              alt="Sunlit modern corporate headquarters lobby"
              className="niyamo-layer"
              style={{ zIndex: 1 }}
            />
            <div ref={s1TitleRef} className="niyamo-cover-title-wrap">
              <h1 className="niyamo-cover-title cover-title">NIYAMO</h1>
            </div>
            <img
              ref={s1MidRef}
              src="/parallax/layers/s1-mid-3840.webp"
              alt="Basalt biometric entrance turnstile console"
              className="niyamo-layer"
              style={{ zIndex: 3 }}
            />
            <img
              ref={s1NearLRef}
              src="/parallax/layers/s1-near-left-3840.webp"
              alt="Left architectural portal mullion"
              className="niyamo-layer"
              style={{ zIndex: 4 }}
            />
            <img
              ref={s1NearRRef}
              src="/parallax/layers/s1-near-right-3840.webp"
              alt="Right architectural portal mullion"
              className="niyamo-layer"
              style={{ zIndex: 4 }}
            />
          </div>

          {/* SCENE 2: Biometric Attendance & Express Kiosk */}
          <div ref={s2Ref} className="niyamo-scene" style={{ zIndex: 12 }}>
            <img
              ref={s2SceneRef}
              src="/parallax/layers/s2-scene-3840.webp"
              alt="Minimalist limestone enterprise lobby and sunlit glass corridor"
              className="niyamo-layer"
              style={{ zIndex: 1 }}
            />
            <img
              ref={s2MidRef}
              src="/parallax/layers/s2-mid-3840.webp"
              alt="Freestanding facial recognition biometric kiosk"
              className="niyamo-layer"
              style={{ zIndex: 2 }}
            />
            <img
              ref={s2NearRef}
              src="/parallax/layers/s2-near-3840.webp"
              alt="Architectural bronze partition and frosted glass"
              className="niyamo-layer"
              style={{ zIndex: 3 }}
            />
          </div>

          {/* TRANSITION 2 WIPE: Vertical Basalt Pier */}
          <img
            ref={t2WipeRef}
            src="/parallax/layers/t2-wipe-3840.webp"
            alt=""
            className="niyamo-wipe-layer"
            style={{ zIndex: 15 }}
          />

          {/* SCENE 3: GPS Geofencing, Shifts & Duty Roster */}
          <div ref={s3Ref} className="niyamo-scene" style={{ zIndex: 16 }}>
            <img
              ref={s3SceneRef}
              src="/parallax/layers/s3-scene-3840.webp"
              alt="Modern interconnected corporate campus in morning light"
              className="niyamo-layer"
              style={{ zIndex: 1 }}
            />
            <img
              ref={s3MidRef}
              src="/parallax/layers/s3-mid-3840.webp"
              alt="Travertine stone architectural terrace parapet"
              className="niyamo-layer"
              style={{ zIndex: 2 }}
            />
            <img
              ref={s3NearRef}
              src="/parallax/layers/s3-near-3840.webp"
              alt="Architectural charcoal steel brise-soleil overhang"
              className="niyamo-layer"
              style={{ zIndex: 3 }}
            />
          </div>

          {/* TRANSITION 3 WIPE: Horizontal Basalt Beam */}
          <img
            ref={t3WipeRef}
            src="/parallax/layers/t3-wipe-3840.webp"
            alt=""
            className="niyamo-wipe-layer"
            style={{ zIndex: 19 }}
          />

          {/* SCENE 4: Automated Payroll, Statutory PF/ESI & Salary Book */}
          <div ref={s4Ref} className="niyamo-scene" style={{ zIndex: 20 }}>
            <img
              ref={s4SceneRef}
              src="/parallax/layers/s4-scene-3840.webp"
              alt="Executive finance studio with oak table and pale plaster wall"
              className="niyamo-layer"
              style={{ zIndex: 1 }}
            />
            <img
              ref={s4NearRef}
              src="/parallax/layers/s4-near-3840.webp"
              alt="Bronze and frosted glass studio window reveal"
              className="niyamo-layer"
              style={{ zIndex: 2 }}
            />
          </div>

          {/* TRANSITION 4 WIPE: Lateral Basalt Pier into Twilight */}
          <img
            ref={t4WipeRef}
            src="/parallax/layers/t2-wipe-3840.webp"
            alt=""
            className="niyamo-wipe-layer"
            style={{ zIndex: 23 }}
          />

          {/* SCENE 5: Closing Finale — Multi-Tenant Workforce Cloud */}
          <div ref={s5Ref} className="niyamo-scene" style={{ zIndex: 24 }}>
            <img
              ref={s5SceneRef}
              src="/parallax/layers/s5-scene-3840.webp"
              alt="Grand corporate glass atrium overlooking twilight indigo sky"
              className="niyamo-layer"
              style={{ zIndex: 1 }}
            />
            <img
              ref={s5MidRef}
              src="/parallax/layers/s5-mid-3840.webp"
              alt="Dark twilight stone balustrade"
              className="niyamo-layer"
              style={{ zIndex: 2 }}
            />
            <img
              ref={s5NearLRef}
              src="/parallax/layers/s5-near-left-3840.webp"
              alt="Left dark bronze atrium column"
              className="niyamo-layer"
              style={{ zIndex: 3 }}
            />
            <img
              ref={s5NearRRef}
              src="/parallax/layers/s5-near-right-3840.webp"
              alt="Right dark bronze atrium column"
              className="niyamo-layer"
              style={{ zIndex: 3 }}
            />
          </div>
        </div>
      </div>

      {/* Copy Beats Overlay — Strictly Anchored in Verified Calm Pockets */}
      <div className="niyamo-copy-layer">
        {/* Beat 2 */}
        <section ref={beat2Ref} className="niyamo-beat niyamo-beat-s2" aria-label="Biometric Verification">
          <h2 className="niyamo-headline">Verify identity in a single glance</h2>
          <p className="niyamo-body">
            Touchless 512-d facial matching pairs with passive 3D liveness across lobby kiosks and mobile cameras. Every punch records a verified session in milliseconds without shared hardware queues.
          </p>
          <div className="niyamo-beat-actions">
            <Link href="/kiosk" className="niyamo-cta-dark">
              <span>Launch Kiosk</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button type="button" onClick={() => setActiveModal('biometrics')} className="niyamo-cta-outline-dark">
              <ShieldCheck className="h-4 w-4" />
              <span>Biometric Specs</span>
            </button>
          </div>
        </section>

        {/* Beat 3 */}
        <section ref={beat3Ref} className="niyamo-beat niyamo-beat-s3" aria-label="Geofencing and Shifts">
          <h2 className="niyamo-headline">Every branch, shift, and route aligned</h2>
          <p className="niyamo-body">
            Haversine GPS boundaries validate branch check-ins while overnight shifts credit hours cleanly to day one. Mobile teams punch offline and sync automatically with eSSL and TimeWatch terminals.
          </p>
          <div className="niyamo-beat-actions">
            <button type="button" onClick={() => setActiveModal('mobility')} className="niyamo-cta-dark">
              <MapPin className="h-4 w-4" />
              <span>Explore Shifts &amp; Geofence</span>
            </button>
            <Link href="/mobile" className="niyamo-cta-outline-dark">
              <Smartphone className="h-4 w-4" />
              <span>Mobile PWA</span>
            </Link>
          </div>
        </section>

        {/* Beat 4 */}
        <section ref={beat4Ref} className="niyamo-beat niyamo-beat-s4" aria-label="Automated Payroll">
          <h2 className="niyamo-headline">Attendance compiled straight into payslips</h2>
          <p className="niyamo-body">
            Approved leaves, advances, bonuses, and statutory EPF and ESI rules calculate automatically without spreadsheets. Audit-locked salary runs export directly to branded PDF payslips and Excel registers.
          </p>
          <div className="niyamo-beat-actions">
            <button type="button" onClick={() => setActiveModal('payroll')} className="niyamo-cta-dark">
              <Banknote className="h-4 w-4" />
              <span>Payroll &amp; Statutory</span>
            </button>
            <Link href="/login" className="niyamo-cta-outline-dark">
              <span>Open Admin Portal</span>
            </Link>
          </div>
        </section>

        {/* Beat 5 (Finale) */}
        <section ref={beat5Ref} className="niyamo-beat niyamo-beat-s5" aria-label="Workspace Launch">
          <h2 className="niyamo-headline">One isolated workspace for every company</h2>
          <p className="niyamo-body">
            Provision dedicated PostgreSQL schemas, white-label branding, hardware biometric sync, and role portals for admins, HR moderators, and employees in minutes.
          </p>
          <div className="niyamo-beat-actions">
            <Link href="/signup" className="niyamo-cta-light">
              <span>Create Company Workspace</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/login" className="niyamo-cta-outline-light">
              <Users className="h-4 w-4" />
              <span>Sign In</span>
            </Link>
            <button type="button" onClick={() => setActiveModal('modules')} className="niyamo-cta-outline-light">
              <Cpu className="h-4 w-4" />
              <span>All Modules</span>
            </button>
          </div>
        </section>
      </div>

      {/* Scroll Height Spacer */}
      <div className="niyamo-scroll-track" aria-hidden="true" />

      {/* Native <dialog> Details Sheet */}
      <dialog
        ref={dialogRef}
        className="niyamo-dialog"
        onClose={() => setActiveModal(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setActiveModal(null);
        }}
      >
        {modalContent && (
          <div>
            <div className="niyamo-dialog-head">
              <h3 className="niyamo-dialog-title">{modalContent.title}</h3>
              <button
                type="button"
                className="niyamo-dialog-close"
                onClick={() => setActiveModal(null)}
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="niyamo-dialog-body">
              <div className="niyamo-modal-grid">
                {modalContent.cards.map((card) => (
                  <div key={card.title} className="niyamo-modal-card">
                    <h4>{card.title}</h4>
                    <p>{card.detail}</p>
                  </div>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
                <Link href="/kiosk" className="niyamo-cta-outline-dark" onClick={() => setActiveModal(null)}>
                  <span>Entrance Kiosk</span>
                </Link>
                <Link href="/login" className="niyamo-cta-outline-dark" onClick={() => setActiveModal(null)}>
                  <span>Sign In</span>
                </Link>
                <Link href="/signup" className="niyamo-cta-dark" onClick={() => setActiveModal(null)}>
                  <span>Create Workspace</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
