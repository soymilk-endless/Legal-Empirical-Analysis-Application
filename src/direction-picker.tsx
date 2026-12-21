import { useTranslation } from './interface-language'
import { useState } from 'react'
import { directionKeys, directionName } from './project-direction'
import { profileOf } from './project-profile'

// Only one choice. Keep an existing template intact on an unrelated edit.
export function ProfileFields({ value, change, disabled, optional }: {
  value: string; change: (profile: string) => void; disabled?: boolean; optional?: boolean
}) {
  const t = useTranslation()
  const [original] = useState(value)
  const preserve = optional || !!original && !profileOf(original)
  return <div className="profile-fields">
    <label>{t('项目大类')}<select aria-label={t('项目大类')} disabled={disabled} required={!preserve}
      value={profileOf(value)?.direction ?? ''} onChange={event => {
        const key = event.target.value
        change(!key || key === profileOf(original)?.direction ? original : key)
      }}>
      <option value="" disabled={!preserve}>{t(preserve ? '保留原分类' : '选择项目大类')}</option>
      {directionKeys.map(key => <option key={key} value={key}>{t(directionName(key))}</option>)}
    </select></label>
  </div>
}
