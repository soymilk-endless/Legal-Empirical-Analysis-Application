import type { ProjectDirection } from './project-direction'

// Small two-ink illustrations share a baseline and a 64 × 48 drawing grid.
export function DirectionArt({ direction }: { direction: ProjectDirection }) {
  return <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round"
    strokeLinejoin="round" width="64" height="48" aria-hidden="true">
    <circle cx="32" cy="24" r="19" fill="currentColor" stroke="none" opacity=".08" />
    {direction === 'empirical' && <>
      <path d="M32 6V39M11 15Q19 16 29 11M53 15Q45 16 35 11M15 15L7 29H23L15 15M49 15L41 29H57L49 15" />
      <path fill="var(--art-fill)" d="M7 29Q15 41 23 29ZM41 29Q49 41 57 29ZM24 42V39H40V42" />
      <circle fill="var(--paper)" cx="32" cy="11" r="3" />
      <path d="M19 42H45" />
    </>}
    {direction === 'economics' && <>
      <path d="M13 40V30H21V40M28 40V24H36V40M43 40V17H51V40" fill="var(--art-fill)" />
      <path d="M8 40H56M10 24L25 14L33 17L50 6M43 6H50V13" />
      <circle cx="25" cy="14" r="2.5" fill="var(--paper)" />
    </>}
    {direction === 'ai' && <>
      <path d="M24 5V10M32 5V10M40 5V10M24 38V43M32 38V43M40 38V43M11 16H17M11 24H17M11 32H17M47 16H53M47 24H53M47 32H53" />
      <rect x="17" y="10" width="30" height="28" rx="4" fill="var(--paper)" />
      <rect x="23" y="16" width="18" height="16" rx="2" fill="var(--art-fill)" />
      <path d="M27 20H31" />
    </>}
  </svg>
}
