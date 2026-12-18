import { ChartNoAxesCombined, CircleCheck, FlaskConical, Scale } from 'lucide-react'
import { useTranslation } from './interface-language'
import { projectDirections, type ProjectDirection } from './project-direction'

const icons = { empirical: ChartNoAxesCombined, economics: Scale, ai: FlaskConical }
const captions = {
  empirical: '从数据和样本开始',
  economics: '分析制度、激励与成本',
  ai: '从论文设计开始',
}

export function DirectionPicker({ value, change, compact, disabled }: {
  value: ProjectDirection; change: (direction: ProjectDirection) => void; compact?: boolean; disabled?: boolean
}) {
  const t = useTranslation()
  const choices = Object.keys(projectDirections) as ProjectDirection[]
  if (compact) return <label>{t('研究方向')}<select value={value} disabled={disabled}
    onChange={e => change(e.target.value as ProjectDirection)}>
    {choices.map(id => <option value={id} key={id}>{t(projectDirections[id])}</option>)}
  </select></label>
  return <fieldset className="direction-picker" disabled={disabled}>
    <legend>{t('研究方向')}</legend>
    <div>{choices.map(id => {
      const Icon = icons[id]
      return <label key={id}>
        <input name="direction" type="radio" value={id} checked={value === id}
          aria-label={t(projectDirections[id])} onChange={() => change(id)} />
        <span>
          <Icon size={20} aria-hidden="true" />
          <span><strong>{t(projectDirections[id])}</strong><small>{t(captions[id])}</small></span>
          {value === id && <CircleCheck className="direction-check" size={16} aria-hidden="true" />}
        </span>
      </label>
    })}</div>
  </fieldset>
}
