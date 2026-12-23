const fs = require('node:fs/promises');
const Zip = require('@turbowarp/jszip');
const demo = () => fs.readFile(__dirname + '/../examples/demo.sb3');
async function edit(change) {
  const zip = await Zip.loadAsync(await demo());
  const project = JSON.parse(await zip.file('project.json').async('string'));
  change(project.targets[1].blocks, project);
  zip.file('project.json', JSON.stringify(project));
  return zip.generateAsync({ type: 'nodebuffer' });
}

module.exports = { demo, edit };
