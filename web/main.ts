import {defaultReadability, readabilityOptions} from './options.ts';
import {optionHelp} from './help.ts';
import type {BrowserCompileOptions, FunctionMode, OperatorMode} from './options.ts';

type Summary = {targets: number; files: number; bytes: number};
type Diagnostic = {target?: string; block?: string; opcode?: string; reason: string};
type WorkerMessage = {
  id: number;
  type: 'progress' | 'done' | 'error';
  message?: string;
  value?: number;
  zip?: ArrayBuffer | null;
  errors?: Diagnostic[];
  summary?: Summary;
};

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const dropzone = byId<HTMLDivElement>('dropzone');
const fileInput = byId<HTMLInputElement>('file-input');
const compileButton = byId<HTMLButtonElement>('compile');
const downloadButton = byId<HTMLButtonElement>('download');
const optionsRoot = byId<HTMLDivElement>('options-root');
const optimization = byId<HTMLSelectElement>('optimization');
const optimizationCustom = byId<HTMLDivElement>('optimization-custom');
const readabilityPreset = byId<HTMLSelectElement>('readability-preset');
const status = byId<HTMLParagraphElement>('status');
const errorBox = byId<HTMLDivElement>('error');
const diagnosticList = byId<HTMLUListElement>('diagnostics');
const resultPanel = byId<HTMLElement>('result');
const fileMeta = byId<HTMLParagraphElement>('file-meta');
const progressPanel = byId<HTMLDivElement>('progress-panel');
const progressBar = byId<HTMLProgressElement>('compile-progress');
const progressStage = byId<HTMLSpanElement>('progress-stage');
const progressPercent = byId<HTMLSpanElement>('progress-percent');
const tooltip = byId<HTMLDivElement>('option-tooltip');

let selected: File | null = null;
let download: Uint8Array | null = null;
let downloadName = 'tw2gd-project.zip';
let busy = false;
let request = 0;
let worker: Worker | null = null;
let currentProgress = 0;
let tooltipControl: HTMLElement | null = null;

const readabilityInputs = new Map<string, HTMLInputElement>();
for (const option of readabilityOptions) {
  const label = document.createElement('label');
  label.className = 'check-option readability-option';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = 'readability-' + option.key;
  input.dataset.option = '';
  input.checked = defaultReadability[option.key] !== false;
  const text = document.createElement('span');
  text.textContent = option.label;
  const hint = document.createElement('small');
  hint.textContent = option.key + ' · ' + option.hint;
  text.append(hint);
  label.append(input, text);
  byId<HTMLDivElement>('readability-options').append(label);
  readabilityInputs.set(option.key, input);
}

const optionControls = Array.from(optionsRoot.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-option]'));

function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function setStatus(message: string, working = false): void {
  status.textContent = message;
  status.classList.toggle('working', working);
}

function setProgress(value: number, message: string): void {
  currentProgress = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  progressPanel.hidden = false;
  progressBar.value = currentProgress;
  progressBar.textContent = Math.round(currentProgress) + '%';
  progressStage.textContent = message;
  progressPercent.textContent = Math.round(currentProgress) + '%';
}

function resetProgress(): void {
  currentProgress = 0;
  progressPanel.hidden = true;
  progressBar.value = 0;
  progressStage.textContent = '准备中…';
  progressPercent.textContent = '0%';
}

function showError(message: string, diagnostics: Diagnostic[] = []): void {
  errorBox.hidden = false;
  errorBox.querySelector('p')!.textContent = message;
  diagnosticList.replaceChildren();
  for (const item of diagnostics) {
    const li = document.createElement('li');
    const location = [item.target, item.opcode, item.block].filter(Boolean).join(' · ');
    li.textContent = (location ? location + '：' : '') + item.reason;
    diagnosticList.append(li);
  }
}

function clearError(): void {
  errorBox.hidden = true;
  diagnosticList.replaceChildren();
}

function updateButtons(): void {
  const customOptimization = optimization.value === 'custom';
  const customReadability = readabilityPreset.value === 'custom';
  optimizationCustom.hidden = !customOptimization;
  for (const control of optionControls) control.disabled = busy;
  for (const key of ['numeric-parameters', 'literal-repeat'])
    byId<HTMLInputElement>(key).disabled = busy || !customOptimization;
  for (const input of readabilityInputs.values()) input.disabled = busy || !customReadability;
  compileButton.disabled = busy || !selected || !worker;
  downloadButton.disabled = busy || !download;
  fileInput.disabled = busy;
  dropzone.setAttribute('aria-disabled', String(busy));
}

function invalidateResult(): void {
  if (busy) return;
  download = null;
  resultPanel.hidden = true;
  clearError();
  resetProgress();
  setStatus('选项已更改，请重新编译以生成匹配的 ZIP。');
  updateButtons();
}

function applyReadabilityPreset(): void {
  if (readabilityPreset.value === 'custom') return;
  const compact = readabilityPreset.value === 'compact';
  for (const [key, input] of readabilityInputs)
    input.checked = compact ? false : defaultReadability[key] !== false;
}

function applyOptimizationPreset(): void {
  if (optimization.value === 'custom') return;
  const enabled = optimization.value === 'optimized';
  byId<HTMLInputElement>('numeric-parameters').checked = enabled;
  byId<HTMLInputElement>('literal-repeat').checked = enabled;
}

function handleOptionChange(event: Event): void {
  if (busy) return;
  if (event.target === readabilityPreset) applyReadabilityPreset();
  if (event.target === optimization) applyOptimizationPreset();
  updateButtons();
  invalidateResult();
}

function chooseFile(file: File | undefined): void {
  if (busy || !file) return;
  if (!file.name.toLowerCase().endsWith('.sb3')) {
    showError('请选择 Scratch 3 的 .sb3 文件。');
    return;
  }
  selected = file;
  download = null;
  resultPanel.hidden = true;
  clearError();
  resetProgress();
  fileMeta.hidden = false;
  fileMeta.textContent = file.name + ' · ' + formatBytes(file.size);
  const base = file.name.replace(/\.sb3$/i, '').replace(/[\\/:*?"<>|]+/g, '-').trim();
  downloadName = (base || 'tw2gd-project') + '.godot.zip';
  setStatus('已选择项目，可以开始本地编译。');
  updateButtons();
}

function fail(message: string): void {
  busy = false;
  download = null;
  resultPanel.hidden = true;
  if (!progressPanel.hidden) setProgress(currentProgress, '编译未完成。');
  setStatus('编译未完成。');
  showError(message);
  updateButtons();
}

function finish(message: WorkerMessage): void {
  if (message.id !== request) return;
  if (message.type === 'error') {
    fail(message.message || '浏览器编译器发生未知错误。');
    return;
  }
  if (message.type !== 'done') return;
  busy = false;
  const errors = message.errors || [];
  if (errors.length || !message.zip) {
    download = null;
    resultPanel.hidden = true;
    setProgress(currentProgress, '编译停止：请查看诊断。');
    setStatus('发现尚未支持的内容，未生成下载。');
    showError('请根据下面的诊断调整项目或选项，或使用 Node CLI 查看完整兼容性信息。', errors);
    updateButtons();
    return;
  }
  download = new Uint8Array(message.zip);
  const summary = message.summary || {targets: 0, files: 0, bytes: download.length};
  byId('result-targets').textContent = String(summary.targets);
  byId('result-files').textContent = String(summary.files);
  byId('result-size').textContent = formatBytes(summary.bytes || download.length);
  resultPanel.hidden = false;
  clearError();
  setProgress(100, '编译完成，ZIP 已生成。');
  setStatus('编译完成。ZIP 已在当前浏览器中生成。');
  updateButtons();
}

function numberOption(id: string, label: string, minimum: number, maximum: number): number {
  const raw = byId<HTMLInputElement>(id).value.trim();
  const value = Number(raw);
  if (!raw || !Number.isInteger(value) || value < minimum || value > maximum)
    throw Error(`${label}必须是 ${minimum}–${maximum} 之间的整数。`);
  return value;
}

async function readJsonOption(id: string, label: string): Promise<Record<string, any> | undefined> {
  const file = byId<HTMLInputElement>(id).files?.[0];
  if (!file) return undefined;
  if (file.size > 4 * 1024 * 1024) throw Error(label + '超过 4 MB，请缩小后重试。');
  let value: any;
  try {
    value = JSON.parse(await file.text());
  } catch (error: any) {
    throw Error(label + '不是有效 JSON：' + String(error?.message || error));
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(label + '的顶层必须是 JSON 对象。');
  return value;
}

async function readOptions(): Promise<BrowserCompileOptions> {
  const optimizationMode = optimization.value;
  const readabilityMode = readabilityPreset.value;
  const readability = readabilityMode === 'default' ? undefined : readabilityMode === 'compact' ? false :
    Object.fromEntries([...readabilityInputs].map(([key, input]) => [key, input.checked]));
  const [names, entryProfile, operatorProfile, operatorDecisions] = await Promise.all([
    readJsonOption('names-overlay', '命名 Alias'),
    readJsonOption('entry-profile', '入口 Profile'),
    readJsonOption('operator-profile', '算子观测 Profile'),
    readJsonOption('operator-decisions', '人工复核 Decisions'),
  ]);
  return {
    simplify: optimizationMode !== 'baseline',
    profile: optimizationMode === 'custom' ? {
      numericParameters: byId<HTMLInputElement>('numeric-parameters').checked,
      literalRepeat: byId<HTMLInputElement>('literal-repeat').checked,
    } : undefined,
    sourceBound: byId<HTMLInputElement>('source-bound').checked,
    vsync: byId<HTMLInputElement>('vsync').checked,
    readability,
    sparseTextures: byId<HTMLInputElement>('sparse-textures').checked,
    trimTextures: numberOption('trim-textures', 'Alpha 裁剪阈值', 0, 255),
    lift: byId<HTMLSelectElement>('lift').value as 'off' | 'bones',
    collision: byId<HTMLSelectElement>('collision').value as 'off' | 'analytic',
    csharpHotspots: byId<HTMLInputElement>('csharp-hotspots').checked,
    coverageProbe: byId<HTMLInputElement>('coverage-probe').checked,
    includeIr: byId<HTMLInputElement>('include-ir').checked,
    operatorMode: byId<HTMLSelectElement>('operator-mode').value as OperatorMode,
    functionMode: byId<HTMLSelectElement>('function-mode').value as FunctionMode,
    operatorProfile,
    operatorDecisions,
    allowReviewedDeviations: byId<HTMLInputElement>('allow-reviewed-deviations').checked,
    names,
    entryProfile,
    zipLevel: numberOption('zip-level', 'ZIP 压缩级别', 0, 9),
  };
}

function hideOptionHelp(): void {
  tooltipControl = null;
  tooltip.hidden = true;
  tooltip.setAttribute('aria-hidden', 'true');
  tooltip.replaceChildren();
}

function positionOptionHelp(control: HTMLElement): void {
  if (tooltip.hidden) return;
  const anchor = control.closest('label') || control;
  const rect = anchor.getBoundingClientRect();
  const margin = 12;
  const gap = 10;
  tooltip.style.maxWidth = Math.max(0, Math.min(440, window.innerWidth - margin * 2)) + 'px';
  tooltip.style.left = '0px';
  tooltip.style.top = '0px';
  const box = tooltip.getBoundingClientRect();
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - box.width - margin));
  let top = rect.bottom + gap;
  if (top + box.height > window.innerHeight - margin)
    top = rect.top - box.height - gap;
  top = Math.max(margin, Math.min(top, window.innerHeight - box.height - margin));
  tooltip.style.left = Math.round(left) + 'px';
  tooltip.style.top = Math.round(top) + 'px';
}

function showOptionHelp(control: HTMLElement): void {
  const help = optionHelp[control.id];
  if (!help) {
    hideOptionHelp();
    return;
  }
  if (tooltipControl !== control) {
    tooltipControl = control;
    const title = document.createElement('strong');
    title.textContent = help.title;
    const body = document.createElement('span');
    body.textContent = help.body;
    tooltip.replaceChildren(title, body);
    tooltip.hidden = false;
    tooltip.setAttribute('aria-hidden', 'false');
  }
  positionOptionHelp(control);
}

function installOptionHelp(): void {
  for (const control of optionControls) {
    const help = optionHelp[control.id];
    const label = control.closest('label');
    if (!help || !label) throw Error('缺少编译选项说明：' + control.id);
    label.classList.add('has-tooltip');
    const description = document.createElement('span');
    description.className = 'sr-only';
    description.lang = 'zh-CN';
    description.id = control.id + '-help';
    description.textContent = help.title + '：' + help.body;
    label.after(description);
    const describedBy = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    describedBy.push(description.id);
    control.setAttribute('aria-describedby', describedBy.join(' '));
    label.addEventListener('pointerenter', () => showOptionHelp(control));
    label.addEventListener('pointerleave', () => {
      if (tooltipControl === control && !label.contains(document.activeElement)) hideOptionHelp();
    });
    control.addEventListener('focusin', () => showOptionHelp(control));
    control.addEventListener('focusout', event => {
      if (tooltipControl === control && !label.contains((event as FocusEvent).relatedTarget as Node | null))
        hideOptionHelp();
    });
  }
}

installOptionHelp();
window.addEventListener('resize', () => {
  if (tooltipControl) positionOptionHelp(tooltipControl);
});
window.addEventListener('scroll', () => {
  if (tooltipControl) positionOptionHelp(tooltipControl);
}, true);
for (const details of document.querySelectorAll('details'))
  details.addEventListener('toggle', () => {
    if (!details.open) hideOptionHelp();
  });

try {
  // Keep the URL expression dynamic: esbuild must emit the worker as a
  // separate entry, not try to inline it into the UI bundle.
  const workerFile = './compiler.worker.js';
  worker = new Worker(new URL(workerFile, import.meta.url), {type: 'module'});
  worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const message = event.data;
    if (message.id !== request) return;
    if (message.type === 'progress') {
      const text = message.message || '正在编译…';
      setProgress(message.value || 0, text);
      setStatus(text, true);
    } else finish(message);
  };
  worker.onerror = event => {
    worker?.terminate();
    worker = null;
    fail('编译 Worker 意外停止：' + (event.message || '请刷新页面后重试。'));
  };
} catch (error: any) {
  showError('无法启动浏览器编译器：' + String(error?.message || error) + '。请通过 HTTP(S) 打开页面，不要直接双击 HTML 文件。');
}

if (location.protocol === 'file:') {
  worker?.terminate();
  worker = null;
  showError('请通过本地 HTTP 服务器或 GitHub Pages 打开页面；file:// 通常不允许启动 module Worker。');
}

optionsRoot.addEventListener('input', handleOptionChange);
optionsRoot.addEventListener('change', handleOptionChange);

dropzone.addEventListener('click', () => {
  if (!busy) fileInput.click();
});
dropzone.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!busy) fileInput.click();
  }
});
for (const name of ['dragenter', 'dragover']) {
  dropzone.addEventListener(name, event => {
    event.preventDefault();
    if (!busy) dropzone.classList.add('dragging');
  });
}
for (const name of ['dragleave', 'drop']) {
  dropzone.addEventListener(name, event => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
  });
}
dropzone.addEventListener('drop', event => {
  if (!busy) chooseFile(event.dataTransfer?.files[0]);
});
fileInput.addEventListener('change', () => {
  chooseFile(fileInput.files?.[0]);
  fileInput.value = '';
});

compileButton.addEventListener('click', async () => {
  if (!selected || !worker || busy) return;
  hideOptionHelp();
  busy = true;
  download = null;
  resultPanel.hidden = true;
  clearError();
  setProgress(0, '正在读取本地文件与配置…');
  setStatus('正在读取本地文件与配置…', true);
  updateButtons();
  const id = ++request;
  try {
    const buffer = await selected.arrayBuffer();
    if (id !== request) return;
    const options = await readOptions();
    if (id !== request) return;
    setStatus('已启动本地 Worker，等待编译进度…', true);
    worker.postMessage({id, type: 'compile', buffer, options}, [buffer]);
  } catch (error: any) {
    if (id === request) fail('读取或启动编译失败：' + String(error?.message || error));
  }
});

downloadButton.addEventListener('click', () => {
  if (!download) return;
  const copy = new Uint8Array(download);
  const url = URL.createObjectURL(new Blob([copy.buffer], {type: 'application/zip'}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = downloadName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus('已开始下载 ' + downloadName);
});

updateButtons();
window.addEventListener('beforeunload', () => worker?.terminate());
