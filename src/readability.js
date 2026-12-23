// Presentation choices are independent of the optimization search. They can
// be combined, disabled individually, and compared against the legacy layout.
const keys = ['splitAssets', 'formatData', 'wrapExpressions', 'sourceMap', 'contextFreeProcedures', 'mathHelpers', 'typedState', 'commandProcedures', 'collapseCasts', 'arithmeticHelpers', 'numericArguments'];
const defaults = Object.freeze(Object.fromEntries(keys.map(k => [k, true])));
function resolveReadability(value) {
  if (value === false) return Object.fromEntries(keys.map(k => [k, false]));
  if (value == null || value === true) return {...defaults};
  for (const [key, enabled] of Object.entries(value)) {
    if (!keys.includes(key) || typeof enabled !== 'boolean') throw Error('Invalid readability option: '+key);
  }
  return {...defaults, ...value};
}
function parseReadability(flags) {
  let value = {};
  for (const flag of flags) {
    if (flag === '--compact') value = Object.fromEntries(keys.map(k => [k, false]));
    else if (flag === '--readable') value = {...defaults};
    else if (flag.startsWith('--readability=')) {
      const selected = flag.slice('--readability='.length).split(',').filter(Boolean);
      if (selected.some(k => !keys.includes(k))) throw Error('Unknown readability switch: '+selected.find(k=>!keys.includes(k)));
      value = Object.fromEntries(keys.map(k => [k, selected.includes(k)]));
    } else if (/^--(?:no-)?readable-/.test(flag)) {
      const enabled = !flag.startsWith('--no-');
      const key = flag.replace(/^--(?:no-)?readable-/, '');
      if (!keys.includes(key)) throw Error('Unknown readability switch: '+key);
      value[key] = enabled;
    }
  }
  return resolveReadability(value);
}
// Format generated single-line expressions without parsing or rewriting
// literals. Break only inside a GDScript grouping delimiter, where a
// newline is legal, and never within strings or comments.
function wrapLines(lines, width=110) {
  const result=[], lineMap=[];
  for (const line of lines) {
    lineMap.push(result.length+1);
    if(line.length<=width || /^\s*#/.test(line)) {result.push(line);continue;}
    let depth=0, quoted=false, escaped=false;
    const breaks=[];
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
      if(c==='"'){quoted=true;continue;}
      if(c==='#')break;
      if('([{'.includes(c))depth++;
      if(')]}'.includes(c))depth--;
      if(depth>0 && (c===',' || (c===' ' && /(?:[+*\/-]| and| or)$/.test(line.slice(0,i)))))breaks.push({at:i+1,depth});
    }
    const base=line.match(/^ */)[0];
    let start=0,indent='';
    while(indent.length+line.length-start>width){
      const limit=start+width-indent.length;
      const candidates=breaks.filter(b=>b.at>start+12 && b.at<=limit);
      const chosen=candidates.at(-1);
      if(!chosen)break;
      result.push(indent+line.slice(start,chosen.at).trimEnd());
      start=chosen.at;
      while(line[start]===' ')start++;
      indent=base+'    '.repeat(Math.min(chosen.depth,3));
    }
    result.push(indent+line.slice(start));
  }
  return {lines:result,lineMap};
}
module.exports = {keys, resolveReadability, parseReadability, wrapLines};
