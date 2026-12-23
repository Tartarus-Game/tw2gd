const { InputType } = require('scratch-vm/src/compiler/enums');

// Walk every reachable call site, including nested loop and branch bodies.
// A warp variant gets its own signature, independent of the regular version.
function numericParameters(target) {
  const masks = new Map();
  function visit(blocks) {
    for (const { opcode, inputs } of blocks) {
      if (opcode === 'procedures.call') {
        const seen = masks.get(inputs.variant) || [];
        masks.set(
          inputs.variant,
          inputs.arguments.map((arg, i) => (seen[i] || 0) | arg.type),
        );
      }
      for (const nested of [inputs.do, inputs.whenTrue, inputs.whenFalse]) {
        if (nested?.blocks) visit(nested.blocks);
      }
    }
  }
  for (const script of [...target.scripts, ...target.procedures]) visit(script.body);
  const result = new Map();
  for (const [variant, types] of masks) {
    result.set(
      variant,
      types.map((type) => type !== 0 && (type & ~InputType.NUMBER) === 0),
    );
  }
  return result;
}
module.exports = { numericParameters };
