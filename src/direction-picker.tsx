import { useState } from 'react'
import { useTranslation } from './interface-language'
import { categoriesFor, disciplineKeys, disciplines, profileOf, topicsFor } from './project-profile'

// Compact cascading fields are also used when moving prepared material into
// a project. Never silently choose a new specialty when an ancestor changes.
export function ProfileFields({ value, change, disabled, optional }: {
  value: string; change: (profile: string, incomplete: boolean) => void; disabled?: boolean; optional?: boolean
}) {
  const t = useTranslation()
  const initial = profileOf(value)
  const [subject, setSubject] = useState<string>(initial?.discipline ?? '')
  const [category, setCategory] = useState(initial?.category ?? '')
  return <div className="profile-fields">
    <label>{t('学科')}<select aria-label={t('学科')} required={!optional} disabled={disabled} value={subject}
      onChange={event => { setSubject(event.target.value); setCategory(''); change('', !!event.target.value) }}>
      <option value="" disabled={!optional}>{t(optional ? '保留原研究方向' : '选择学科')}</option>
      {disciplineKeys.map(key => <option key={key} value={key}>{t(disciplines[key])}</option>)}
    </select></label>
    <label>{t('项目大类')}<select aria-label={t('项目大类')} disabled={disabled || !subject} required={!!subject} value={category}
      onChange={event => { setCategory(event.target.value); change('', true) }}>
      <option value="" disabled>{t('选择项目大类')}</option>
      {categoriesFor(subject).map(key => <option key={key} value={key}>{t(key)}</option>)}
    </select></label>
    <label>{t('细分方向')}<select aria-label={t('细分方向')} disabled={disabled || !category} required={!!category} value={value}
      onChange={event => change(event.target.value, false)}>
      <option value="" disabled>{t('选择细分方向')}</option>
      {topicsFor(subject, category).map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}
    </select></label>
  </div>
}
