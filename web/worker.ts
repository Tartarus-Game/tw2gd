import {compileSb3} from './compiler-entry.ts';
import type {CompileProgress} from './compiler-entry.ts';

const scope = self as any;
const ranges = {
  parse: [0, 10],
  targets: [10, 65],
  runtime: [65, 85],
  zip: [85, 100],
} as const;

function report(id: number, progress: CompileProgress, previous: number): number {
  const [start, end] = ranges[progress.phase];
  const fraction = progress.total > 0 ? Math.max(0, Math.min(1, progress.completed / progress.total)) : 0;
  const value = Math.max(previous, Math.min(100, start + (end - start) * fraction));
  const count = progress.total > 0 ? `（${Math.min(progress.completed, progress.total)}/${progress.total}）` : '';
  const messagesZh = {
    parse: '正在解析 SB3 并降低为 TurboWarp IR…',
    targets: `正在生成角色、资产与 GDScript${count}…`,
    runtime: `正在装配 Godot 运行时${count}…`,
    zip: `正在压缩 ZIP（${Math.round(progress.completed)}%）…`,
  };
  const countEn = progress.total > 0 ? ` (${Math.min(progress.completed, progress.total)}/${progress.total})` : '';
  const messagesEn = {
    parse: 'Parsing SB3 and lowering to TurboWarp IR…',
    targets: `Generating sprites, assets and GDScript${countEn}…`,
    runtime: `Assembling the Godot runtime${countEn}…`,
    zip: `Compressing ZIP (${Math.round(progress.completed)}%)…`,
  };
  const messagesJa = {
    parse: 'SB3 を解析して TurboWarp IR に変換中…',
    targets: `スプライト、アセット、GDScript を生成中${count}…`,
    runtime: `Godot ランタイムを組み立て中${count}…`,
    zip: `ZIP を圧縮中（${Math.round(progress.completed)}%）…`,
  };
  scope.postMessage({id, type: 'progress', value, message: messagesEn[progress.phase], messageZh: messagesZh[progress.phase], messageJa: messagesJa[progress.phase]});
  return value;
}

scope.onmessage = async (event: MessageEvent) => {
  const message = event.data;
  if (!message || message.type !== 'compile') return;
  const id = message.id;
  let previous = 0;
  try {
    const result = await compileSb3(new Uint8Array(message.buffer), message.options || {}, progress => {
      previous = report(id, progress, previous);
    });
    if (result.zip) {
      const bytes = result.zip;
      scope.postMessage({id, type: 'done', zip: bytes.buffer, errors: [], summary: result.summary}, [bytes.buffer]);
    } else {
      scope.postMessage({id, type: 'done', zip: null, errors: result.errors, summary: result.summary});
    }
  } catch (error: any) {
    scope.postMessage({id, type: 'error', message: String(error?.message || error)});
  }
};
