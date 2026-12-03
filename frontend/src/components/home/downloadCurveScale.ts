import type {Attempt} from '../../domain'

export interface DownloadCurveScale { seconds:number; mibPerSecond:number }

export const mibPerSecond=(mbps:number)=>mbps*1e6/8/1048576

// Keep the axes stable when the user chooses another attempt from this directory.
export function downloadCurveScale(attempts:Attempt[]):DownloadCurveScale {
 let seconds=0,speed=0
 for(const attempt of attempts){
  for(const sample of attempt.result?.samples||[]){
   const elapsed=sample.elapsed_ns/1e9
   if(Number.isFinite(elapsed)&&elapsed>=0)seconds=Math.max(seconds,elapsed)
   if(sample.speed_mbps!==undefined&&Number.isFinite(sample.speed_mbps))speed=Math.max(speed,mibPerSecond(sample.speed_mbps))
  }
 }
 return {seconds:Math.max(1,Math.ceil(seconds)),mibPerSecond:Math.max(1,Math.ceil(speed))}
}
