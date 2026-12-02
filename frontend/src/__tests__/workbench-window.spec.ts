import {expect,it,vi} from 'vitest'
import {defineComponent,h,nextTick,ref} from 'vue'
import {mount} from '@vue/test-utils'
import {key,type NodeOption} from '../domain'
import {useWorkbenchWindow} from '../components/home/workbenchWindow'

it('keeps the revealed last row below the sticky header and inside the viewport as evidence grows, until the user scrolls',async()=>{
  const nodes=Array.from({length:500},(_,i)=>({profile_id:'p',node_key:String(i),node_identity_key:String(i),config_revision_key:'v1'} as NodeOption))
  let scroll=0,rowHeight=58,frameId=0
  const frames=new Map<number,FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{frames.set(++frameId,fn);return frameId})
  vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id))
  vi.stubGlobal('scrollTo',({top}:{top:number})=>{scroll=top})
  vi.stubGlobal('scrollBy',({top}:{top:number})=>{scroll+=top})
  const scrollY=Object.getOwnPropertyDescriptor(window,'scrollY')!
  Object.defineProperty(window,'scrollY',{configurable:true,get:()=>scroll})
  let resized!:(entries:Partial<ResizeObserverEntry>[])=>void
  vi.stubGlobal('ResizeObserver',class{
    constructor(callback:typeof resized){resized=callback}
    observe(){} disconnect(){}
  })
  const base=HTMLElement.prototype.getBoundingClientRect
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
    if(this.className==='sticky')return new DOMRect(0,222,1000,42)
    if(this.className==='group')return new DOMRect(0,300-scroll,1000,500*rowHeight)
    if(this.dataset.nodeKey){
      let y=300-scroll
      for(let el=this.previousElementSibling;el;el=el.previousElementSibling)y+=el.hasAttribute('data-node-key')?rowHeight:parseFloat((el as HTMLElement).style.height)||0
      return new DOMRect(0,y,1000,rowHeight)
    }
    return base.call(this)
  })
  let view!:ReturnType<typeof useWorkbenchWindow>
  const wrapper=mount(defineComponent({setup(){
    view=useWorkbenchWindow(ref(nodes),ref(true))
    return ()=>h('section',[
      h('div',{class:'sticky'}),
      h('div',{class:'group',ref:view.container},[
        h('div',{style:{height:view.before.value+'px'}}),
        ...view.rendered.value.map(n=>h('div',{'data-node-key':key(n),key:key(n)},[h('button',{class:'hd-node-open'})])),
        h('div',{style:{height:view.after.value+'px'}})
      ])
    ])
  }}),{attachTo:document.body})
  const rows=()=>wrapper.findAll<HTMLElement>('[data-node-key]')
  async function paint(){
    for(let i=0;i<4;i++){
      await nextTick()
      const queued=[...frames.values()];frames.clear()
      queued.forEach(fn=>fn(performance.now()))
    }
  }
  try{
    const last=nodes[499]!
    await view.reveal(last,true);await paint()
    for(const size of [58,82,116]){
      rowHeight=size
      resized(rows().map(row=>({target:row.element})))
      await paint()
      const el=rows().find(row=>row.attributes('data-node-key')===key(last))!.element
      expect(el.getBoundingClientRect().top).toBeGreaterThanOrEqual(264)
      expect(el.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight+1)
      expect(el.contains(document.activeElement)).toBe(true)
    }
    window.dispatchEvent(new Event('wheel'))
    const manual=scroll-3*window.innerHeight
    window.scrollTo({top:manual})
    window.dispatchEvent(new Event('scroll'));await paint()
    resized(rows().map(row=>({target:row.element})));await paint()
    expect(scroll).toBe(manual)
    expect(rows().some(row=>row.attributes('data-node-key')===key(last))).toBe(false)
  }finally{
    wrapper.unmount();Object.defineProperty(window,'scrollY',scrollY);vi.restoreAllMocks();vi.unstubAllGlobals()
  }
})
