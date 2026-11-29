'use client'

import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { Coins, CreditCard, Gift, Settings, ShieldCheck, Trash2, UserRound, UserRoundCog } from 'lucide-react'
import styles from './settings.module.css'

/* ONE PAGE, EVERYTHING VISIBLE (founder decision 2026-11-29).
 *
 * Every section used to be a collapsed panel: the page showed five headings and
 * the user had to open each one to discover what was inside. The founder's
 * instruction was that settings should show all options directly, so nothing is
 * hidden behind a click any more.
 *
 * What replaced the accordion:
 *  - Sections are always open. There is no expanded/collapsed state.
 *  - The heading is a plain h2 instead of a toggle button, so screen readers
 *    announce a real heading rather than a control that does nothing.
 *  - The summary tiles above stay as at-a-glance figures AND act as jump links,
 *    preserving the one useful part of the old interaction.
 *
 * The ?tab= query parameter is still read so existing links keep working, but it
 * now only decides where to scroll, never what is visible. */
const sections = [
  { id: 'account', title: 'Personal Account', description: 'Your profile information and career details.', icon: UserRoundCog, tone: 'account' },
  { id: 'security', title: 'Account Security', description: 'Manage your email and account security.', icon: ShieldCheck, tone: 'account' },
  { id: 'credits', title: 'Credits & Rewards', description: 'Your credit balance, referral rewards and credit history.', short: 'Credit balance and referral rewards.', icon: Coins, tone: 'referral' },
  { id: 'payments', title: 'Billing & Payments', description: 'Purchases and payment information.', icon: CreditCard, tone: 'credits' },
  { id: 'privacy', title: 'Privacy & Data', description: 'Manage your data and deletion settings.', icon: Trash2, tone: 'danger' },
] as const

type SectionId = typeof sections[number]['id']
type WalletView = 'referrals' | 'history'
const WalletNavigation = createContext<{ view: WalletView; select: (view: WalletView) => void } | null>(null)

export function SettingsWalletControls() {
  const wallet = useContext(WalletNavigation)
  if (!wallet) return null
  return <div className={styles.walletControls} role="group" aria-label="Credit wallet views">
    {(['referrals', 'history'] as const).map(view => (
      <button key={view} type="button" aria-pressed={wallet.view === view} onClick={() => wallet.select(view)}>
        {view === 'referrals' ? 'Refer & Earn' : 'Credit History'}
      </button>
    ))}
  </div>
}

export function SettingsWorkspace({ initialSection, initialView, memberSince, balance, earned, purchases, children }: {
  initialSection?: SectionId
  initialView: WalletView
  memberSince: string
  balance: string
  earned: string
  purchases: string
  children: Record<SectionId, ReactNode>
}) {
  const [view, select] = useState(initialView)
  const didJump = useRef(false)
  const summaries = [
    { id: 'account', title: 'Account', label: 'Member since', value: memberSince, icon: UserRound, tone: 'account' },
    { id: 'credits', title: 'Credits', label: 'Available balance', value: balance, icon: Coins, tone: 'credits' },
    { id: 'credits', title: 'Referral Rewards', short: 'Referral', label: 'Total earned', value: earned, icon: Gift, tone: 'referral' },
    { id: 'payments', title: 'Payments', label: 'Unlocked', value: purchases, icon: CreditCard, tone: 'payments' },
  ] as const

  /* A jump link must move the reader, not the content. scrollIntoView is used
     with block:'start' against the section's own scroll-margin, and the target
     heading is focused so keyboard users continue from the right place. */
  function jumpToSection(id: SectionId) {
    const section = document.getElementById('settings-' + id)
    if (!section) return
    section.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    })
    section.querySelector('h2')?.focus({ preventScroll: true })
  }

  function openSummary(id: SectionId, tone: string) {
    if (id === 'credits') select(tone === 'referral' ? 'referrals' : 'history')
    jumpToSection(id)
  }

  /* Honour ?tab= once on arrival, after layout has settled. */
  if (!didJump.current && typeof window !== 'undefined' && initialSection) {
    didJump.current = true
    window.requestAnimationFrame(() => jumpToSection(initialSection))
  }

  return <main className={styles.workspace}>
    <header className={styles.heading} data-website-ui>
      <span className={styles.headingIcon}><Settings size={30} aria-hidden="true" /></span>
      <div><h1>Settings</h1><p>Manage your account, credits, payments and data in one place.</p></div>
    </header>
    <div className={styles.summaries} data-website-ui>
      {summaries.map(({ id, title, label, value, icon: Icon, tone, ...item }) => (
        <button key={title} type="button" data-tone={tone} className={styles.summary}
          aria-controls={'settings-' + id} onClick={() => openSummary(id, tone)}>
          <span className={styles.icon}><Icon size={23} aria-hidden="true" /></span>
          <span className={styles.summaryText}>
            <span className={styles.title}>{'short' in item ? <><span className={styles.desktop}>{title}</span><span className={styles.mobile}>{item.short}</span></> : title}</span>
            <span className={styles.summaryLabel}>{label}</span>
            <strong>{value}</strong>
          </span>
        </button>
      ))}
    </div>

    <WalletNavigation.Provider value={{ view, select }}>
      <div className={styles.sections} data-wallet-view={view}>
        {sections.map(({ id, title, description, icon: Icon, tone, ...section }) =>
          <section key={id} id={'settings-' + id} data-tone={tone} className={styles.section}
            aria-labelledby={'settings-heading-' + id}>
            <h2 tabIndex={-1} id={'settings-heading-' + id} className={styles.sectionHeading} data-website-ui>
              <span className={styles.icon}><Icon size={24} aria-hidden="true" /></span>
              <span className={styles.sectionText}>
                <span className={styles.title}>{title}</span>
                <span className={styles.description}>{'short' in section ? <><span className={styles.desktop}>{description}</span><span className={styles.mobile}>{section.short}</span></> : description}</span>
              </span>
            </h2>
            <div className={styles.body}>{children[id]}</div>
          </section>
        )}
      </div>
    </WalletNavigation.Provider>
  </main>
}
