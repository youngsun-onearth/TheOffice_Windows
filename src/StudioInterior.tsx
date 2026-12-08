// World-space materials shared by the office furniture and the atrium desk.
export function StudioMaterials({id}: {id: string}) {
  return <defs>
    <linearGradient id={id+'-steel'} x2="0.8" y2="1">
      <stop stopColor="#eaf1f3"/><stop offset=".32" stopColor="#b7c7ce"/><stop offset=".48" stopColor="#d4e1e6"/><stop offset="1" stopColor="#afc0c7"/>
    </linearGradient>
    <linearGradient id={id+'-glass'} x2="1" y2=".8">
      <stop stopColor="#bbdade"/><stop offset=".34" stopColor="#edf9fa"/><stop offset="1" stopColor="#98bfc6"/>
    </linearGradient>
    <pattern id={id+'-wood'} width="96" height="90" patternUnits="userSpaceOnUse">
      <rect width="96" height="90" fill={`url(#${id}-steel)`}/>
      <path d="M0 1h96M0 5h96M0 13h96M0 28h96M0 49h96M0 52h96M0 70h96M0 85h96" stroke="white" opacity=".22" strokeWidth=".8"/>
    </pattern>
    <pattern id={id+'-walnut'} width="100" height="40" patternUnits="userSpaceOnUse">
      <rect width="100" height="40" fill="#805047"/>
      <path d="M-4 5Q23 12 54 6t50 0M-8 9Q22 16 55 10t50 1M-4 28Q24 20 64 27t42 1M-4 31Q32 24 71 31t38 1" fill="none" stroke="#512e31" opacity=".65"/>
    </pattern>
    <pattern id={id+'-tile'} width="70" height="70" patternUnits="userSpaceOnUse">
      <rect width="70" height="70" fill="#e1e8e9"/><path d="M0 70V0h70" fill="none" stroke="#a4b3b9" strokeWidth="1.2"/>
    </pattern>
    <pattern id={id+'-carpet'} width="110" height="110" patternUnits="userSpaceOnUse">
      <rect width="110" height="110" fill="#d0dbdc"/>
      <path d="M0 110V0h110" fill="none" stroke="#b1bdc0"/><path d="M9 18l2 1m53 50 2-1m19-36 1.5 1m-58 51 2 1" stroke="#9eafb1" opacity=".6"/>
    </pattern>
    <pattern id={id+'-rug'} width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="#91bdae"/><path d="M0 0h6M1 1v3" stroke="#a2cfbc" opacity=".5" strokeWidth=".8"/>
    </pattern>
  </defs>;
}

function Track({x,y,width}: {x:number;y:number;width:number}) {
  return <g transform={`translate(${x} ${y})`}>
    <path d={`M0 0h${width}`} stroke="#273238" strokeWidth="3"/>
    {[.15,.55,.91].map(p=><g key={p} transform={`translate(${width*p} 0)`}>
      <path d="M0 0v4" stroke="#29363b" strokeWidth="2"/>
      <path d="m-2 3 5 2-3 9-6-2z" fill="#283337"/>
      <path d="m-6 12 6 2" stroke="#f8ffff" strokeWidth="2"/>
    </g>)}
  </g>;
}

export function OfficeSurfaces({id}: {id:string}) {
  return <g pointerEvents="none">
    <path d="M40 92h1040v1004H80V710H40Z" fill="#475359" transform="translate(6 6)"/>
    <path d="M40 85h1040v995H80V700H40Z" fill={`url(#${id}-carpet)`}/>
    <rect x="42" y="85" width="178" height="215" fill={`url(#${id}-tile)`}/>
    <rect x="234" y="90" width="312" height="237" fill={`url(#${id}-rug)`}/>
    <rect x="566" y="90" width="510" height="237" fill="#bbc6d3"/>
    <rect x="646" y="138" width="299" height="168" rx="72" fill="#87ac9e"/>
    {[[405,465,182,272],[710,465,182,272],[108,795,254,173],[518,875,184,171]].map(([x,y,w,h])=>
      <rect key={x} x={x} y={y} width={w} height={h} rx="6" fill={`url(#${id}-rug)`}/>)}
    <rect x="814" y="826" width="259" height="246" fill="#c5bcb8"/>
    <path d="M40 90V27h1040v63" fill="#b5bfc3"/>
    <path d="M40 27h1040" stroke="#f6fbfb" strokeWidth="9"/>
    <path d="M40 88h1040" stroke="#6f7e84" strokeWidth="4"/>
    <g transform="translate(875 900)" shapeRendering="geometricPrecision">
    <rect x="-55" y="-61" width="247" height="42" rx="2" fill="#9d9294"/>
    {[0,1,2,3,4,5].map(i=><g key={i} transform={`translate(${-53+i*41} -59)`}>
      <rect width="38" height="37" rx="3" fill={i%2?'#c4b4ab':'#b6a69e'}/>
      <path d="M2 1v34" stroke="#f3dfd2" strokeWidth="1.4"/>
    </g>)}
    {[-36,170].map(x=><g key={x}><ellipse cx={x} cy="-38" rx="8" ry="10" fill="#56515a"/><ellipse cx={x} cy="-38" rx="4" ry="5" fill="#434149"/></g>)}
    <ellipse cx="81" cy="-49" rx="60" ry="13" fill="#827c80"/>
    <ellipse cx="81" cy="-47" rx="56" ry="10" fill="#fff9ef"/>
    </g>
    <Track x={242} y={39} width={275}/><Track x={585} y={39} width={442}/>
    <path d="M282 92h58l84 208h-58zm314 0h62l86 208h-62z" fill="#fff" opacity=".14"/>
    <path d="M40 30v670h40v380h1000V30" fill="none" stroke="#b9c4c8" strokeWidth="8"/>
    <path d="M40 30v670h40v380h1000" fill="none" stroke="#f3f8fa" strokeWidth="3"/>
  </g>;
}

// Seat and cushion positions follow the navigable island footprint.
export function FocusRoom({x,y,w,h}: {x:number;y:number;w:number;h:number}) {
  return <g transform={`translate(${x} ${y})`} shapeRendering="geometricPrecision">
    <ellipse cx={w/2+3} cy={h*.63+7} rx={w*.5} ry={h*.51} fill="#685e653f"/>
    <ellipse cx={w/2} cy={h*.52} rx={w*.49} ry={h*.51} fill="#ac9391"/>
    <ellipse cx={w/2} cy={h*.5} rx={w*.41} ry={h*.38} fill="#cabbaf"/>
    {[-142,-94,-46,2,50,130,178].map((angle,i)=>{
      const rad=angle*Math.PI/180;
      return <g key={angle} transform={`translate(${w/2+Math.cos(rad)*w*.36} ${h*.5+Math.sin(rad)*h*.36}) rotate(${Math.atan2(Math.cos(rad)*h*.36,-Math.sin(rad)*w*.36)*180/Math.PI})`}>
        <path d="M-23-8q2-6 12-5l24 1q11-1 12 8l-2 11q-1 5-9 5h-27q-10 0-11-7z" fill="#9e8c86"/>
        <path d="M-24-11q4-6 14-5l24 1q10-1 11 8l-2 9q-2 5-9 6l-27-1q-10 0-11-6z" fill={i%2?'#f1e9e0':'#e5dacf'}/>
        <path d="m-20-9 7 3m-4 0 5 1m26-4 5-3m-1 12-7 2m-22 1-6-2" fill="none" stroke="#c6b7ad" strokeWidth="1.3"/>
      </g>;
    })}
    <ellipse cx={w*.5} cy={h*.5+3} rx="18" ry="8" fill="#716c70"/>
    <ellipse cx={w*.5} cy={h*.5} rx="18" ry="8" fill="#989599"/>
  </g>;
}

export function StudioSofa({x,y,w=55,h=125}: {x:number;y:number;w?:number;h?:number}) {
  const rust=w>45;
  return <g transform={`translate(${x} ${y})`} shapeRendering="geometricPrecision">
    <rect x="2" y="6" width={w} height={h} rx="10" fill="#34404738"/>
    <rect width={w} height={h} rx="10" fill={rust?'#643829':'#184c42'}/>
    {[0,1,2].map(i=><g key={i} transform={`translate(0 ${i*h/3})`}>
      <rect x="4" y="-3" width={w-8} height={h/3-1} rx="12" fill={rust?'#be6143':'#409678'}/>
      <rect x="3" y="-8" width={w*.24} height={h/3+2} rx="5" fill={rust?'#df8261':'#67b195'}/>
    </g>)}
    {rust&&<g transform={`translate(${w*.37} ${h*.60})`}>
      <path d="M-18-3v14m31-17v13" stroke="#c7e6e5" strokeWidth="3"/>
      <path d="m-24-9 38-5 9 13-38 6z" fill="#c4e8e777" stroke="#e4fbf7" strokeWidth="1.5"/>
      <path d="m-8-8 12-2 4 6-13 2z" fill="#415659"/>
    </g>}
    <path d={`M2 ${h-3}q0 6 6 6h${w-16}q7 0 7-7`} stroke="#c7d4d8" strokeWidth="3" fill="none"/>
  </g>;
}
