import Zip from '@turbowarp/jszip';
import {compile} from '../src/compiler.ts';
import type {BrowserCompileOptions} from './options.ts';

export type {BrowserCompileOptions} from './options.ts';

export type CompileProgress = {
  phase: 'parse' | 'targets' | 'runtime' | 'zip';
  completed: number;
  total: number;
};

export type BrowserDiagnostic = {
  target?: string;
  block?: string;
  opcode?: string;
  reason: string;
};

function diagnostic(error: any): BrowserDiagnostic {
  return {
    target: error?.target ? String(error.target) : undefined,
    block: error?.block ? String(error.block) : undefined,
    opcode: error?.opcode ? String(error.opcode) : undefined,
    reason: String(error?.reason || error?.message || error),
  };
}

function outputBytes(content: any): string | Uint8Array {
  if (typeof content === 'string') return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  if (ArrayBuffer.isView(content)) return new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
  return String(content);
}

function checkOutputName(name: string): void {
  // Asset names originate in the input SB3. Do not let one escape the ZIP
  // root when a user extracts the downloaded project.
  if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..'))
    throw Error('Unsafe generated output path: ' + name);
}

/** Select and validate the public options; never forward arbitrary object keys. */
export function toCompilerOptions(options: BrowserCompileOptions): Record<string, any> {
  const zipLevel = options.zipLevel ?? 6;
  if (!Number.isInteger(zipLevel) || zipLevel < 0 || zipLevel > 9)
    throw Error('ZIP compression level must be an integer from 0 to 9');
  const trimTextures = options.trimTextures ?? 0;
  if (!Number.isInteger(trimTextures) || trimTextures < 0 || trimTextures > 255)
    throw Error('Texture trim threshold must be an integer from 0 to 255');
  return {
    simplify: options.simplify !== false,
    profile: options.profile,
    sourceBound: options.sourceBound === true,
    vsync: options.vsync !== false,
    readability: options.readability !== undefined ? options.readability : options.compact ? false : undefined,
    sparseTextures: options.sparseTextures === true,
    trimTextures: trimTextures > 1 ? trimTextures : 0,
    lift: options.lift || 'off',
    collision: options.collision || 'off',
    csharpHotspots: options.csharpHotspots === true,
    coverageProbe: options.coverageProbe === true,
    operatorMode: options.operatorMode || 'off',
    functionMode: !options.functionMode || options.functionMode === 'inherit' ? undefined : options.functionMode,
    operatorProfile: options.operatorProfile,
    operatorDecisions: options.operatorDecisions,
    allowReviewedDeviations: options.allowReviewedDeviations === true,
    names: options.names,
    entryProfile: options.entryProfile,
  };
}

/** Compile with the production compiler, then assemble the download in memory. */
export async function compileSb3(
  buffer: Uint8Array,
  options: BrowserCompileOptions = {},
  onProgress?: (progress: CompileProgress) => void,
) {
  // Validate the ZIP-only setting even when compilation returns diagnostics.
  const zipLevel = options.zipLevel ?? 6;
  const result = await compile(buffer, {...toCompilerOptions(options), onProgress});
  const errors = (result.ir.errors || []).map(diagnostic);
  const summary = {
    targets: result.ir.targets.length,
    files: result.files.size,
    bytes: 0,
  };
  // The CLI can emit a partial project for inspection. The public download is
  // deliberately all-or-nothing so an unsupported block is never silent.
  if (errors.length) return {zip: null, errors, summary};

  if (options.includeIr) {
    result.files.set('tw-ir.json', JSON.stringify(result.ir, null, 2) + '\n');
    summary.files = result.files.size;
  }
  const zip = new Zip();
  for (const [name, content] of result.files) {
    checkOutputName(name);
    zip.file(name, outputBytes(content));
  }
  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: zipLevel === 0 ? 'STORE' : 'DEFLATE',
    compressionOptions: {level: zipLevel},
  }, metadata => {
    onProgress?.({phase: 'zip', completed: Number(metadata.percent) || 0, total: 100});
  });
  onProgress?.({phase: 'zip', completed: 100, total: 100});
  summary.bytes = bytes.length;
  return {zip: bytes, errors: [], summary};
}
