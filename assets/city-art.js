/* Map decoration: Kenney Tiny Town (CC0) tiles + original silhouettes. */
(() => {
'use strict';
const ns='http://www.w3.org/2000/svg', tiles=window.OutpostTiles;
function el(tag,attributes,parent){const n=document.createElementNS(ns,tag); for(const k in attributes)n.setAttribute(k,attributes[k]);parent?.append(n);return n;}
function tile(parent,id,x,y,size=28){if(tiles[id])el('image',{href:tiles[id],x,y,width:size,height:size,'class':'pixel-tile'},parent);}
function shape(parent, rows, colors, x,y,scale){
 const g=el('g',{'shape-rendering':'crispEdges'},parent);
 rows.forEach((row,j)=>[...row].forEach((c,i)=>{if(colors[c])el('rect',{x:x+i*scale,y:y+j*scale,width:scale,height:scale,fill:colors[c]},g);}));
 return g;
}
const relics=[
 [25,16,[48,49,50,60,61,62]],[148,17,[96,97,50,108,109,62]],[253,27,[48,49,50,72,73,62]],
 [388,20,[48,49,50,60,61,62]],[533,29,[96,97,98,108,109,110]],[602,34,[48,49,60,61]],
 [28,182,[96,97,98,108,109,110]],[202,167,[48,49,50,60,61,62]],[296,142,[96,97,98,108,109,110]],
 [478,166,[48,49,50,72,73,62]],[565,155,[96,97,98,108,109,110]],
 [25,306,[48,49,50,60,61,62]],[189,306,[96,97,98,108,109,110]],[313,332,[48,49,50,72,73,62]],
 [561,315,[96,97,98,108,109,110]],[611,279,[48,49,60,61]]
];
const woods=[[11,103,4],[39,113,5],[55,87,6],[93,63,4],[112,51,5],[328,29,4],[344,42,4],[355,61,6],[360,20,5],[15,256,4],[45,258,6],[38,271,4],[110,304,4],[124,325,5],[147,341,6],[425,344,6],[446,338,4],[463,355,5],[517,217,4],[516,230,5],[528,210,4],[631,106,5],[627,139,6],[635,178,4],[588,269,5]];
const texture=[[106,69],[220,67],[295,17],[414,54],[586,50],[640,64],[34,154],[109,166],[153,152],[175,139],[317,116],[353,124],[457,114],[616,106],[575,201],[23,280],[134,233],[195,215],[251,254],[319,234],[388,292],[520,315],[650,261],[631,355],[240,364],[102,368]];
function terrain(m){
 const defs=el('defs',{},m);
 const grid=el('pattern',{id:'outpost-ground',width:32,height:32,patternUnits:'userSpaceOnUse'},defs);
 tile(grid,0,0,0,32);
 const fog=el('radialGradient',{id:'outpost-vignette'},defs);
 el('stop',{offset:'55%','stop-color':'#132743','stop-opacity':0},fog);
 el('stop',{offset:'100%','stop-color':'#132743','stop-opacity':.56},fog);
 el('rect',{width:660,height:388,fill:'#263d53'},m);
 el('rect',{width:660,height:388,fill:'url(#outpost-ground)',class:'ground-tile'},m);
 const water='M0 39 H40 V48 H70 V65 H86 V91 H71 V108 H50 V137 H27 V164 H0Z M537 388 V366 H557 V351 H579 V346 H608 V330 H639 V307 H660 V388Z';
 el('path',{d:water,fill:'#183d65',stroke:'#4f8195','stroke-width':4,'shape-rendering':'crispEdges'},m);
 const reflections=el('g',{class:'water-reflections','shape-rendering':'crispEdges'},m);
 const ripples=[[9,55,21],[16,63,42],[2,83,48],[18,92,25],[7,119,21],[0,135,16],[554,372,37],[587,361,26],[609,373,34],[632,347,18],[641,326,19],[619,384,17]];
 for(const [x,y,w] of ripples){el('rect',{x,y,width:w,height:2,fill:(x+y)%2?'#6b95b4':'#3f7c99',opacity:.68},reflections);}
 const g=el('g',{class:'town-decals'},m);
 for(const [x,y,contents] of relics){
   el('rect',{x:x-5,y:y-4,width:63,height:42,fill:'#2b4256',stroke:'#547088','stroke-width':1},g);
   contents.forEach((id,i)=>tile(g,id,x+(i%3)*18,y+Math.floor(i/3)*18,18));
 }
 for(const [x,y,id] of woods){tile(g,id,x,y,24);}
 for(const [i,[x,y]] of texture.entries()){
   tile(g,[15,17,30,33][i%4],x,y,16);
   el('path',{d:'M'+x+' '+(y+3)+'h4v2h5v2h-8v-2h-4z',fill:i%3===0?'#a2956d':'#767b5d','shape-rendering':'crispEdges'},g);
 }
 el('rect',{width:660,height:388,fill:'url(#outpost-vignette)'},m);
}
function road(m,e,a,b,closed,selected,closedLabel){
 const [x1,y1]=a,[x2,y2]=b,x=(x1+x2)/2,y=(y1+y2)/2;
 const g=el('g',{'data-map-road':e.a+'-'+e.b,'data-blocked':String(closed),'data-active-route':String(Boolean(selected)&&!closed)},m);
 const line=(color,w,d)=>el('line',{x1,y1,x2,y2,stroke:color,'stroke-width':w,'stroke-linecap':'round',...(d?{'stroke-dasharray':d}:{})},g);
 line('#16263d',19);line(selected&&!closed?'#ffce78':'#5a7888',14);line('#3d5263',11);
 line(closed?'#ffa078':selected?'#ffe097':'#94a3a8',closed?3:selected?3:1,closed?'3 4':'5 7');
 if(closed){
   const r=el('g',{transform:'translate('+x+' '+y+')','shape-rendering':'crispEdges'},g);
   el('rect',{x:-16,y:-5,width:32,height:10,fill:'#271a17',stroke:'#ec876a'},r);
   for(let i=-13;i<15;i+=6)el('path',{d:'M'+i+' 4l5-8h2l-5 8z',fill:'#ed966f'},r);
 }
 const t=el('text',{x,y:y-9,'text-anchor':'middle',class:'road-cost'},g);t.textContent=closed?closedLabel:e.minutes+'m';
}
const warehouse=['....aaaa....','...abbbba...','..abbbbbba..','.abbbbbbbba.','acccccccccca','adddddddddda','adeedddeedda','addddffdddda','addddffdddda','aaccccccccaa'];
const bunker=['....aaaa....','..aabbbbaa..','.abbbbbbbba.','abbbcccbbbba','abbcccbbbdda','aabbccbdddaa','aabbbbbbdaaa','aabbeebbdaaa','aaaaccaaaaaa'];
const vehicle=['..bbbb.....','..bcccbbbb.','.bbccdcccba','abbbbbbbbba','abdeeeeedba','.afaaaafa..','..f....f...'];
function landmark(m,n,x,y,selected,handling,hp){
 const role=n.type;
 const g=el('g',{'data-landmark':role,'data-highlighted':String(selected)},m);
 if(role==='junction'){el('rect',{x:x-4,y:y-4,width:8,height:8,fill:'#898b70',stroke:'#333a2d'},g);return;}
 el('ellipse',{cx:x,cy:y+1,rx:27,ry:22,fill:selected?'#ffc874':'#183247','fill-opacity':selected?.29:.86,stroke:selected?'#ffe191':'#618197','stroke-width':selected?2:1},g);
 if(selected) el('ellipse',{cx:x,cy:y,rx:32,ry:25,fill:'#ffcf74','fill-opacity':.14},g);
 if(role==='depot'){
  shape(g,warehouse,{a:'#252b24',b:'#d2a764',c:'#ead198',d:'#9a7951',e:'#5ee0cb',f:'#4a483c'},x-18,y-23,3);
  tile(g,104,x+19,y-13,18);
 }else{
  shape(g,bunker,{a:'#262c26',b:'#7f9476',c:'#a8c79b',d:'#516754',e:'#eceb9b'},x-18,y-16,3);
  el('rect',{x:x+17,y:y-15,width:4,height:13,fill:'#b9e08b'},g);
 }
 if(handling)el('circle',{cx:x+21,cy:y-16,r:5,fill:'#f6d780',stroke:'#312c19','stroke-width':2},g);
 if(Number.isFinite(hp)){el('rect',{x:x-14,y:y+12,width:28,height:4,fill:'#142138',stroke:'#789db0','stroke-width':.6},g);el('rect',{x:x-13,y:y+13,width:26*hp/100,height:2,fill:hp<50?'#f1917f':'#a0eee0'},g);const supply=el('text',{x:x+31,y:y+15,'text-anchor':'middle',class:'supply-value',fill:hp<50?'#ffb4a0':'#b9fff0'},g);supply.textContent=hp+'/100';}
 const label=el('text',{x,y:y+29,'text-anchor':'middle',class:'town-label'},g);label.textContent=n.name;
}
function courier(m,c,i,x,y,statusLabel){
 const active=c.status!=='idle', g=el('g',{'data-courier-sprite':c.id},m);
 const colors=['#ffd57b','#b6e4a2','#ffc1a1'];
 const color=colors[i]||colors[0];
 el('rect',{x:x-15,y:y-28,width:30,height:24,rx:2,fill:'#21251d',stroke:active?color:'#777e65','stroke-width':active?1.5:1},g);
 shape(g,vehicle,{a:'#10160f',b:color,c:'#cad4b7',d:'#a98155',e:active?'#a2d078':'#687562',f:'#72756b'},x-11,y-24,2);
 const t=el('text',{x:x+14,y:y-23,'text-anchor':'middle',class:'rover-id'},g);t.textContent=String(i+1);
 const alt=el('title',{},g);alt.textContent=c.name+' · '+statusLabel;
}
window.OutpostArt={terrain,road,landmark,courier};
})();