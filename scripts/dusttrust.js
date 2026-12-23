// Run node scripts/dusttrust.js to restore the original project under build/.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function readDusttrust() {
  const data = Buffer.concat(['00', '01', '02'].map((suffix) =>
    fs.readFileSync(path.join(__dirname, '../test/fixtures', 'dusttrust.sb3.part' + suffix))
  ));
  const expected = '761ac0856795c74d7fad8f5ac724050d368a83120fb1758a8da595ed80efbf8e';
  if (createHash('sha256').update(data).digest('hex') !== expected) {
    throw new Error('Dusttrust SB3 checksum mismatch');
  }
  return data;
}

if (require.main === module) {
  const output = path.join(__dirname, '../build/dusttrust.sb3');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, readDusttrust(), { flag: 'wx' });
  console.log(output);
}

module.exports = { readDusttrust };
