import type { Lang, MatchView, Mode, Quiz } from '../../shared/game'

type Selection = { quiz: Quiz; language: Lang }
export type Play = Selection & {
  mode: Mode
  entry_point: 'home' | 'queue' | 'replay'
  is_open_match: boolean
  needs_team: boolean
}
type Attempt = Omit<Play, 'needs_team'> & {
  attempt_id: string
  starting_quiz: Quiz
  wait_ms?: number
}
type Events = {
  site_visited: Selection
  quiz_selected: Selection & { previous_quiz: Quiz }
  team_selected: { team: string; is_switch: boolean }
  rankings_viewed: { entry_point: 'header' | 'home_preview'; language: Lang }
  rules_viewed: { entry_point: 'header' | 'footer'; language: Lang }
  play_clicked: Play & { attempt_id: string }
  search_started: Attempt & { is_queued: boolean }
  search_cancelled: Attempt
  match_started: Attempt
  match_completed: Attempt & { duration_ms: number; verdict?: MatchView['verdict'] }
  match_aborted: Attempt & { had_started: boolean; leave_requested: boolean; round: number }
  share_clicked: Selection & { mode: Mode }
}
export type Track = <E extends keyof Events>(event: E, properties: Events[E]) => void

// Accept only the campaign labels we use. Never pass a URL, arbitrary query
// parameters, advertising IDs, search terms or referral codes to Mixpanel.
export function acquisition(url: URL, referrer: string) {
  let domain: string | undefined
  try {
    const from = new URL(referrer)
    if (['http:', 'https:'].includes(from.protocol) && from.hostname !== url.hostname) domain = from.hostname
  } catch {
    // Direct visits have an empty referrer.
  }
  const campaign: Record<string, string> = {}
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
    const value = url.searchParams.get(key)?.trim()
    if (value && /^[\p{L}\p{M}\p{N} ._-]{1,80}$/u.test(value)) campaign[key] = value
  }
  const shared = url.searchParams.get('ref') === 'match'
  return {
    ...campaign,
    source: campaign.utm_source ?? (shared ? 'match_share' : (domain ?? 'direct_or_unknown')),
    referring_domain: domain ?? 'direct_or_unknown',
    is_match_link: shared,
  }
}

// A Vite production build can also be a Vercel preview. Require the actual
// deployment environment and the public, Production-only project token.
const token =
  import.meta.env?.PROD &&
  import.meta.env.VITE_VERCEL_ENV === 'production' &&
  import.meta.env.VITE_MIXPANEL_TOKEN
export const analyticsEnabled =
  Boolean(token) &&
  typeof crypto.randomUUID === 'function' &&
  navigator.doNotTrack !== '1' &&
  !('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)

async function initialize() {
  // The core build excludes the session recorder. Loading or blocking analytics
  // must never delay game startup, an answer, or a reconnect.
  const { default: mixpanel } = await import('mixpanel-browser/dist/mixpanel-core.cjs.js')
  const config = {
    persistence: 'localStorage' as const,
    ip: true, // Mixpanel derives approximate country, region and city at ingestion.
    autocapture: false,
    track_pageview: false,
    record_sessions_percent: 0,
    track_marketing: false,
    store_google: false,
    skip_first_touch_marketing: true,
    save_referrer: false,
    property_blacklist: [
      '$current_url',
      '$referrer',
      '$initial_referrer',
      '$referring_domain',
      '$initial_referring_domain',
      'mp_keyword',
      '$search_engine',
    ],
  }
  mixpanel.init(token, config)
  const visit = acquisition(new URL(location.href), document.referrer)
  mixpanel.register_once({ initial_source: visit.source, initial_referring_domain: visit.referring_domain })
  mixpanel.register({ platform: 'web', ...visit }, { persistent: false })
  return mixpanel
}

const client = analyticsEnabled ? initialize().catch(() => undefined) : undefined
export const trackEvent: Track = (name, properties) => {
  void client?.then((sdk) => sdk?.track(name, properties)).catch(() => {})
}

export async function resetAnalytics() {
  await client?.then((sdk) => sdk?.reset()).catch(() => {})
}
