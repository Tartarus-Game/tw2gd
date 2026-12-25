const os = {
  tmpdir: () => '/tmp',
  homedir: () => '/home/user',
  platform: () => 'browser',
  arch: () => 'unknown',
  EOL: '\n',
};
export const tmpdir = os.tmpdir;
export const homedir = os.homedir;
export const platform = os.platform;
export const arch = os.arch;
export const EOL = os.EOL;
export default os;
