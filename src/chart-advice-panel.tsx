import { useTranslation } from './interface-language'
import { TechnicalText } from './technical-text'

export function ChartAdvicePanel({ conditions, notices }: { conditions: readonly string[]; notices: string[] }) {
  const t = useTranslation()
  return <div className="chart-advice-panel">
    <section aria-label={t('推荐适用条件')}>
      <h3>{t('推荐适用条件')}</h3>
      <ul>{conditions.map(item => <li key={item}><TechnicalText text={item} /></li>)}</ul>
    </section>
    <div aria-live="polite">{notices.length > 0 && <section className="chart-data-advice" aria-label={t('当前数据提醒')}>
      <h3>{t('当前数据提醒')}</h3>
      <ul>{notices.map(item => <li key={item}><TechnicalText text={item} /></li>)}</ul>
    </section>}</div>
  </div>
}
