// Original vector markers share a common baseline with the route behind them.
const colors = [
  ['#116655', '#63b899', '#bfe5cf'],
  ['#315a87', '#78a4d0', '#c9e2ef'],
  ['#674e93', '#9e8aca', '#ddd3f3'],
  ['#976124', '#edaa4e', '#ffe2a1'],
  ['#225c87', '#5d9fd3', '#cce4fb'],
  ['#8e4a49', '#dc8980', '#ffe1cc'],
  ['#3b6e26', '#91b762', '#d8edbd'],
]

export function Landmark({ step }: { step: number }) {
  const [ink, middle, light] = colors[step]
  return <svg viewBox="0 0 128 96" aria-hidden="true" className="route-landmark" fill="none" strokeLinejoin="round" strokeLinecap="round">
    <ellipse cx="64" cy="81" rx="44" ry="10" fill="#24463b" opacity=".1"/>
    <path d="M19 64v6q0 4 5 6l33 12q7 3 14 0l33-12q5-2 5-6v-6" fill={middle} stroke={ink} strokeWidth="1.6"/>
    <path d="m23 60 34-12q7-3 14 0l34 12q8 4 0 8L71 81q-7 3-14 0L23 68q-8-4 0-8Z" fill={light} stroke={ink} strokeWidth="1.7"/>
    <path d="m27 63 32-11q5-2 10 0l32 11" stroke="white" opacity=".88" strokeWidth="2.4"/>
    <ellipse fill={ink} opacity=".15" cx="64" cy="65" rx="30" ry="6"/>
    <g stroke={ink} strokeWidth="2.15">
      {step === 0 && <>
        <path d="m35 39 35-9 23 27-36 12-22-23Z" fill={middle}/>
        <path d="m35 39 34-10 24 23-36 11Z" fill="#fffdf6"/>
        <path d="m40 43 13 14m5 7v4" stroke="white" strokeWidth="1.4"/>
        <path d="m45 41 13-4m-8 9 9-3m-4 8 8-3" stroke={middle} strokeWidth="1.7"/>
        <g transform="rotate(-14 66 32)">
          <path d="m77 45 7 8" strokeWidth="5"/>
          <rect x="80" y="47" width="10" height="21" rx="4" fill="#ffc766" transform="rotate(-39 85 51)"/>
          <circle cx="66" cy="31" r="20" fill={middle}/>
          <circle cx="66" cy="31" r="15" fill="#ecfffa"/>
          <path d="M55 30q1-9 12-10" stroke="#8cd8c1" strokeWidth="3"/>
          <path d="m61 30 4 5 8-8" strokeWidth="3.4"/>
        </g>
      </>}
      {step === 1 && <>
        <path d="m37 57 5-33 48-11-6 42-39 11Z" fill={middle}/>
        <path d="m36 58 6-36q1-5 6-6l40-8q7-1 7 7l-5 1-6 35-41 11Z" fill="#fcfdff"/>
        <path d="m38 53 40-10q-5 10 6 8L43 63q-11 0-5-10Z" fill={light}/>
        <path d="m47 24 30-7m-31 12 16-4" stroke={middle} strokeWidth="2.4"/>
        <path d="m47 35 9-2-1 9-10 3Zm16-3 10-3-1 9-10 3Z" fill={light} strokeWidth="1.6"/>
        <g transform="rotate(32 87 38)">
          <path d="M82 21h10v39l-5 12-5-12Z" fill="#ffcf72"/>
          <path d="M82 29h10v-8q0-4-5-4t-5 4Z" fill="#f48d6b"/>
          <path d="M82 60h10m-6 7h2M82 26h10"/>
          <path d="M85 33v22" stroke="#fff" strokeWidth="1.5"/>
        </g>
      </>}
      {step === 2 && <>
        <path d="m35 58 22-8 36 9-23 12Z" fill="#fdfbff"/>
        {[0,1,2].map((x) => <g key={x} transform={'translate(' + (37 + x * 18) + ' ' + (43 - x * 12) + ')'}>
          <path d={'M0 3 8 0l7 3v' + (14 + x * 11) + 'l-7 4-8-4Z'} fill={middle}/>
          <path d={'M0 3 8 6v' + (15 + x * 11) + 'l-8-4Z'} fill={x === 2 ? '#ffcc76' : light}/>
          <path d="m0 3 8-3 7 3-7 3Z" fill="#fff"/>
        </g>)}
        <path d="m32 35 14-13 9 2L74 8m-10 1 10-1-1 10" strokeWidth="3"/>
        <circle cx="32" cy="35" r="3.2" fill="#ffcd75"/>
      </>}
      {step >= 4 && <g>
        <path d="M39 28 63 16 88 28V54L63 67 39 54Z" fill={middle}/>
        <path d="M39 28 63 40 88 28 63 16Z" fill="#fff"/>
        <path d="M39 28 63 40V67L39 54Z" fill={light}/>
        <path d="M51 22 76 34V47M76 22 51 34V47"/>
        <path d="M47 49 55 53M71 52 80 47" strokeWidth="3"/>
        <path d="M63 5v10M58 10h10" strokeWidth="3"/>
      </g>}
      {step === 3 && <>
        <path d="m31 55 34-9 31 10v7L62 73 31 62Z" fill={middle}/>
        <path d="m31 55 35-10 30 11-34 10Z" fill="#fff8dc"/>
        <path d="m37 59 24 8m6 0 23-7" stroke="#fff8dc" strokeWidth="2.4"/>
        <path d="M52 12v47" strokeWidth="4"/>
        <circle cx="52" cy="12" r="4.4" fill="#ffd776"/>
        <path d="M54 17c14-12 25 6 42-2l-8 12 8 14c-18 6-28-10-42 1Z" fill="#ef9850"/>
        <path d="M55 20c12-11 23 6 36-1" stroke="#ffce78" strokeWidth="3"/>
        <circle cx="75" cy="48" r="13.5" fill="#288768" stroke="#226448"/>
        <path d="m68 48 5 5 9-10" stroke="white" strokeWidth="3.5"/>
      </>}
    </g>
    <g fill={middle}><path d="m25 24 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><path d="m103 35 2 4 4 2-4 1-2 5-2-5-4-1 4-2Z"/></g>
  </svg>
}

export function Landscape({ reached }: { reached: boolean[] }) {
  return <svg className="route-landscape" viewBox="0 0 1000 172" preserveAspectRatio="none" aria-hidden="true" fill="none">
    <g stroke="#85b5a1" strokeWidth="1.2" opacity=".4">
      {Array.from({ length: 6 }, (_, i) => <g key={i}>
        <path transform={'translate(' + (-i * 14) + ' ' + (-i * 11) + ')'} d="M-14 126C82 116 65 57 141 52S222 51 269-8"/>
        <path transform={'translate(' + i * 15 + ' ' + i * 12 + ')'} d="M751 188C817 136 865 182 906 119S990 98 1034 46"/>
      </g>)}
    </g>
    <path d="M0 162q54-26 100 4t124-5q30-13 86 2t108 1q58-21 127 0t126 1q76-24 133 3t119-5q48-20 77-9v25H0Z" fill="#90bd9b" opacity=".14"/>
    <g strokeLinecap="round">
      <path d="M125 73C209 20 284 114 375 73S565 28 625 73 804 114 875 73" stroke="#cadccb" strokeWidth="14"/>
      <path d="M125 73C209 20 284 114 375 73S565 28 625 73 804 114 875 73" stroke="#fffdf5" strokeWidth="11"/>
      <path d="M125 73C209 20 284 114 375 73S565 28 625 73 804 114 875 73" stroke="#b49152" strokeWidth="2.3" strokeDasharray="5 8"/>
      {['M125 73C209 20 284 114 375 73','M375 73C466 32 565 28 625 73','M625 73C685 118 804 114 875 73'].map((d, i) =>
        reached[i] && <path className="route-cleared" key={i} d={d} stroke="#3b9671" strokeWidth="4" pathLength="1" strokeDasharray="1"/> )}
    </g>
    {[[44,119],[61,131],[220,32],[278,115],[486,90],[505,100],[702,43],[779,59],[946,28],[963,36]].map(([x,y],i)=>
      <g key={i} transform={'translate(' + x + ' ' + y + ') scale(' + (i % 2 ? .71 : 1) + ')'} opacity=".65">
        <ellipse cx="0" cy="6" rx="9" ry="2.4" fill="#a9cdb7"/>
        <path d="M0 0v6" stroke="#638b72" strokeWidth="2"/>
        <path d="M0-18 8 1Q0 5-8 1Z" fill={i % 3 ? '#82b59d' : '#bbcb80'}/>
        <path d="M0-18 8 1Q4 3 0 3Z" fill="#397c67" opacity=".45"/>
      </g>)}
  </svg>
}export function MapBackdrop() {
  return <svg className="map-backdrop" viewBox="0 0 900 500" preserveAspectRatio="none" aria-hidden="true" fill="none">
    <g stroke="#91b89d" strokeWidth="1.2" opacity=".34">
      {Array.from({ length: 9 }, (_, i) => <g key={i}>
        <path transform={'translate(' + (-i * 15) + ' ' + (-i * 12) + ')'} d="M-14 195C82 155 65 65 141 62S249 80 301-8"/>
        <path transform={'translate(' + i * 14 + ' ' + i * 12 + ')'} d="M582 528C650 456 776 533 788 405S906 378 936 237"/>
      </g>)}
    </g>
    {[[63,92],[80,102],[790,98],[807,84],[100,406],[118,415],[804,411],[819,423]].map(([x,y],i)=>
      <g key={i} transform={'translate(' + x + ' ' + y + ') scale(' + (i % 2 ? .74 : 1) + ')'} opacity=".68">
        <ellipse cx="0" cy="6" rx="9" ry="2.4" fill="#a9cdb7"/>
        <path d="M0 0v6" stroke="#638b72" strokeWidth="2"/>
        <path d="M0-18 8 1Q0 5-8 1Z" fill={i % 3 ? '#82b59d' : '#bbcb80'}/>
        <path d="M0-18 8 1Q4 3 0 3Z" fill="#397c67" opacity=".45"/>
      </g>)}
  </svg>
}
