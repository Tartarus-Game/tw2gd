const { createHash } = require('node:crypto');
const { targetSites, siteId } = require('./ir');

const hash = text => createHash('sha256').update(text).digest('hex');

// Ranges are inclusive, one-based generated lines. Statements include
// their nested bodies. Reporters without a direct emission range are mapped
// to their nearest emitted ancestor, not falsely to an exact column.
function createSourceMap(target, metadata) {
  const nodes = new WeakMap();
  const rows = new Map();
  for (const { node, id, owner, path, parent, script } of targetSites(target)) {
    const parentId = parent ? siteId(target.name, owner, parent.path) : null;
    const row = {
      id, owner, path, parent: parentId, opcode: node.opcode,
      blockId: node.blockId ?? null,
      type: node.type ?? null, yields: node.yields,
      entryBlock: script.id
    };
    rows.set(id, row);
    nodes.set(node, row);
  }
  metadata.sites = [...rows.values()];
  return {
    begin(node, line) {
      const row = nodes.get(node);
      if (!row) return null;
      row.line = line;
      return row;
    },
    end(row, lineEnd) {
      if (!row) return;
      if (lineEnd < row.line) {
        delete row.line;
        return;
      }
      row.lineEnd = lineEnd;
      row.mapping = 'emitted';
    },
    finish(lines, formatted) {
      const mapStart = line => formatted ? formatted.lineMap[line - 1] : line;
      const mapEnd = line => formatted ?
        (formatted.lineMap[line] ?? formatted.lines.length + 1) - 1 : line;
      for (const row of metadata.sites) {
        if (row.mapping === 'emitted') continue;
        const parent = rows.get(row.parent);
        if (parent?.line != null) {
          row.line = parent.line;
          row.lineEnd = parent.lineEnd;
          row.mapping = 'enclosing';
          row.sourceBlock = parent.blockId ?? parent.sourceBlock ?? parent.entryBlock;
        } else {
          row.mapping = 'unmapped';
        }
      }
      for (const row of [...metadata.functions, ...metadata.blocks, ...metadata.variables, ...metadata.sites]) {
        if (row.line != null) row.line = mapStart(row.line);
        if (row.lineEnd != null) row.lineEnd = mapEnd(row.lineEnd);
      }
      metadata.generatedSha256 = hash(lines.join('\n'));
    }
  };
}

function locate(map, file, line, content) {
  if (!Number.isInteger(line) || line < 1) throw Error('Expected a positive line number');
  const actor = map.actors.find(a => a.file === file);
  if (!actor) return null;
  if (content != null && actor.generatedSha256 !== hash(content)) throw Error('Source map is stale: ' + file);
  const includes = row => row.line <= line && line <= row.lineEnd;
  const sites = (actor.sites || []).filter(row => row.mapping === 'emitted' && includes(row))
    .sort((a, b) => (a.lineEnd - a.line) - (b.lineEnd - b.line) || b.path.length - a.path.length);
  return {
    target: actor.target,
    function: actor.functions.find(includes) || null,
    variable: actor.variables.find(includes) || null,
    site: sites[0] || null
  };
}
module.exports = { createSourceMap, locate };
