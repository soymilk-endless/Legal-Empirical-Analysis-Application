import { createContext, use, useContext } from 'react'

export type InterfaceLanguage = 'zh-CN' | 'en'
type MessageValues = Record<string, string | number>

function format(message: string, values?: MessageValues) {
  return values ? message.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (part, key) => String(values[key] ?? part)) : message
}
type Translator = typeof format
export const LanguageContext = createContext<Translator>(format)

let english: Promise<Translator> | undefined
function loadEnglish() {
  return english ??= import('./interface-english').then(({ englishInterface }) => (message: string, values?: MessageValues) =>
    format(Object.hasOwn(englishInterface, message) ? englishInterface[message] : message, values))
    .catch(() => format)
}

export function useInterface(language: InterfaceLanguage) {
  return language === 'en' ? use(loadEnglish()) : format
}
export function useTranslation() {
  return useContext(LanguageContext)
}
