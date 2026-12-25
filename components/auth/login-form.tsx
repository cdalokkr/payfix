"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { loginSchema, type LoginInput } from "@/lib/validations/auth"
import { ArrowRight, AlertCircle, User } from "lucide-react"
import { motion, AnimatePresence } from "framer-motion"
import Link from "next/link"

import { Input } from "@/components/auth/ui/input"
import { PasswordInput } from "@/components/auth/ui/password-input"
import { Checkbox } from "@/components/auth/ui/checkbox"
import LoginCard from "@/components/auth/LoginCard"
import AuthFooter from "@/components/auth/AuthFooter"
import { trpc } from "@/lib/trpc/client"
import { useToast } from "@/components/auth/ui/Toast"
import { LoginButton } from "@/components/ui/async-button"

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
}

const fadeUp = {
  hidden: { opacity: 0, y: 10 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as const },
  },
}

export function LoginForm() {
  const router = useRouter()
  const utils = trpc.useUtils()
  const { toast } = useToast()
  const [buttonState, setButtonState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const loading = buttonState === 'loading'
  const [authError, setAuthError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string; identifier?: string }>({})
  const requestedReturnPath = typeof window === 'undefined'
    ? null
    : new URLSearchParams(window.location.search).get('next')
  const safeReturnPath = requestedReturnPath?.startsWith('/') && !requestedReturnPath.startsWith('//')
    ? requestedReturnPath
    : null

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isValid, isSubmitted },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    mode: "onChange",
    defaultValues: {
      identifier: "",
      email: "",
      password: "",
    },
  })

  // react-hook-form's watch API is intentionally live and is not React Compiler-memoizable.
  // eslint-disable-next-line react-hooks/incompatible-library
  const remember = watch("remember" as any) || false

  const loginMutation = trpc.auth.login.useMutation({
    onMutate: () => {
      setButtonState('loading')
      setAuthError(null)
      setFieldErrors({})
      // Pre-warm geolocation in background right after submission (if permitted previously)
      if (typeof window !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const coords = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude
            }
            sessionStorage.setItem('mobileUserCoords', JSON.stringify(coords))
            sessionStorage.setItem('mobileGeofenceTimestamp', Date.now().toString())
            console.log('[LoginForm] Geolocation pre-warmed on mutate successfully:', coords)
          },
          (err) => {
            if (err.code === err.PERMISSION_DENIED) {
              console.log('[LoginForm] Geolocation pre-warm on mutate skipped (permission not granted)')
            } else if (err.code === err.TIMEOUT) {
              console.log('[LoginForm] Geolocation pre-warm on mutate timed out (normal on desktop)')
            } else {
              console.log('[LoginForm] Geolocation pre-warm on mutate unavailable:', err.message || err.code)
            }
          },
          { enableHighAccuracy: true, timeout: 4000, maximumAge: 0 }
        )
      }
    },
    onError: (error) => {
      console.log('[LoginForm] Login error:', error)
      setButtonState('error')
      setTimeout(() => setButtonState('idle'), 2000)

      const baseErrorMessage = 'Invalid email/mobile or password'
      const errorData = error.data as { field?: string } | undefined
      const fieldToHighlight = errorData?.field || 'none'

      setAuthError(null)
      setFieldErrors({})

      if (error.data?.code === 'INTERNAL_SERVER_ERROR') {
        setAuthError(error.message)
      } else if (error.data?.code === 'FORBIDDEN') {
        setAuthError(error.message)
        if (typeof window !== 'undefined') {
          localStorage.removeItem('userProfile')
          sessionStorage.removeItem('sessionProfile')
          sessionStorage.removeItem('mobileUserCoords')
          sessionStorage.removeItem('mobileGeofenceTimestamp')
        }
      } else if (fieldToHighlight === 'email' || fieldToHighlight === 'identifier') {
        setFieldErrors({ identifier: error.message || 'Account not found' })
        setAuthError(baseErrorMessage)
      } else if (fieldToHighlight === 'password') {
        setFieldErrors({ password: 'Password not matched' })
        setAuthError(baseErrorMessage)
      } else if (fieldToHighlight === 'both') {
        setFieldErrors({
          identifier: 'Account not found',
          password: 'Password not matched',
        })
        setAuthError(baseErrorMessage)
      } else {
        setAuthError(error.message || baseErrorMessage)
      }
    },
    onSuccess: async (data) => {
      setAuthError(null)
      setFieldErrors({})
      setButtonState('success')

      // If the login mutation discovered a different tenant slug, set the cookie and hard-reload/redirect
      if (data && (data as any).tenantSlug) {
        const discoveredSlug = (data as any).tenantSlug
        console.log('[LoginForm] Discovered user belongs to tenant:', discoveredSlug)
        
        // Set fallback cookie
        document.cookie = `tenant_fallback=${discoveredSlug}; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`
        
        // Use server-provided redirect path (e.g. /setup for pending_setup tenants)
        let redirectPath = (data as any).redirectTo || '/admin'
        if (!((data as any).redirectTo) && data.profile) {
          const isMobileDevice = typeof window !== 'undefined' && /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile/i.test(navigator.userAgent)
          const isPwaStandalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true)
          const isMobileViewport = typeof window !== 'undefined' && (window.innerWidth < 768 || isMobileDevice)

          if (data.profile.role === 'super_admin') {
            redirectPath = '/superadmin'
          } else if (data.profile.role === 'admin') {
            redirectPath = '/admin'
          } else if (data.profile.role === 'moderator') {
            redirectPath = (isMobileViewport && isPwaStandalone) ? '/mobile' : '/moderator'
          } else if (data.profile.role === 'employee') {
            redirectPath = isMobileViewport ? '/mobile' : '/employee'
          }

          if ((data as any).mustChangePassword || data.profile?.must_change_password) {
            redirectPath = '/setup-password'
          }
        }
        if (safeReturnPath && !(data as any).redirectTo && !(data as any).mustChangePassword && !data.profile?.must_change_password) redirectPath = safeReturnPath
        
        const toastDescription = (data as any).redirectTo === '/setup' 
          ? `Setting up your workspace...` 
          : `Switching workspace context to ${discoveredSlug}...`

        toast({
          type: "success",
          title: (data as any).redirectTo === '/setup' ? "Welcome!" : "Signed In Successfully!",
          description: toastDescription,
        })

        setTimeout(() => {
          window.location.href = redirectPath
        }, 800)
        return
      }

      toast({
        type: "success",
        title: "Signed In Successfully!",
        description: "Welcome back to your workspace.",
      })

      console.log('[LoginForm] Login successful, data:', {
        success: data?.success,
        hasProfile: !!data?.profile,
        profileRole: data?.profile?.role,
        warning: (data as any)?.warning
      })

      // Ensure background geolocation is pre-warmed if not already done
      if (typeof window !== 'undefined' && navigator.geolocation && (data?.profile?.role === 'employee' || data?.profile?.role === 'moderator')) {
        const cachedTime = sessionStorage.getItem('mobileGeofenceTimestamp')
        if (!cachedTime || Date.now() - Number(cachedTime) > 10000) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const coords = {
                lat: pos.coords.latitude,
                lng: pos.coords.longitude
              }
              sessionStorage.setItem('mobileUserCoords', JSON.stringify(coords))
              sessionStorage.setItem('mobileGeofenceTimestamp', Date.now().toString())
              console.log('[LoginForm] Geolocation pre-warmed on success successfully:', coords)
            },
            (err) => {
              if (err.code !== err.PERMISSION_DENIED) {
                console.warn('[LoginForm] Geolocation pre-warm on success failed:', err)
              } else {
                console.log('[LoginForm] Geolocation pre-warm on success skipped (permission not granted)')
              }
            },
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
          )
        }
      }

      // Optimized: Pre-populate the tRPC cache for the profile and last session so the dashboard feels instant
      if (data?.profile) {
        utils.profile.get.setData(undefined, data.profile as any)

        // Also pre-populate last session data if available
        if ('lastLogout' in data) {
          utils.profile.getLastSession.setData(undefined, {
            lastLogin: new Date().toISOString(),
            lastLogout: (data as any).lastLogout,
            joinedAt: data.profile.created_at,
            totalActivities: 0,
          })
        }
      }

      let redirectPath = '/admin'

      if (data?.profile) {
        try {
          localStorage.setItem('userProfile', JSON.stringify(data.profile))
          sessionStorage.setItem('sessionProfile', JSON.stringify(data.profile))

          // Preload avatar
          if (data.profile.avatar_url) {
            const existingLink = document.querySelector(`link[href="${data.profile.avatar_url}"]`)
            if (!existingLink) {
              const link = document.createElement('link')
              link.rel = 'preload'
              link.as = 'image'
              link.href = data.profile.avatar_url
              link.setAttribute('fetchpriority', 'high')
              document.head.appendChild(link)
            }
            const img = new Image()
            img.src = data.profile.avatar_url
            img.fetchPriority = 'high'
          }
        } catch (storageError) {
          console.warn('[LoginForm] Failed to store profile in storage:', storageError)
        }

        const isMobileDevice = typeof window !== 'undefined' && /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile/i.test(navigator.userAgent)
        const isPwaStandalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true)
        const isMobileViewport = typeof window !== 'undefined' && (window.innerWidth < 768 || isMobileDevice)

        if (data.profile.role === 'super_admin') {
          redirectPath = '/superadmin'
        } else if (data.profile.role === 'admin') {
          redirectPath = '/admin'
        } else if (data.profile.role === 'moderator') {
          redirectPath = (isMobileViewport && isPwaStandalone) ? '/mobile' : '/moderator'
        } else if (data.profile.role === 'employee') {
          redirectPath = isMobileViewport ? '/mobile' : '/employee'
        } else {
          redirectPath = '/admin'
        }

        if ((data as any).mustChangePassword || data.profile?.must_change_password) {
          redirectPath = '/setup-password'
        }
      }
      if (safeReturnPath && !(data as any).redirectTo && !(data as any).mustChangePassword && !data.profile?.must_change_password) redirectPath = safeReturnPath

      console.log('[LoginForm] Executing fresh clean transition to:', redirectPath)
      if (typeof window !== 'undefined') {
        window.location.replace(redirectPath)
      } else {
        router.replace(redirectPath)
      }
    },
  })

  const onSubmit = async (data: LoginInput) => {
    setAuthError(null)
    setFieldErrors({})

    if (!navigator.onLine) {
      setAuthError('No internet connection. Please check your network and try again.')
      return
    }

    try {
      const idVal = (data.identifier || data.email || '').trim()
      await loginMutation.mutateAsync({
        identifier: idVal,
        email: idVal,
        password: data.password,
      })
    } catch (error) {
      // Handled by onError
    }
  }

  return (
    <LoginCard>
      <motion.div variants={stagger} initial="hidden" animate="show">
        {/* Heading */}
        <motion.div variants={fadeUp} className="mb-7">
          <h2 className="flex items-center gap-2.5 text-[28px] sm:text-[31px] font-bold leading-[1.18] tracking-[-0.025em] text-[#101936] dark:text-white">
            Welcome Back!{" "}
            <motion.span
              animate={{ rotate: [0, 14, -8, 14, 0] }}
              transition={{
                duration: 1.6,
                repeat: Infinity,
                repeatDelay: 3.5,
              }}
              className="inline-block origin-[70%_70%]"
              aria-hidden="true"
            >
              👋
            </motion.span>
          </h2>
          <p className="mt-1.5 text-[13px] text-[#475569] dark:text-slate-400">
            Sign in to your secure NIYAMO workspace.
          </p>
        </motion.div>

        <AnimatePresence>
          {authError && !fieldErrors.email && !fieldErrors.password && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="p-3.5 mb-5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 flex items-center gap-2.5 text-[13px] font-medium text-red-600 dark:text-red-400"
              role="alert"
            >
              <AlertCircle className="h-5 w-5 flex-shrink-0" />
              <span>{authError}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Form */}
        <motion.form
          variants={fadeUp}
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
          noValidate
        >
          <Input
            label="Email or Mobile Number"
            type="text"
            id="login-identifier"
            placeholder="name@company.com or 10-digit mobile"
            icon={<User size={16} />}
            error={fieldErrors.identifier || fieldErrors.email || errors.identifier?.message || errors.email?.message}
            autoComplete="username"
            disabled={loading}
            {...register("identifier")}
          />

          <PasswordInput
            label="Password"
            id="login-password"
            placeholder="Enter your password"
            error={fieldErrors.password || errors.password?.message}
            autoComplete="current-password"
            disabled={loading}
            {...register("password")}
          />

          <div className="flex items-center justify-between pt-1 pb-1">
            <Checkbox
              checked={remember}
              onChange={(checked) => setValue("remember" as any, checked)}
              label="Remember me"
            />
            <Link
              href="#"
              className="text-[14px] font-semibold text-[#5145E5] hover:text-[#3D31D1] transition-colors dark:text-[#818CF8] dark:hover:text-[#A5B4FC]"
            >
              Forgot password?
            </Link>
          </div>

          <LoginButton
            type="submit"
            state={buttonState}
            disabled={isSubmitted && !isValid}
            loadingText="Verifying identity..."
            successText="Access granted!"
            errorText="Invalid credentials"
            className="btn-primary h-[38px] rounded-[10px] text-[14px] font-semibold tracking-[-0.01em] mt-2 group w-full flex items-center justify-center"
            icons={{
              idle: null,
            }}
          >
            <span className="flex items-center justify-center gap-2">
              Sign In
              <ArrowRight
                size={16}
                className="transition-transform duration-300 group-hover:translate-x-1"
              />
            </span>
          </LoginButton>
        </motion.form>

        {/* Footer */}
        <motion.div variants={fadeUp}>
          <AuthFooter
            promptText="Don't have an account?"
            linkText="Sign up"
            href="/signup"
          />
        </motion.div>
      </motion.div>
    </LoginCard>
  )
}