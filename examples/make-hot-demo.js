// Synthetic, reproducible numerical hotspot fixture. This is deliberately
// separate from the community-origin project corpus.
const fs = require('node:fs/promises');
const Zip = require('@turbowarp/jszip');
const demo = require('./make-demo');
async function hotDemo() {
  const zip = await Zip.loadAsync(await demo());
  const project = JSON.parse(await zip.file('project.json').async('string'));
  const b = project.targets[1].blocks;
  b.move = {
    ...b.loop,
    parent: 'definition',
    next: null,
    inputs: { TIMES: [1, [4, '1000']], SUBSTACK: [2, 'inc'] },
  };
  b.inc.parent = 'move';
  b.inc.inputs.VALUE = [3, 'amount', [4, '1']];
  b.amount.parent = 'inc';
  b.check.next = 'again';
  b.again = { ...b.call, parent: 'check', inputs: { arg: [1, [10, 'hello']] } };
  zip.file('project.json', JSON.stringify(project));
  return zip.generateAsync({ type: 'nodebuffer' });
}
if (require.main === module)
  hotDemo()
    .then((b) => fs.writeFile(process.argv[2] || 'hot-demo.sb3', b))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
module.exports = hotDemo;
