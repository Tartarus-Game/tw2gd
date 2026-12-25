import {defaultReadability, readabilityOptions} from './options.ts';
import {optionHelp, optionHelpEn, optionHelpJa} from './help.ts';
import {msg, normalizeLanguage, savedLanguage, translate} from './i18n.ts';
import {bindStaticTranslations} from './i18n-dom.ts';
import type {Language, Message} from './i18n.ts';
import type {BrowserCompileOptions, FunctionMode, OperatorMode} from './options.ts';

type Summary = {targets: number; files: number; bytes: number};
type Diagnostic = {target?: string; block?: string; opcode?: string; reason: string};
type WorkerMessage = {
  id: number;
  type: 'progress' | 'done' | 'error';
  message?: string;
  messageZh?: string;
  messageJa?: string;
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
const languageSelect = byId<HTMLSelectElement>('language');
const applyStaticTranslations = bindStaticTranslations(document.documentElement);
let language: Language = 'en';
try { language = savedLanguage(window.localStorage); } catch { /* Storage may be disabled. */ }
let lastStatus = msg("Waiting for a Scratch 3 project.", "等待选择一个 Scratch 3 项目。", "Scratch 3 プロジェクトの選択を待っています。");
let lastProgress = msg("Preparing…", "准备中…", "準備中…");
let lastError: Message | null = null;
const localize = (message: Message) => translate(message, language);
const activeHelp = () => language === 'zh-CN' ? optionHelp : language === 'ja' ? optionHelpJa : optionHelpEn;
const readabilityText = new Map<string, {title: Text; hint: HTMLElement}>();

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
  const title = document.createTextNode(option.labelEn);
  text.append(title);
  const hint = document.createElement('small');
  hint.textContent = option.key + ' · ' + option.hintEn;
  readabilityText.set(option.key, {title, hint});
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

function setStatus(message: Message, working = false): void {
  lastStatus = message;
  status.textContent = localize(message);
  status.classList.toggle('working', working);
}

function setProgress(value: number, message: Message): void {
  lastProgress = message;
  currentProgress = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  progressPanel.hidden = false;
  progressBar.value = currentProgress;
  progressBar.textContent = Math.round(currentProgress) + '%';
  progressStage.textContent = localize(message);
  progressPercent.textContent = Math.round(currentProgress) + '%';
}

function resetProgress(): void {
  currentProgress = 0;
  progressPanel.hidden = true;
  progressBar.value = 0;
  lastProgress = msg("Preparing…", "准备中…", "準備中…");
  progressStage.textContent = localize(lastProgress);
  progressPercent.textContent = '0%';
}

function showError(message: Message, diagnostics: Diagnostic[] = []): void {
  lastError = message;
  errorBox.hidden = false;
  errorBox.querySelector('p')!.textContent = localize(message);
  diagnosticList.replaceChildren();
  for (const item of diagnostics) {
    const li = document.createElement('li');
    const location = [item.target, item.opcode, item.block].filter(Boolean).join(' · ');
    li.textContent = (location ? location + ': ' : '') + item.reason;
    diagnosticList.append(li);
  }
}

function clearError(): void {
  lastError = null;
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
  setStatus(msg("Options changed. Compile again to generate a matching ZIP.", "选项已更改，请重新编译以生成匹配的 ZIP。", "設定が変更されました。対応する ZIP を生成するには再コンパイルしてください。"));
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
    showError(msg("Please select a Scratch 3 .sb3 file.", "请选择 Scratch 3 的 .sb3 文件。", "Scratch 3 の .sb3 ファイルを選択してください。"));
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
  setStatus(msg("Project selected. Ready to compile locally.", "已选择项目，可以开始本地编译。", "プロジェクトが選択されました。ローカルでコンパイルできます。"));
  updateButtons();
}

function fail(message: Message): void {
  busy = false;
  download = null;
  resultPanel.hidden = true;
  if (!progressPanel.hidden) setProgress(currentProgress, msg("Compilation did not finish.", "编译未完成。", "コンパイルが完了しませんでした。"));
  setStatus(msg("Compilation did not finish.", "编译未完成。", "コンパイルが完了しませんでした。"));
  showError(message);
  updateButtons();
}

function finish(message: WorkerMessage): void {
  if (message.id !== request) return;
  if (message.type === 'error') {
    fail(message.message ? msg(message.message, message.messageZh || message.message, message.messageJa || message.message) : msg("An unknown browser compiler error occurred.", "浏览器编译器发生未知错误。", "ブラウザーコンパイラーで不明なエラーが発生しました。"));
    return;
  }
  if (message.type !== 'done') return;
  busy = false;
  const errors = message.errors || [];
  if (errors.length || !message.zip) {
    download = null;
    resultPanel.hidden = true;
    setProgress(currentProgress, msg("Compilation stopped. See diagnostics.", "编译停止：请查看诊断。", "コンパイルが停止しました。診断情報を確認してください。"));
    setStatus(msg("Unsupported content detected. No download was generated.", "发现尚未支持的内容，未生成下载。", "未対応の内容を検出しました。ダウンロードファイルは生成されませんでした。"));
    showError(msg("Adjust your project or options based on the diagnostics below, or use the Node CLI for full compatibility details.", "请根据下面的诊断调整项目或选项，或使用 Node CLI 查看完整兼容性信息。", "下記の診断に従ってプロジェクトや設定を変更するか、Node CLI で互換性の詳細を確認してください。"), errors);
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
  setProgress(100, msg("Compilation complete. ZIP generated.", "编译完成，ZIP 已生成。", "コンパイルが完了し、ZIP が生成されました。"));
  setStatus(msg("Compilation complete. The ZIP was generated in your browser.", "编译完成。ZIP 已在当前浏览器中生成。", "コンパイルが完了しました。ブラウザー内で ZIP を生成しました。"));
  updateButtons();
}

class LocalizedError extends Error {
  constructor(readonly localized: Message) { super(localized.en); }
}

function numberOption(id: string, label: Message, minimum: number, maximum: number): number {
  const raw = byId<HTMLInputElement>(id).value.trim();
  const value = Number(raw);
  if (!raw || !Number.isInteger(value) || value < minimum || value > maximum)
    throw new LocalizedError(msg(`${label.en} must be an integer between ${minimum} and ${maximum}.`, `${label.zh}必须是 ${minimum}–${maximum} 之间的整数。`, `${label.ja}は ${minimum}〜${maximum} の整数で指定してください。`));
  return value;
}

async function readJsonOption(id: string, label: Message): Promise<Record<string, any> | undefined> {
  const file = byId<HTMLInputElement>(id).files?.[0];
  if (!file) return undefined;
  if (file.size > 4 * 1024 * 1024) throw new LocalizedError(msg(label.en + ' exceeds 4 MB. Reduce the file size and try again.', label.zh + '超过 4 MB，请缩小后重试。', label.ja + 'が4 MBを超えています。ファイルサイズを縮小して再試行してください。'));
  let value: any;
  try {
    value = JSON.parse(await file.text());
  } catch (error: any) {
    throw new LocalizedError(msg(label.en + ' is not valid JSON: ' + String(error?.message || error), label.zh + '不是有效 JSON：' + String(error?.message || error), label.ja + 'は有効な JSON ではありません：' + String(error?.message || error)));
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new LocalizedError(msg(label.en + ' must contain a top-level JSON object.', label.zh + '的顶层必须是 JSON 对象。', label.ja + 'の最上位は JSON オブジェクトである必要があります。'));
  return value;
}

async function readOptions(): Promise<BrowserCompileOptions> {
  const optimizationMode = optimization.value;
  const readabilityMode = readabilityPreset.value;
  const readability = readabilityMode === 'default' ? undefined : readabilityMode === 'compact' ? false :
    Object.fromEntries([...readabilityInputs].map(([key, input]) => [key, input.checked]));
  const [names, entryProfile, operatorProfile, operatorDecisions] = await Promise.all([
    readJsonOption('names-overlay', msg("Naming aliases", "命名 Alias", "命名エイリアス")),
    readJsonOption('entry-profile', msg("Entry profile", "入口 Profile", "エントリープロファイル")),
    readJsonOption('operator-profile', msg("Operator observation profile", "算子观测 Profile", "演算子の観測プロファイル")),
    readJsonOption('operator-decisions', msg("Review decisions", "人工复核 Decisions", "レビュー結果")),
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
    trimTextures: numberOption('trim-textures', msg("Alpha trimming threshold", "Alpha 裁剪阈值", "アルファトリミングのしきい値"), 0, 255),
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
    zipLevel: numberOption('zip-level', msg("ZIP compression level", "ZIP 压缩级别", "ZIP 圧縮レベル"), 0, 9),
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
  const help = activeHelp()[control.id];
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
    const help = activeHelp()[control.id];
    const label = control.closest('label');
    if (!help || !label) throw Error('Missing compiler option help: ' + control.id);
    label.classList.add('has-tooltip');
    const description = document.createElement('span');
    description.className = 'sr-only';
    description.lang = language;
    description.id = control.id + '-help';
    description.textContent = help.title + ': ' + help.body;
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

function renderLanguage(): void {
  applyStaticTranslations(language);
  languageSelect.value = language;
  tooltip.lang = language;
  for (const option of readabilityOptions) {
    const text = readabilityText.get(option.key)!;
    text.title.data = localize(msg(option.labelEn, option.label, option.labelJa));
    text.hint.textContent = option.key + ' · ' + localize(msg(option.hintEn, option.hint, option.hintJa));
  }
  for (const control of optionControls) {
    const help = activeHelp()[control.id];
    const description = byId(control.id + '-help');
    description.lang = language;
    description.textContent = help.title + ': ' + help.body;
  }
  status.textContent = localize(lastStatus);
  progressStage.textContent = localize(lastProgress);
  if (lastError) errorBox.querySelector('p')!.textContent = localize(lastError);
  hideOptionHelp();
}
languageSelect.addEventListener('change', () => {
  language = normalizeLanguage(languageSelect.value);
  try { window.localStorage.setItem('tw2gd-language', language); } catch { /* Storage may be disabled. */ }
  renderLanguage();
});
renderLanguage();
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
      const text = msg(message.message || 'Compiling…', message.messageZh || message.message || '正在编译…', message.messageJa || message.message || 'コンパイル中…');
      setProgress(message.value || 0, text);
      setStatus(text, true);
    } else finish(message);
  };
  worker.onerror = event => {
    worker?.terminate();
    worker = null;
    fail(msg('Compiler Worker stopped unexpectedly: ' + (event.message || 'Refresh the page and try again.'), '编译 Worker 意外停止：' + (event.message || '请刷新页面后重试。'), 'コンパイラーの Worker が予期せず停止しました：' + (event.message || 'ページを再読み込みして再試行してください。')));
  };
} catch (error: any) {
  showError(msg('Unable to start the browser compiler: ' + String(error?.message || error) + '. Open via HTTP(S), not by double-clicking the HTML file.', '无法启动浏览器编译器：' + String(error?.message || error) + '。请通过 HTTP(S) 打开页面，不要直接双击 HTML 文件。', 'ブラウザーコンパイラーを起動できません：' + String(error?.message || error) + '。HTML ファイルを直接開かず、HTTP(S) でアクセスしてください。'));
}

if (location.protocol === 'file:') {
  worker?.terminate();
  worker = null;
  showError(msg("Open via a local HTTP server or GitHub Pages; file:// usually cannot start a module Worker.", "请通过本地 HTTP 服务器或 GitHub Pages 打开页面；file:// 通常不允许启动 module Worker。", "ローカル HTTP サーバーまたは GitHub Pages からページを開いてください。通常、file:// では module Worker を起動できません。"));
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
  setProgress(0, msg("Reading local file and configuration…", "正在读取本地文件与配置…", "ローカルファイルと設定を読み込み中…"));
  setStatus(msg("Reading local file and configuration…", "正在读取本地文件与配置…", "ローカルファイルと設定を読み込み中…"), true);
  updateButtons();
  const id = ++request;
  try {
    const buffer = await selected.arrayBuffer();
    if (id !== request) return;
    const options = await readOptions();
    if (id !== request) return;
    setStatus(msg("Local Worker started. Waiting for compilation progress…", "已启动本地 Worker，等待编译进度…", "ローカル Worker が起動しました。コンパイルの進捗を待っています。"), true);
    worker.postMessage({id, type: 'compile', buffer, options}, [buffer]);
  } catch (error: any) {
    if (id === request) {
      const detail: Message = error instanceof LocalizedError ? error.localized : msg(String(error?.message || error), String(error?.message || error), String(error?.message || error));
      fail(msg('Could not read the file or start compilation: ' + detail.en, '读取或启动编译失败：' + detail.zh, 'ファイルの読み込み、またはコンパイルの開始に失敗しました：' + detail.ja));
    }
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
  setStatus(msg('Downloading ' + downloadName, '已开始下载 ' + downloadName, downloadName + ' のダウンロードを開始しました。'));
});

updateButtons();
window.addEventListener('beforeunload', () => worker?.terminate());
