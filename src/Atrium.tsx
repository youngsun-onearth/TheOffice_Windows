import type {Rect} from '../electron/layout';
import {atriumPlan, benchPlan} from './atrium-design';

const {centre, foreshortening, leather, marble, rug, skylight, steps} = atriumPlan;

// The cutaway and the floor use separate projections. The furniture below the
// parapet stays in the same world coordinates used by the guard and meetings.
export function Atrium({id,floorEnd}:{id:string;floorEnd:number}) {
  const paint=(name:string)=>`url(#${id}-${name})`;
  return <g shapeRendering="geometricPrecision" pointerEvents="none">
    <defs>
      <linearGradient id={id+'-drum'} x2="0" y2="1">
        <stop stopColor={skylight.drum}/><stop offset=".4" stopColor="#cdd6d8"/><stop offset=".8" stopColor="#78858d"/><stop offset="1" stopColor="#4d5960"/>
      </linearGradient>
      <linearGradient id={id+'-sky'} x2=".1" y2="1">
        <stop stopColor="#96bfce"/><stop offset=".78" stopColor="#eef9fa"/><stop offset="1" stopColor="#fffdf3"/>
      </linearGradient>
      <radialGradient id={id+'-daylight'} cx=".54" cy=".18" r=".89">
        <stop stopColor="#fcfdf5"/><stop offset=".53" stopColor="#dce3df"/><stop offset="1" stopColor="#9eadae"/>
      </radialGradient>
      <linearGradient id={id+'-leather'} x2=".7" y2="1">
        <stop stopColor={leather.light}/><stop offset=".32" stopColor={leather.mid}/><stop offset=".78" stopColor={leather.dark}/><stop offset="1" stopColor={leather.edge}/>
      </linearGradient>
      <linearGradient id={id+'-marble'} x2=".8" y2="1">
        <stop stopColor={marble.light}/><stop offset=".55" stopColor={marble.mid}/><stop offset="1" stopColor={marble.dark}/>
      </linearGradient>
      <radialGradient id={id+'-sconce'}><stop stopColor="#ffe7b9" stopOpacity=".4"/><stop offset="1" stopColor="#ffe7b9" stopOpacity="0"/></radialGradient>
      <pattern id={id+'-formwork'} width="92" height="27" patternUnits="userSpaceOnUse">
        <path d="M0 26.5h92M1 3l24-1m24 9 31 1m-65 5h28m36 4h12" stroke="#44535a" opacity=".25" strokeWidth=".8"/>
        <circle cx="6" cy="5" r="1.2" fill="#526068" opacity=".52"/>
      </pattern>
      <pattern id={id+'-weave'} width="5" height="4" patternUnits="userSpaceOnUse">
        <path d="M.5 1h1.6M3 3h1.4" stroke="#d7ddba" opacity=".34" strokeWidth=".7"/>
      </pattern>
      <clipPath id={id+'-ceiling'}><rect x="40" y="-145" width="1040" height="249"/></clipPath>
      <clipPath id={id+'-ground'}><rect x="40" y="103" width="1040" height={floorEnd-103}/></clipPath>
    </defs>
    <rect x="40" y="-145" width="1040" height={floorEnd+155} rx="6" fill="#435057"/>
    <g clipPath={paint('ceiling')}>
      <rect x="40" y="-145" width="1040" height="252" fill={paint('drum')}/>
      <ellipse cx={skylight.x} cy="-125" rx="530" ry="162" fill={skylight.rim}/>
      <ellipse cx={skylight.x} cy="-122" rx={skylight.drumRadius} ry="136" fill={paint('drum')}/>
      {Array.from({length:49},(_,i)=>{
        const angle=(i+1)*Math.PI/50,dx=Math.cos(angle),dy=Math.sin(angle);
        return <path key={i} d={`M${560+dx*471} ${-125+dy*133}l${dx*17} ${dy*20}`} stroke="#4e6067" strokeWidth={i%4===0?2:1.2}/>;
      })}
      <ellipse cx="560" cy="-109" rx="330" ry="81" fill="#dfe9eb"/>
      <ellipse cx={skylight.x} cy="-115" rx={skylight.glassRadius} ry="74" fill={paint('sky')}/>
      <path d="M234-106a326 78 0 0 0 652 0" fill="none" stroke="#f6f9f4" strokeWidth="2.5"/>
      <path d="M40-32Q560 193 1080-32v138H40Z" fill={paint('formwork')}/>
      <path d="M40-31Q560 194 1080-31v26Q560 217 40-4Z" fill="#58656b"/>
      <path d="M40-6Q560 217 1080-6" stroke="#f0f4e9" strokeWidth="3" fill="none"/>
      {Array.from({length:13},(_,i)=>{
        const x=52+i*84;
        return <g key={x}><path d={`M${x} 38v66`} stroke="#657278" opacity=".48"/>
          <ellipse cx={x+25} cy="81" rx="12" ry="7" fill={paint('sconce')}/>
          <circle cx={x+25} cy="81" r="2.3" fill="#fff1cd"/></g>;
      })}
    </g>
    <g clipPath={paint('ground')}>
      <rect x="40" y="103" width="1040" height={floorEnd-103} fill={paint('daylight')}/>
      <g transform={`translate(${centre.x} ${centre.y}) scale(1 ${foreshortening})`}>
        {Array.from({length:28},(_,i)=><path key={i} transform={`rotate(${i*360/28})`} d={`M0 0H${(floorEnd+1080)/foreshortening}`} stroke="#8c9b9d" opacity=".5" strokeWidth="1.5"/>)}
        {steps.map(({radius, color})=><g key={radius}>
          <circle r={radius} fill={color}/>
          <circle r={radius-3} fill="none" stroke="#899999" strokeWidth="5"/>
          <circle cy="-4" r={radius-3} fill="none" stroke="#edf1e9" strokeWidth="4"/>
        </g>)}
        {Array.from({length:28},(_,i)=><g key={i} transform={`rotate(${i*360/28})`}>
          <path d="M333 0h89" stroke="#7e9292" opacity=".55" strokeWidth="1.5"/>
          {i%4===2&&<path d="M398 3v13" stroke="#fff0c7" strokeWidth="3.5" strokeLinecap="round"/>}
        </g>)}
        <circle r={rug.radius} fill={rug.color}/><circle r="330" fill={paint('weave')}/>
        <circle r="324" fill="none" stroke="#bdc5a4" strokeWidth="2"/>
      </g>
      <path d="M40 104h1040" stroke="#78868b" strokeWidth="5"/><path d="M42 109h1036" stroke="#eaf0e9" strokeWidth="2"/>
    </g>
    <path d={`M40 ${floorEnd}h1040v11H40Z`} fill="#708086"/>
    <path d={`M42 ${floorEnd}h1036`} stroke="#edf2ee" strokeWidth="3"/>
    {atriumPlan.lamps.map(x=><g key={x} transform={`translate(${x} 90)`}>
      <ellipse cy="-32" rx="23" ry="11" fill={paint('sconce')}/>
      <path d="M0 1v-34m-9 35H9" stroke="#334147" fill="none" strokeWidth="2"/>
      <path d="M-10-33c0-23 20-23 20 0Z" fill="#d95644"/><path d="M-8-32H8" stroke="#ffd4ad" strokeWidth="2"/>
    </g>)}
  </g>;
}

export function AtriumBench({bounds,east,id}:{bounds:Rect;east:boolean;id:string}) {
  const {x,y,w,h}=bounds;
  const curve='M50 17Q-12 95 50 173';
  return <g transform={`translate(${east?x+w:x} ${y}) scale(${(east?-1:1)*w/benchPlan.width} ${h/benchPlan.height})`} shapeRendering="geometricPrecision">
    <path d={curve} transform="translate(2 6)" fill="none" stroke="#35463e" strokeWidth="34"/>
    <path d={curve} fill="none" stroke={`url(#${id}-leather)`} strokeWidth="32"/>
    {benchPlan.cushions.map(t=>{
      const angle=Math.atan2(156,248*t-124)*180/Math.PI;
      return <g key={t} transform={`translate(${benchPlan.x(t)} ${benchPlan.y(t)}) rotate(${angle})`}>
        <rect x="-19.5" y="-15" width="39" height="30" rx="5" fill={`url(#${id}-leather)`} stroke="#294838" strokeWidth="1.2"/>
        <rect x="-17" y="-12" width="34" height="24" rx="4" fill="none" stroke="#b0c5ab" opacity=".57" strokeDasharray="1.8 2.4" strokeWidth=".8"/>
      </g>;
    })}
    <path d="M44 12Q-25 95 44 179" fill="none" stroke="#507460" strokeWidth="9"/>
    <path d="M45 7Q-31 95 45 183" fill="none" stroke={leather.piping} strokeWidth="1.5"/>
  </g>;
}

export function StoneTable({bounds,id}:{bounds:Rect;id:string}){
  const {x,y,w,h}=bounds;
  return <g transform={`translate(${x} ${y})`} shapeRendering="geometricPrecision">
    <ellipse cx={w*.52} cy={h*.64} rx={w*.47} ry={h*.36} fill="#4c58404a"/>
    <ellipse cx={w*.5} cy={h*.6} rx={w*.29} ry={h*.27} fill="#293032"/>
    <ellipse cx={w*.5} cy={h*.45} rx={w*.49} ry={h*.4} fill="#191f25"/>
    <ellipse cx={w*.5} cy={h*.39} rx={w*.49} ry={h*.4} fill={`url(#${id}-marble)`}/>
    <path d="m38 25 25 9 32 2 37 17 22 4m-48-16 29-12 24 2 21-9m-28 36 10 10 29 4M32 57l25-8 21 3" stroke="#949a9b" opacity=".67" fill="none" strokeWidth="1.25"/>
    <path d="M18 67q88 54 204 1" fill="none" stroke="#69726e" opacity=".65" strokeWidth="1.4"/>
  </g>;
}
