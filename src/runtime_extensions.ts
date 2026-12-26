/**
 * Project-local Runtime extension contracts.
 *
 * Runtime extensions are intentionally explicit. The compiler can validate a
 * manifest and produce a GDScript adapter skeleton, but it does not attempt to
 * emulate Scratch VM hooks or discover arbitrary plugin code.
 */

export type RuntimeExtensionOpcode = {
  opcode: string;
  method: string;
  capability?: string;
};

export type RuntimeExtensionManifest = {
  name: string;
  version: string;
  apiVersion?: string;
  adapter?: string;
  opcodes: RuntimeExtensionOpcode[];
};

export type RuntimeExtensionIssue = {
  extension: string;
  opcode: string;
  capability: string;
  reason: string;
};

export type RuntimeExtensionValidation = {
  manifest: RuntimeExtensionManifest | null;
  issues: RuntimeExtensionIssue[];
};

const asNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

function issue(
  extension: string,
  opcode: string,
  capability: string,
  reason: string,
): RuntimeExtensionIssue {
  return { extension, opcode, capability, reason };
}

/** Validate and normalize a project-local `extensions/*.manifest.json` value. */
export function validateRuntimeExtensionManifest(value: unknown): RuntimeExtensionValidation {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const extension = asNonEmptyString(input.name) ? input.name.trim() : '<unnamed-extension>';
  const version = asNonEmptyString(input.version) ? input.version.trim() : '';
  const apiVersion = input.apiVersion === undefined ? undefined : String(input.apiVersion).trim();
  const adapter = asNonEmptyString(input.adapter) ? input.adapter.trim() : undefined;
  const issues: RuntimeExtensionIssue[] = [];

  if (!version) {
    issues.push(issue(extension, '<manifest>', 'manifest.version', 'missing extension version'));
  }
  if (apiVersion !== undefined && !apiVersion) {
    issues.push(issue(extension, '<manifest>', 'manifest.apiVersion', 'api version must be non-empty'));
  }
  if (adapter && (adapter.includes('..') || adapter.startsWith('/') || /^[A-Za-z]:/.test(adapter))) {
    issues.push(issue(extension, '<manifest>', 'manifest.adapter', 'adapter path must stay inside extensions/'));
  }

  const rawOpcodes = input.opcodes;
  const normalized: RuntimeExtensionOpcode[] = [];
  if (Array.isArray(rawOpcodes)) {
    rawOpcodes.forEach((entry, index) => {
      const row = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
      const opcode = asNonEmptyString(row.opcode) ? row.opcode.trim() : `<opcode-${index}>`;
      const method = asNonEmptyString(row.method) ? row.method.trim() : '';
      const capability = asNonEmptyString(row.capability) ? row.capability.trim() : opcode;
      if (!method) {
        issues.push(issue(extension, opcode, capability, 'missing adapter method'));
      } else if (!/^[A-Za-z_]\w*$/.test(method)) {
        issues.push(issue(extension, opcode, capability, `invalid GDScript method name ${method}`));
      } else {
        normalized.push({ opcode, method, capability });
      }
    });
  } else if (rawOpcodes && typeof rawOpcodes === 'object') {
    // Accept a compact map for hand-authored manifests:
    // { "my.opcode": { "method": "my_opcode", "capability": "..." } }
    for (const [opcodeKey, entry] of Object.entries(rawOpcodes as Record<string, unknown>)) {
      const row = typeof entry === 'string'
        ? { method: entry }
        : entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
      const opcode = opcodeKey.trim() || '<unnamed-opcode>';
      const method = asNonEmptyString(row.method) ? row.method.trim() : '';
      const capability = asNonEmptyString(row.capability) ? row.capability.trim() : opcode;
      if (!method) {
        issues.push(issue(extension, opcode, capability, 'missing adapter method'));
      } else if (!/^[A-Za-z_]\w*$/.test(method)) {
        issues.push(issue(extension, opcode, capability, `invalid GDScript method name ${method}`));
      } else {
        normalized.push({ opcode, method, capability });
      }
    }
  } else {
    issues.push(issue(extension, '<manifest>', 'manifest.opcodes', 'missing opcode declarations'));
  }

  const seenOpcodes = new Set<string>();
  const seenMethods = new Set<string>();
  for (const entry of normalized) {
    if (seenOpcodes.has(entry.opcode)) {
      issues.push(issue(extension, entry.opcode, entry.capability || entry.opcode, 'duplicate opcode declaration'));
    }
    if (seenMethods.has(entry.method)) {
      issues.push(issue(extension, entry.opcode, entry.capability || entry.opcode, 'duplicate adapter method'));
    }
    seenOpcodes.add(entry.opcode);
    seenMethods.add(entry.method);
  }

  if (issues.length > 0) return { manifest: null, issues };
  return {
    manifest: {
      name: extension,
      version,
      ...(apiVersion ? { apiVersion } : {}),
      ...(adapter ? { adapter } : {}),
      opcodes: normalized,
    },
    issues: [],
  };
}

/**
 * Report every declared opcode for which a project adapter has no explicit
 * method. `implementedMethods` may come from a generated adapter inspection or
 * from a user-provided list during a build.
 */
export function missingRuntimeAdapterMethods(
  manifest: RuntimeExtensionManifest,
  implementedMethods: Iterable<string>,
): RuntimeExtensionIssue[] {
  const implemented = new Set(implementedMethods);
  return manifest.opcodes
    .filter(entry => !implemented.has(entry.method))
    .map(entry => issue(
      manifest.name,
      entry.opcode,
      entry.capability || entry.opcode,
      `missing Runtime adapter method ${entry.method}`,
    ));
}

/** Generate a deliberately explicit GDScript adapter skeleton. */
export function generateRuntimeAdapterTemplate(manifest: RuntimeExtensionManifest): string {
  const safeName = manifest.name.replace(/[^A-Za-z0-9_]/g, '_');
  const lines = [
    `# Generated adapter template for ${manifest.name} ${manifest.version}`,
    `# Runtime API: ${manifest.apiVersion || 'current'}`,
    '# Implement every method below. The generated actor passes raw Actor, Stage,',
    '# Scheduler and SceneTree references so this adapter can own its migration.',
    `extends RefCounted\n`,
    `const EXTENSION_NAME := ${JSON.stringify(manifest.name)}`,
    `const EXTENSION_VERSION := ${JSON.stringify(manifest.version)}`,
    `const ADAPTER_ID := ${JSON.stringify(safeName)}`,
    '',
  ];
  for (const entry of manifest.opcodes) {
    lines.push(
      `## ${entry.opcode} (${entry.capability || entry.opcode})`,
      `func ${entry.method}(actor, stage, scheduler, scene_tree, args: Array = []):`,
      `\tpush_error("Implement ${entry.opcode} in ${safeName}.${entry.method}")`,
      '\treturn null',
      '',
    );
  }
  return `${lines.join('\n')}\n`;
}

