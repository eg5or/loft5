import * as T from 'three'
import type { Finish } from './effects-bake.js'

// One family selects the detail map. Pitch is a period in metres, not a UV multiplier.
type Swatch = [name:string, hex:string, pattern:Finish, pitch:number, roughness:number, metal:number, sound:string]
const palette:Record<string,Swatch> = {
 oak:['Дуб','b88353','wood',.84,.49,0,'wood'],
 walnut:['Орех','6a402b','wood',.59,.38,0,'wood'],
 pine:['Сосна','dbb480','wood',1.14,.55,0,'wood'],
 ash:['Ясень','d1af89','wood',1.25,.51,0,'wood'],
 plywood:['Фанера','bb9164','wood',.39,.66,0,'wood'],
 concrete:['Бетон','898782','concrete',1.25,.87,0,'stone'],
 brick:['Кирпич','ad6446','brick',.52,.83,0,'stone'],
 plaster:['Штукатурка','eadfcd','plaster',.42,.89,0,'stone'],
 stone:['Травертин','d5bd98','stone',.72,.53,0,'stone'],
 marble:['Мрамор','e7dece','marble',1.45,.24,.03,'stone'],
 glass:['Стекло','bddad5','glass',.32,.08,.08,'glass'],
 mist:['Матовое стекло','d4e4e0','glass',.13,.53,.03,'glass'],
 mirror:['Зеркальный металл','e9eef1','glass',.57,.045,.93,'metal'],
 brass:['Латунь','d8a95b','brass',.26,.34,.81,'metal'],
 copper:['Медь','bc6f4a','brass',.29,.43,.84,'metal'],
 aluminium:['Алюминий','cacbcc','brass',.34,.42,.71,'metal'],
 steel:['Сталь','909496','brass',.18,.32,.78,'metal'],
 leather:['Кожа','864428','leather',.085,.46,0,'soft'],
 velvet:['Бархат','656647','fabric',.08,.94,0,'soft'],
 cotton:['Хлопок','d8c6a9','fabric',.115,.96,0,'soft'],
 boucle:['Букле','eadac3','boucle',.24,.9,0,'soft'],
 wool:['Шерсть','bda883','boucle',.19,.97,0,'soft'],
 linen:['Лён','d4bf9e','fabric',.177,.93,0,'soft'],
 plastic:['Пластик','555351','plaster',.09,.45,0,'polymer'],
 silicone:['Силикон','6a7579','plaster',.065,.8,0,'soft'],
 rubber:['Резина','333235','leather',.04,.92,0,'soft'],
 ceramic:['Керамика','e9e3cb','glaze',.23,.33,.01,'ceramic'],
 porcelain:['Фарфор','fbf7f0','glaze',.15,.17,.03,'ceramic'],
 paper:['Бумага','f2e4c8','paper',.09,.87,0,'paper'],
 leaf:['Листва','637638','leaf',.14,.53,0,'leaf']
}
const variants=['','-pale','-deep']
export const materials=Object.entries(palette).flatMap(([key,[name,hex,pattern,period,roughness,metalness,sound]])=>
 variants.map((ending,i)=>{
  const c=new T.Color('#'+hex)
  if(i===1)c.lerp(new T.Color('#fff3db'),.28)
  if(i===2)c.multiplyScalar(.47)
  return {key:key+ending,name:name+['',' · светлый',' · тёмный'][i],color:'#'+c.getHexString(),pattern,period,
    roughness:Math.min(.99,roughness+[0,.045,-.025][i]),metalness,sound,origin:'LOFT5 procedural',units:'m'}
 }))
const index = new Map(materials.map(m=>[m.key,m]))
export function finish(key:string,wear=0,color?:string) {
 const m=index.get(key)??index.get('plaster')!
 const glass=key==='glass'||key==='mist'
 const surface=new T.MeshStandardMaterial({color:color??m.color,metalness:m.metalness,roughness:m.roughness,
   transparent:glass,opacity:glass?(key==='glass'?0.23:0.65):1,depthWrite:!glass})
 surface.userData.finish={...m,wear:T.MathUtils.clamp(wear,0,1)}
 surface.name='loft5/'+m.key
 return surface
}
export function hasMaterial(key:unknown){return typeof key==='string' && index.has(key)}
