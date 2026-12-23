// Existing simple, single-thread lab programs keep their explicit yield-grid
// backend. Switch to the thread scheduler only for semantics that need it.
const threadOpcodes = new Set([
  'event.broadcast','event.broadcastAndWait','control.createClone','control.deleteClone',
  'control.stopAll','control.stopOthers','control.for','looks.switchBackdrop','looks.nextBackdrop','looks.switchBackdropAndWait',
]);
const threadHats = new Set([
  'event_whenbroadcastreceived','control_start_as_clone','event_whenstageclicked',
  'event_whenbackdropswitchesto','event_whengreaterthan',
]);
function needsScheduler(ir){
  let result=false;
  function visit(node,proc){
    if(!node?.opcode||!node.inputs)return;
    if(threadOpcodes.has(node.opcode)||(proc&&node.opcode==='control.stopScript')||
      (node.opcode==='control.while'&&!node.yields)||
      (node.opcode==='compat'&&['looks_switchbackdroptoandwait','sensing_askandwait','motion_glidesecstoxy','motion_glideto','looks_sayforsecs','looks_thinkforsecs','sound_setvolumeto','sound_changevolumeby'].includes(node.inputs.opcode)))result=true;
    for(const input of Object.values(node.inputs)){
      if(input?.opcode&&input.inputs)visit(input,proc);
      if(Array.isArray(input?.blocks))input.blocks.forEach(b=>visit(b,proc));
      if(Array.isArray(input))input.forEach(b=>visit(b,proc));
    }
  }
  for(const t of ir.targets){
    for(const s of t.scripts){if(threadHats.has(s.event))result=true;s.body.forEach(b=>visit(b,false));}
    for(const p of t.procedures)p.body.forEach(b=>visit(b,true));
  }
  return result;
}
module.exports={needsScheduler};
