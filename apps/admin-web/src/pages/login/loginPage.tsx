import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff, X } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { z } from 'zod'

import { authApi } from '@/api/authApi'
import { Spinner } from '@/components/admin'
import { ROUTES } from '@/router/config/routePaths'
import { useAuthStore } from '@/stores/authStore'
import {
  loadRememberUsername,
  loadSavedUsername,
  persistLoginUsername,
} from '@/utils/loginPreferences'

function createLoginSchema(t: (key: string) => string) {
  return z.object({
    username: z.string().min(1, t('errors.usernameRequired')),
    password: z.string().min(1, t('errors.passwordRequired')),
    rememberUsername: z.boolean(),
  })
}

type LoginFormValues = z.infer<ReturnType<typeof createLoginSchema>>

/** V4 表单控件：44 高（触控目标）、6px 圆角、走 admin token；焦点环用全站 admin-focus-ring。 */
const LOGIN_FIELD_CLASS =
  'admin-focus-ring h-11 w-full rounded-md border border-admin bg-admin-surface pl-3 text-v5-base text-admin outline-none transition placeholder:text-admin-muted focus:border-primary aria-[invalid=true]:border-danger'

const LOGIN_ICON_BUTTON_CLASS =
  'admin-focus-ring inline-flex h-11 w-11 items-center justify-center rounded-md text-admin-muted transition hover:text-admin'

export function LoginPage() {
  const navigate = useNavigate()
  const { t } = useTranslation('login')
  const loginSchema = createLoginSchema(t)
  const setToken = useAuthStore((state) => state.setToken)
  const loadCurrentUser = useAuthStore((state) => state.loadCurrentUser)
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: loadSavedUsername(),
      password: '',
      rememberUsername: loadRememberUsername(),
    },
  })

  const usernameValue = useWatch({ control, name: 'username' })
  const passwordValue = useWatch({ control, name: 'password' })

  async function onSubmit(values: LoginFormValues) {
    setSubmitting(true)
    try {
      const { accessToken } = await authApi.login({
        username: values.username,
        password: values.password,
      })
      setToken(accessToken)
      persistLoginUsername(values.username, values.rememberUsername)

      const loaded = await loadCurrentUser()
      if (!loaded) {
        toast.error(t('errors.profileLoadFailed'))
        return
      }

      navigate(ROUTES.apps.sites, { replace: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : t('errors.generic')
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-login-page relative flex min-h-screen items-center justify-center overflow-hidden px-4">
      <LoginOceanBackground />

      {/* V4（FE-1g）：卡片走 V4 亮色 token；像素海洋场景作为品牌背景保留 */}
      <div
        className="relative z-10 w-full max-w-sm rounded-v4-md border border-admin bg-card/95 p-7 shadow-admin-overlay backdrop-blur-md"
        data-testid="login-card"
      >
        <div className="mb-7">
          <p className="flex items-center gap-2 text-v5-label font-medium uppercase tracking-wide text-admin-muted">
            <span className="inline-block h-[18px] w-[18px] rounded-v4-xs bg-primary" aria-hidden />
            {t('kicker')}
          </p>
          <h1 className="mt-3 text-v5-title font-semibold tracking-tight text-admin">{t('title')}</h1>
          <p className="mt-1.5 text-v5-base text-admin-muted">{t('description')}</p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div>
            <label htmlFor="username" className="mb-1.5 block text-v5-base font-medium text-admin">
              {t('fields.username')}
            </label>
            <div className="relative">
              <input
                id="username"
                type="text"
                autoComplete="username"
                aria-invalid={errors.username ? true : undefined}
                className={LOGIN_FIELD_CLASS + ' pr-11'}
                {...register('username')}
              />
              {usernameValue ? (
                <button
                  type="button"
                  aria-label={t('actions.clearUsername')}
                  onClick={() => setValue('username', '', { shouldValidate: true })}
                  className={'absolute inset-y-0 right-0 ' + LOGIN_ICON_BUTTON_CLASS}
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            {errors.username ? <p className="mt-1.5 text-v5-sm text-danger-emphasis">{errors.username.message}</p> : null}
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-v5-base font-medium text-admin">
              {t('fields.password')}
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                aria-invalid={errors.password ? true : undefined}
                className={LOGIN_FIELD_CLASS + ' pr-[5.5rem]'}
                {...register('password')}
              />
              <div className="absolute inset-y-0 right-0 flex items-center">
                {passwordValue ? (
                  <button
                    type="button"
                    aria-label={t('actions.clearPassword')}
                    onClick={() => setValue('password', '', { shouldValidate: true })}
                    className={LOGIN_ICON_BUTTON_CLASS}
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label={showPassword ? t('actions.hidePassword') : t('actions.showPassword')}
                  onClick={() => setShowPassword((value) => !value)}
                  className={LOGIN_ICON_BUTTON_CLASS}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {errors.password ? <p className="mt-1.5 text-v5-sm text-danger-emphasis">{errors.password.message}</p> : null}
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-v5-base text-admin-muted">
            <input type="checkbox" className="admin-v4-checkbox" {...register('rememberUsername')} />
            <span>{t('fields.rememberUsername')}</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="admin-focus-ring flex h-11 w-full items-center justify-center gap-2 rounded-md bg-admin-primary px-4 text-v5-base font-medium text-admin-on-primary transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? <Spinner /> : null}
            {submitting ? t('actions.submitting') : t('actions.submit')}
          </button>
        </form>
      </div>
    </div>
  )
}

/* ——————————————————————————————————————————
 * 海洋像素背景（本文件内聚，无外部资源）
 * —————————————————————————————————————————— */

function LoginOceanBackground() {
  return (
    <div className="login-pixel-ocean pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <style>{oceanStyles}</style>

      {/* 天空 */}
      <div
        className="absolute inset-x-0 top-0 h-[24%]"
        style={{
          background: 'linear-gradient(180deg, rgb(var(--login-sky-1)) 0%, rgb(var(--login-sky-2)) 40%, rgb(var(--login-sky-3)) 75%, rgb(var(--login-sky-4)) 100%)',
        }}
      />

      {/* 太阳 + 水面反光 */}
      <div
        className="absolute left-[11%] top-[7%] h-3 w-3 bg-[rgb(var(--login-sun))] sm:h-4 sm:w-4"
        style={{
          imageRendering: 'pixelated',
          boxShadow: '12px 0 0 rgb(var(--login-sun)), 0 12px 0 rgb(var(--login-sun)), 12px 12px 0 rgb(var(--login-sun)), 6px 6px 0 rgb(var(--login-sun-glow))',
        }}
      />
      <div
        className="ocean-sun-shimmer absolute left-[11%] top-[19%] h-2 w-3 opacity-60 sm:w-4"
        style={{
          imageRendering: 'pixelated',
          background: 'repeating-linear-gradient(180deg, rgb(var(--login-sun-shimmer)) 0 4px, transparent 4px 8px)',
        }}
      />

      <PixelCloud className="left-[26%] top-[5%] opacity-95" large />
      <PixelCloud className="left-[48%] top-[9%] scale-90 opacity-80" />
      <PixelCloud className="right-[8%] top-[6%] scale-75 opacity-85" />
      <PixelCloud className="right-[28%] top-[12%] scale-110 opacity-70" />

      <PixelSeagull className="left-[62%] top-[11%]" />
      <PixelSeagull className="left-[78%] top-[8%]" small delay />

      {/* 远岛剪影 */}
      <div
        className="absolute bottom-[76%] left-[55%] h-8 w-24 opacity-50 sm:w-32"
        style={{
          imageRendering: 'pixelated',
          background: 'rgb(var(--login-island))',
          clipPath: 'polygon(0 100%, 15% 55%, 35% 70%, 50% 40%, 68% 62%, 85% 35%, 100% 50%, 100% 100%)',
        }}
      />

      {/* 海水主体 */}
      <div
        className="absolute inset-x-0 bottom-0 top-[20%]"
        style={{
          background:
            'linear-gradient(180deg, rgb(var(--login-sea-1)) 0%, rgb(var(--login-sea-2)) 18%, rgb(var(--login-sea-3)) 38%, rgb(var(--login-sea-4)) 58%, rgb(var(--login-sea-5)) 78%, rgb(var(--login-sea-6)) 100%)',
        }}
      />

      {/* 水下光束 */}
      <div className="ocean-light-ray absolute left-[8%] top-[24%] h-[50%] w-8 opacity-20" />
      <div className="ocean-light-ray absolute left-[28%] top-[26%] h-[45%] w-6 opacity-15" style={{ animationDelay: '2s' }} />
      <div className="ocean-light-ray absolute right-[18%] top-[25%] h-[48%] w-10 opacity-18" style={{ animationDelay: '4s' }} />

      <div
        className="ocean-caustics absolute inset-x-0 bottom-0 top-[22%] opacity-30"
        style={{
          backgroundImage: `
            repeating-linear-gradient(105deg, transparent 0 14px, rgb(var(--login-foam) / 0.1) 14px 16px, transparent 16px 32px),
            repeating-linear-gradient(-75deg, transparent 0 20px, rgb(var(--login-foam) / 0.06) 20px 22px, transparent 22px 40px)
          `,
          backgroundSize: '56px 56px, 72px 72px',
        }}
      />

      {/* 波浪 */}
      <div className="ocean-wave ocean-wave--back absolute inset-x-0 top-[17%] h-7 opacity-45" />
      <div className="ocean-wave ocean-wave--mid absolute inset-x-0 top-[19%] h-5 opacity-60" />
      <div className="ocean-wave ocean-wave--front absolute inset-x-0 top-[21%] h-4 opacity-85" />
      <div className="ocean-wave ocean-wave--foam absolute inset-x-0 top-[22%] h-2 opacity-70" />

      {/* 远景暗礁 */}
      <div
        className="absolute bottom-[32%] left-[5%] h-6 w-14 rounded-sm bg-[rgb(var(--login-reef))] opacity-70"
        style={{ imageRendering: 'pixelated' }}
      />
      <div
        className="absolute bottom-[28%] right-[12%] h-8 w-20 rounded-sm bg-[rgb(var(--login-reef))] opacity-55"
        style={{ imageRendering: 'pixelated' }}
      />

      {/* 鱼群 */}
      <PixelFish className="left-[8%] top-[34%]" color="rgb(var(--login-fish-1))" flip />
      <PixelFish className="left-[32%] top-[42%]" color="rgb(var(--login-fish-2))" scale={0.9} />
      <PixelFish className="left-[55%] top-[36%]" color="rgb(var(--login-fish-3))" flip />
      <PixelFish className="right-[10%] top-[48%]" color="rgb(var(--login-fish-4))" />
      <PixelFish className="left-[22%] top-[58%]" color="rgb(var(--login-fish-5))" flip scale={0.75} />
      <PixelFish className="right-[28%] top-[62%]" color="rgb(var(--login-fish-6))" scale={0.8} />

      <PixelJellyfish className="left-[68%] top-[40%]" />
      <PixelJellyfish className="left-[14%] top-[52%]" small delay />

      {/* 气泡 */}
      <PixelBubbles className="left-[16%] bottom-[30%]" count={5} />
      <PixelBubbles className="left-[42%] bottom-[38%]" count={4} delay />
      <PixelBubbles className="right-[20%] bottom-[32%]" count={6} delay />
      <PixelBubbles className="right-[38%] bottom-[45%]" count={3} />

      {/* 海草丛 */}
      <PixelSeaweed className="left-[4%] bottom-[13%]" tall />
      <PixelSeaweed className="left-[12%] bottom-[12%]" />
      <PixelSeaweed className="left-[22%] bottom-[11%]" tall />
      <PixelSeaweed className="right-[6%] bottom-[12%]" tall />
      <PixelSeaweed className="right-[16%] bottom-[11%]" />
      <PixelSeaweed className="right-[26%] bottom-[10%]" tall />

      {/* 浮标 */}
      <PixelBuoy className="left-[48%] top-[23%]" />

      {/* 海底 */}
      <div className="absolute bottom-0 left-0 right-0 h-[13%] min-h-[68px] bg-[rgb(var(--login-sand-1))]" />
      <div className="absolute bottom-0 left-0 right-0 h-2 bg-[rgb(var(--login-sand-2))]" />
      <div
        className="absolute bottom-[13%] left-0 right-0 h-4 opacity-45"
        style={{
          backgroundImage:
            'repeating-linear-gradient(90deg, rgb(var(--login-sand-2)) 0 8px, rgb(var(--login-sand-1)) 8px 16px, rgb(var(--login-sand-3)) 16px 24px, rgb(var(--login-sand-4)) 24px 32px)',
          backgroundSize: '32px 8px',
          imageRendering: 'pixelated',
        }}
      />

      {/* 珊瑚、贝壳、海星 */}
      <PixelCoral className="left-[8%] bottom-[14%]" variant="pink" />
      <PixelCoral className="left-[32%] bottom-[13%]" variant="orange" />
      <PixelCoral className="left-[58%] bottom-[14%]" variant="teal" />
      <PixelCoral className="right-[14%] bottom-[13%]" variant="pink" />
      <PixelShell className="left-[20%] bottom-[13%]" />
      <PixelShell className="right-[32%] bottom-[12%]" flip />
      <PixelStarfish className="right-[8%] bottom-[13%]" />
      <PixelStarfish className="left-[44%] bottom-[12%]" small />

      {/* 水面下暗部 + 像素格 + 暗角 */}
      <div className="absolute inset-x-0 top-[20%] h-16 bg-gradient-to-b from-foreground/10 to-transparent" />
      <div
        className="absolute inset-0 opacity-[0.055]"
        style={{
          backgroundImage: `
            linear-gradient(to right, rgb(var(--login-grid)) 1px, transparent 1px),
            linear-gradient(to bottom, rgb(var(--login-grid)) 1px, transparent 1px)
          `,
          backgroundSize: '8px 8px',
          imageRendering: 'pixelated',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 78% 68% at 50% 40%, transparent 0%, rgb(var(--login-vignette) / 0.5) 100%)',
        }}
      />
    </div>
  )
}

function PixelCloud({ className, large }: { className?: string; large?: boolean }) {
  const p = large ? 'h-2.5 w-2.5 bg-card/95 sm:h-3 sm:w-3' : 'h-2 w-2 bg-card/95 sm:h-2.5 sm:w-2.5'
  return (
    <div className={`absolute ${className ?? ''}`} style={{ imageRendering: 'pixelated' }}>
      <div className="flex">
        <span className={`${p} opacity-0`} />
        <span className={p} />
        <span className={p} />
        <span className={p} />
        <span className={`${p} opacity-0`} />
      </div>
      <div className="flex">
        <span className={p} />
        <span className={p} />
        <span className={p} />
        <span className={p} />
        <span className={p} />
      </div>
      {large ? (
        <div className="flex">
          <span className={`${p} opacity-0`} />
          <span className={p} />
          <span className={p} />
          <span className={`${p} opacity-0`} />
        </div>
      ) : null}
    </div>
  )
}

function PixelSeagull({ className, small, delay }: { className?: string; small?: boolean; delay?: boolean }) {
  const p = small ? 'h-1.5 w-1.5' : 'h-2 w-2'
  return (
    <div
      className={`ocean-seagull absolute ${className ?? ''}`}
      style={{ imageRendering: 'pixelated', animationDelay: delay ? '1.5s' : '0s' }}
    >
      <div className="flex">
        <span className={`${p} bg-card`} />
        <span className={`${p} bg-card opacity-0`} />
        <span className={`${p} bg-card`} />
      </div>
      <div className="flex">
        <span className={`${p} bg-foreground`} />
        <span className={`${p} bg-card`} />
        <span className={`${p} bg-foreground`} />
      </div>
    </div>
  )
}

function PixelFish({
  className,
  color,
  flip,
  scale = 1,
}: {
  className?: string
  color: string
  flip?: boolean
  scale?: number
}) {
  const p = 'absolute h-2 w-2 sm:h-2.5 sm:w-2.5'
  return (
    <div
      className={`absolute ${className ?? ''}`}
      style={{
        imageRendering: 'pixelated',
        transform: `${flip ? 'scaleX(-1)' : ''} scale(${scale})`,
      }}
    >
      <div className="ocean-fish-swim relative h-6 w-8">
      <span className={p} style={{ left: 0, top: 8, backgroundColor: color }} />
      <span className={p} style={{ left: 8, top: 8, backgroundColor: color }} />
      <span className={p} style={{ left: 16, top: 8, backgroundColor: color }} />
      <span className={p} style={{ left: 24, top: 0, backgroundColor: color }} />
      <span className={p} style={{ left: 8, top: 0, backgroundColor: color }} />
      <span className="absolute h-1 w-1 bg-primary" style={{ left: 20, top: 2 }} />
      </div>
    </div>
  )
}

function PixelJellyfish({ className, small, delay }: { className?: string; small?: boolean; delay?: boolean }) {
  const head = small ? 'h-2 w-3' : 'h-3 w-4'
  return (
    <div
      className={`ocean-jelly-drift absolute ${className ?? ''}`}
      style={{ imageRendering: 'pixelated', animationDelay: delay ? '2s' : '0s' }}
    >
      <span className={`${head} block rounded-sm bg-[rgb(var(--login-jelly))]/80`} />
      <span className="mt-0.5 block h-2 w-0.5 bg-[rgb(var(--login-jelly-tentacle))]/60" />
      <span className="ml-1 -mt-2 block h-2 w-0.5 bg-[rgb(var(--login-jelly-tentacle))]/50" />
      <span className="ml-2 -mt-2 block h-2 w-0.5 bg-[rgb(var(--login-jelly-tentacle))]/50" />
    </div>
  )
}

function PixelBubbles({ className, count = 4, delay }: { className?: string; count?: number; delay?: boolean }) {
  const sizes = ['h-1 w-1', 'h-1.5 w-1.5', 'h-2 w-2', 'h-1 w-1', 'h-2.5 w-2.5', 'h-1.5 w-1.5']
  return (
    <div className={`absolute flex gap-2 sm:gap-3 ${className ?? ''}`}>
      {sizes.slice(0, count).map((size, i) => (
        <span
          key={i}
          className={`ocean-bubble rounded-sm border border-primary-foreground/40 bg-primary-foreground/20 ${size}`}
          style={{
            animationDelay: `${(delay ? 1.5 : 0) + i * 0.55}s`,
            imageRendering: 'pixelated',
          }}
        />
      ))}
    </div>
  )
}

function PixelSeaweed({ className, tall }: { className?: string; tall?: boolean }) {
  const h = tall ? 'h-4 w-2 sm:h-5' : 'h-2 w-2 sm:h-3'
  // FE-6a：原先这里把 hex 直接拼进 className（无 bg- 前缀），颜色从未生效；为保持视觉不变移除。
  // 若要给海草上色属视觉变更，待 owner 看图决定。
  return (
    <div className={`absolute flex items-end gap-px ${className ?? ''}`} style={{ imageRendering: 'pixelated' }}>
      <span className={`${h} ocean-seaweed-sway`} />
      <span className={`${h} ocean-seaweed-sway`} style={{ animationDelay: '0.4s' }} />
      <span className={`${h} ocean-seaweed-sway`} style={{ animationDelay: '0.8s' }} />
      {tall ? <span className={`${h} ocean-seaweed-sway`} style={{ animationDelay: '1.1s' }} /> : null}
    </div>
  )
}

function PixelBuoy({ className }: { className?: string }) {
  const p = 'h-2 w-2 sm:h-2.5 sm:w-2.5'
  return (
    <div className={`ocean-buoy-bob absolute ${className ?? ''}`} style={{ imageRendering: 'pixelated' }}>
      <span className={`${p} block bg-[rgb(var(--login-buoy))]`} />
      <span className={`${p} block bg-card`} />
      <span className={`${p} block bg-[rgb(var(--login-buoy))]`} />
      <span className="mx-auto mt-0.5 block h-3 w-0.5 bg-[rgb(var(--login-buoy-pole))]" />
    </div>
  )
}

function PixelCoral({ className, variant }: { className?: string; variant: 'pink' | 'orange' | 'teal' }) {
  const palette = {
    pink: { a: 'rgb(var(--login-coral-pink))', b: 'rgb(var(--login-coral-pink-light))' },
    orange: { a: 'rgb(var(--login-coral-orange))', b: 'rgb(var(--login-coral-orange-light))' },
    teal: { a: 'rgb(var(--login-coral-teal))', b: 'rgb(var(--login-coral-teal-light))' },
  }[variant]
  const p = 'h-2 w-2 sm:h-2.5 sm:w-2.5'
  return (
    <div className={`absolute ${className ?? ''}`} style={{ imageRendering: 'pixelated' }}>
      <div className="flex items-end">
        <span className={p} style={{ backgroundColor: palette.b }} />
        <span className={p} style={{ backgroundColor: palette.a }} />
        <span className={p} style={{ backgroundColor: palette.b }} />
      </div>
      <div className="flex">
        <span className={`${p} opacity-0`} />
        <span className={p} style={{ backgroundColor: palette.a }} />
        <span className={`${p} opacity-0`} />
      </div>
      <div className="flex">
        <span className={p} style={{ backgroundColor: palette.b }} />
        <span className={`${p} opacity-0`} />
        <span className={p} style={{ backgroundColor: palette.b }} />
      </div>
    </div>
  )
}

function PixelShell({ className, flip }: { className?: string; flip?: boolean }) {
  return (
    <div
      className={`absolute ${className ?? ''}`}
      style={{ imageRendering: 'pixelated', transform: flip ? 'scaleX(-1)' : undefined }}
    >
      <span className="block h-2 w-3 rounded-t-full bg-[rgb(var(--login-shell))] sm:h-2.5 sm:w-4" />
      <span className="mx-auto block h-1 w-2 bg-[rgb(var(--login-shell-shade))]" />
    </div>
  )
}

function PixelStarfish({ className, small }: { className?: string; small?: boolean }) {
  const p = small ? 'h-1.5 w-1.5' : 'h-2 w-2'
  return (
    <div className={`absolute ${className ?? ''}`} style={{ imageRendering: 'pixelated' }}>
      <div className="flex justify-center">
        <span className={`${p} bg-[rgb(var(--login-starfish))]`} />
      </div>
      <div className="flex">
        <span className={`${p} bg-[rgb(var(--login-starfish))]`} />
        <span className={`${p} bg-[rgb(var(--login-starfish-light))]`} />
        <span className={`${p} bg-[rgb(var(--login-starfish))]`} />
      </div>
      <div className="flex justify-center">
        <span className={`${p} bg-[rgb(var(--login-starfish))]`} />
      </div>
    </div>
  )
}

const oceanStyles = `
.login-pixel-ocean .ocean-wave {
  image-rendering: pixelated;
  background-repeat: repeat-x;
  background-size: 64px 100%;
}
.login-pixel-ocean .ocean-wave--back {
  background-image: repeating-linear-gradient(90deg, rgb(var(--login-wave-back-1)) 0 8px, rgb(var(--login-wave-back-2)) 8px 16px, transparent 16px 24px, rgb(var(--login-wave-3)) 24px 32px);
  animation: ocean-wave-drift 16s linear infinite;
}
.login-pixel-ocean .ocean-wave--mid {
  background-image: repeating-linear-gradient(90deg, rgb(var(--login-wave-mid-1)) 0 8px, transparent 8px 16px, rgb(var(--login-wave-3)) 16px 24px, rgb(var(--login-wave-mid-2)) 24px 32px);
  animation: ocean-wave-drift 11s linear infinite reverse;
}
.login-pixel-ocean .ocean-wave--front {
  background-image: repeating-linear-gradient(90deg, rgb(var(--login-wave-front-1)) 0 8px, rgb(var(--login-wave-front-2)) 8px 12px, transparent 12px 20px, rgb(var(--login-wave-front-3)) 20px 32px);
  animation: ocean-wave-drift 7s linear infinite;
}
.login-pixel-ocean .ocean-wave--foam {
  background-image: repeating-linear-gradient(90deg, rgb(var(--login-foam)) 0 4px, transparent 4px 12px, rgb(var(--login-foam) / 0.6) 12px 16px);
  animation: ocean-wave-drift 5s linear infinite;
}
.login-pixel-ocean .ocean-caustics { animation: ocean-caustics-shift 20s ease-in-out infinite; }
.login-pixel-ocean .ocean-light-ray {
  background: linear-gradient(180deg, rgb(var(--login-foam) / 0.25) 0%, transparent 100%);
  clip-path: polygon(30% 0, 70% 0, 100% 100%, 0 100%);
  animation: ocean-light-ray 12s ease-in-out infinite;
}
.login-pixel-ocean .ocean-sun-shimmer { animation: ocean-shimmer 3s ease-in-out infinite; }
.login-pixel-ocean .ocean-bubble { animation: ocean-bubble-rise 6s ease-in infinite; opacity: 0; }
.login-pixel-ocean .ocean-seaweed-sway { animation: ocean-seaweed-sway 4s ease-in-out infinite; }
.login-pixel-ocean .ocean-fish-swim { animation: ocean-fish-swim 7s ease-in-out infinite; }
.login-pixel-ocean .ocean-jelly-drift { animation: ocean-jelly-drift 9s ease-in-out infinite; }
.login-pixel-ocean .ocean-seagull { animation: ocean-seagull-glide 14s ease-in-out infinite; }
.login-pixel-ocean .ocean-buoy-bob { animation: ocean-buoy-bob 4s ease-in-out infinite; }

@keyframes ocean-wave-drift {
  from { background-position-x: 0; }
  to { background-position-x: 64px; }
}
@keyframes ocean-caustics-shift {
  0%, 100% { transform: translate(0, 0); opacity: 0.22; }
  50% { transform: translate(16px, 8px); opacity: 0.38; }
}
@keyframes ocean-light-ray {
  0%, 100% { opacity: 0.12; transform: skewX(-6deg); }
  50% { opacity: 0.28; transform: skewX(6deg); }
}
@keyframes ocean-shimmer {
  0%, 100% { opacity: 0.4; transform: scaleY(1); }
  50% { opacity: 0.75; transform: scaleY(1.4); }
}
@keyframes ocean-bubble-rise {
  0% { transform: translateY(0) translateX(0); opacity: 0; }
  12% { opacity: 0.75; }
  80% { opacity: 0.3; }
  100% { transform: translateY(-140px) translateX(8px); opacity: 0; }
}
@keyframes ocean-seaweed-sway {
  0%, 100% { transform: skewX(0deg); }
  50% { transform: skewX(8deg); }
}
@keyframes ocean-fish-swim {
  0%, 100% { transform: translateX(0); }
  50% { transform: translateX(28px); }
}
@keyframes ocean-jelly-drift {
  0%, 100% { transform: translate(0, 0); }
  50% { transform: translate(12px, -16px); }
}
@keyframes ocean-seagull-glide {
  0%, 100% { transform: translate(0, 0); }
  50% { transform: translate(40px, -6px); }
}
@keyframes ocean-buoy-bob {
  0%, 100% { transform: translateY(0) rotate(-2deg); }
  50% { transform: translateY(4px) rotate(2deg); }
}
`
