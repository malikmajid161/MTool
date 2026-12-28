import {expect,it} from 'vitest'
import {unityReview} from '../src/unityReview'
const file=(path:string,text:string)=>({webkitRelativePath:'Game/'+path,size:text.length,text:async()=>text} as File)
it('checks local scripts and distinguishes absent references from external packages',async()=>{
 const id='a'.repeat(32)
 const result=await unityReview([file('Assets/A.cs',''),file('Assets/A.cs.meta','guid: '+id),file('Library/B.cs',''),file('Assets/Game.unity','%YAML 1.1\n  m_Script: {fileID: 11500000, guid: '+id+', type: 3}\n  m_Script: {fileID: 0}\n  m_Script: {fileID: 11500000, guid: '+'b'.repeat(32)+', type: 3}')])
 expect(result).toMatchObject({scripts:1, matched:1, empty:['Assets/Game.unity:3'], external:['Assets/Game.unity:4'], skipped:[]})
})
