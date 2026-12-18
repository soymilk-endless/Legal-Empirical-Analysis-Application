import { useTranslation } from './interface-language'
import { aiProfileLabel, callProfile } from './ai-models'
import type { AiPreferences, AiUsage } from './ai-models'

export function AiCallPicker({ config, usage, selected, change, disabled, label }: {
  config: AiPreferences; usage: AiUsage; selected: string; change: (value: string) => void; disabled: boolean; label: string
}) {
  const t = useTranslation()
  const preferred = callProfile(config, usage)
  if (!preferred) return null
  const current = config.profiles.some(profile => profile.id === selected) ? selected : ''
  return <select className="ai-call-picker" aria-label={label} value={current} disabled={disabled}
    onChange={event => change(event.target.value)}>
    <option value="">{t('默认 ·')} {aiProfileLabel(preferred)}</option>
    {config.profiles.map(profile => <option value={profile.id} key={profile.id}>{aiProfileLabel(profile)}</option>)}
  </select>
}
