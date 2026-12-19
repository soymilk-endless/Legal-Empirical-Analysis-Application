import type { Discipline } from './project-profile'

// Small two-ink illustrations share a baseline and a 64 × 48 drawing grid.
export function DisciplineArt({ subject }: { subject: Discipline }) {
  return <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round"
    strokeLinejoin="round" width="64" height="48" aria-hidden="true">
    <circle cx="32" cy="24" r="19" fill="currentColor" stroke="none" opacity=".08" />
    {subject === 'law' && <>
      <path d="M32 6V39M11 15Q19 16 29 11M53 15Q45 16 35 11M15 15L7 29H23L15 15M49 15L41 29H57L49 15" />
      <path fill="var(--art-fill)" d="M7 29Q15 41 23 29ZM41 29Q49 41 57 29ZM24 42V39H40V42" />
      <circle fill="var(--paper)" cx="32" cy="11" r="3" />
      <path d="M19 42H45" />
    </>}
    {subject === 'economics' && <>
      <path d="M13 40V30H21V40M28 40V24H36V40M43 40V17H51V40" fill="var(--art-fill)" />
      <path d="M8 40H56M10 24L25 14L33 17L50 6M43 6H50V13" />
      <circle cx="25" cy="14" r="2.5" fill="var(--paper)" />
    </>}
    {subject === 'sociology' && <>
      <path d="M7 34V31C7 22 22 22 22 31V34ZM42 34V31C42 22 57 22 57 31V34Z" fill="var(--art-fill)" />
      <circle cx="14.5" cy="17" r="5" /><circle cx="49.5" cy="17" r="5" />
      <path d="M21 41V38C21 26 43 26 43 38V41ZM24 9Q32 5 40 9" fill="var(--paper)" />
      <circle cx="32" cy="20" r="6" fill="var(--paper)" />
    </>}
    {subject === 'administration' && <>
      <path fill="var(--art-fill)" d="M9 17L32 5L55 17ZH9ZM12 37H52V41H12Z" />
      <path d="M11 21H53M16 21V34M22 21V34M29 21V34M35 21V34M42 21V34M48 21V34M8 41H56" />
      <circle cx="32" cy="12" r="1.75" fill="var(--paper)" />
    </>}
    {subject === 'computing' && <>
      <path d="M24 5V10M32 5V10M40 5V10M24 38V43M32 38V43M40 38V43M11 16H17M11 24H17M11 32H17M47 16H53M47 24H53M47 32H53" />
      <rect x="17" y="10" width="30" height="28" rx="4" fill="var(--paper)" />
      <rect x="23" y="16" width="18" height="16" rx="2" fill="var(--art-fill)" />
      <path d="M27 20H31" />
    </>}
  </svg>
}
