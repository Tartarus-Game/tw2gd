// Traverse TurboWarp's structured IR, not the SB3 block graph. Only visit
// actual nodes (including reporters), not compat descriptors or literal
// objects. Paths retain the existing public operator site identity.
function isNode(value) {
  return value !== null && typeof value === 'object' &&
    typeof value.opcode === 'string' && typeof value.yields === 'boolean' &&
    value.inputs !== null && typeof value.inputs === 'object';
}

function* walkIR(value, path = 'body', parent = null) {
  if (!value || typeof value !== 'object') return;
  if (isNode(value)) {
    const row = { node: value, path, parent };
    yield row;
    // Constant inputs are data, even when they resemble IR.
    if (value.opcode !== 'constant') yield* walkIR(value.inputs, path + '.inputs', row);
  } else if (Array.isArray(value)) {
    for (const [i, child] of value.entries()) yield* walkIR(child, path + '.' + i, parent);
  } else {
    for (const [key, child] of Object.entries(value)) yield* walkIR(child, path + '.' + key, parent);
  }
}

const siteId = (target, owner, path) => JSON.stringify([target, owner, path]);

function* targetSites(target) {
  for (const script of [...target.scripts, ...target.procedures]) {
    const owner = script.variant || script.id;
    for (const row of walkIR(script.body))
      yield { ...row, owner, script, id: siteId(target.name, owner, row.path) };
  }
}

module.exports = { isNode, walkIR, siteId, targetSites };
