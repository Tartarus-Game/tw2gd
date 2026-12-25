# tw2gd

[English](README.md) | [简体中文](README.zh-CN.md) | **日本語**

Scratch 3 の `.sb3` プロジェクトを、**TurboWarp IR** を用いて編集可能な Godot 4 のシーンと GDScript にコンパイルするツールです。現在は Scratch 標準ブロックの一部を対象とした実験的な実装です。生成されたプロジェクトは Node.js や Scratch VM に依存せずに実行できます。

**[ブラウザで tw2gd を試す](https://tartarus-game.github.io/tw2gd/)**

[設計方針・モジュールの責務・段階別の受け入れ基準](docs/architecture.md) · [最適化ロードマップ：セマンティックリフティングと PGO v2](docs/optimization-roadmap.md) · [保守性とソースマッピング](docs/maintainability.md) · [自動チューニング実験](#自動チューニング実験)

## クイックスタート

開発環境には Node.js 22.18 以降、pnpm 12、Godot 4.8 を使用します。pnpm および GitHub のソースアーカイブにアクセスできる必要があります。信頼できるローカルの SB3 ファイルのみを使用してください。

```sh
pnpm install --frozen-lockfile
pnpm run demo -- --ir
godot --headless --audio-driver Dummy --path build/demo --import
godot --path build/demo
```

または、Godot エディターで `build/demo/project.godot` を直接インポートすることもできます。矢印が左から出発し、右へ 20 回移動した後、上へ 40 歩移動すれば正常です。`actors/actor_arrow/actor_arrow.gd` の `proc_advance` を編集すると、各ステップの動作を変更できます。

```sh
node src/cli.ts my-project.sb3 build/my-project --ir
# オプション：静的制約を満たす数値演算のホットスポットのみを C# にコンパイル
node src/cli.ts my-project.sb3 build/my-hybrid --csharp-hotspots
# オプション：大きく疎な PNG コスチュームにタイル分割ページテーブルを用いて VRAM 使用量を削減
node src/cli.ts my-project.sb3 build/my-sparse --sparse-textures
# オプション：PNG コスチュームのアルファ境界矩形のみをパック（既定のしきい値は 2、--trim-textures=ALPHA で指定可能）
node src/cli.ts my-project.sb3 build/my-trim --trim-textures
```

手動で編集した内容を上書きしないよう、出力先には既存のディレクトリを指定できません。各スプライトのシーン、スクリプト、アセットは `actors/actor_NAME/` に、共通ランタイムは `compat/` に配置されます。ステージは最初の子ノードで、他のスプライトは `stage` を通じてステージ変数を参照します。

- `--ir`：スクリプト、プロシージャのバリアント、型のビットマスク、ブロック ID、診断情報を含む `tw-ir.json` を追加で出力します。このファイルには元のプロジェクトデータが含まれます。
- `--baseline`：定数のループ回数の簡略化と数値引数の特殊化を無効にし、最適化版との比較を可能にします。
- `--entry-profile=FILE.json`：元の SB3 のハッシュ、ターゲット、エントリーの識別情報に基づいて、エントリー単位のコード生成方針を設定します。人手による確認用に `entry-profiles.json` も出力します。
- `--source-bound`：元の IR の識別情報を保持する互換コード生成経路を明示的に選択します。`--entry-profile` と `--coverage-probe` では自動的に有効になります。通常のコンパイルでは検証済みの最適化経路と `tw2gd/source-map-1` が使用され、ソースに紐付けられた経路では `tw2gd/source-map-2` が使用されます。
- 未対応のスクリプトがある場合は終了コードが非ゼロになります。IR の生成はエントリーごとに独立して試行されます。診断がある場合、`--ir` を指定したときのみ診断ファイルが出力され、ロジックが欠落した実行可能プロジェクトは生成されません。

## ブラウザ版と GitHub Pages

ブラウザ版は別の SB3 変換器を実装するのではなく、`src/compiler.ts` の本番用コンパイラを直接再利用します。SB3 はローカルのモジュール Worker でコンパイルされ、生成された Godot プロジェクトはメモリ上で ZIP にまとめられます。ページにアップロード用エンドポイントはなく、CSP の `connect-src` もデータ接続を禁止しています。高度な JSON 設定もローカルでのみ読み込まれ、ファイルごとの上限は 4 MB です。

```sh
pnpm typecheck:web
pnpm test:web
pnpm build:web          # Git の管理対象外である build/web に出力
pnpm preview:web        # http://127.0.0.1:4173
```

`pnpm build:web` を実行するたびに、`Asia/Shanghai`（UTC+8）の年月日時分から 10 桁のビルドバージョン（例：`2612252039`）が生成されます。バージョンはページ上部に表示され、`build/web/manifest.json` にも記録されます。追加のネットワークリクエストは不要です。`TW2GD_BUILD_TIMEZONE` でタイムゾーンを変更でき、再現可能なビルドのために `TW2GD_BUILD_VERSION` で 10 桁のバージョンを明示的に指定することもできます。

進捗バーは実際の解析、スプライトと GDScript の生成、ランタイムの組み立て、ZIP 圧縮の各段階を表示します。コンパイルオプションを変更すると以前のダウンロードは無効になり、再コンパイルが必要になります。基本オプション以外に、詳細設定パネルでは次の項目を利用できます。

- 最適化・ベースラインのプリセットと `numericParameters`、`literalRepeat` の任意の組み合わせ、垂直同期、ソースへの紐付け、`tw-ir.json`、ZIP 圧縮レベル 0〜9。
- CLI の `--readable-KEY` / `--no-readable-KEY` に対応する、可読性に関する全 17 個の切り替え項目。
- `--sparse-textures`、`--trim-textures`、`--lift`、`--collision`、`--csharp-hotspots`、`--coverage-probe`。
- `--operators`、`--functions`、演算子のプロファイル、人手によるレビュー結果、`--allow-reviewed-deviations`、`--names` と `--entry-profile` の JSON 設定。

実験的なオプションには CLI と同じ検証および互換性の制約が適用されます。互換性のない組み合わせではエラーが表示され、ダウンロードはできません。ブラウザ版では FFmpeg を呼び出さないため、MP4/AAC 音声は事前に WAV、MP3、Ogg のいずれかに変換する必要があります。

`main` へのプッシュや手動実行時に、`.github/workflows/pages.yml` が依存関係のインストール、Node/Web の型チェック、Web テストを行い、`build/web` をデプロイします。リポジトリの **Settings → Pages → Source** では **GitHub Actions** を選択してください。デプロイ先は `https://tartarus-game.github.io/tw2gd/` です。

## SB3 からシーンへ

1. [フロントエンド](src/frontend.ts) は固定バージョンの [TurboWarp scratch-vm](https://github.com/TurboWarp/scratch-vm/tree/1b700bf6530aa26466cf584ccba8069133bc53ab/src/compiler) を使ってプロジェクトをデシリアライズし、各エントリーで `IRGenerator.generate()` を実行します。カスタムブロックは呼び出し依存関係をたどって収集します。最適化前の構造化 IR、呼び出しバリアント、実行を一時中断する yield のマーカーを保持します。参照されていないプロシージャは現在エクスポートされません。プロジェクトの拡張機能は実行せず、生成した JavaScript を中間表現として使用することもありません。
2. [解析](src/analysis.ts) では同じプロシージャバリアントのすべての呼び出し箇所を集約します。すべての実引数の型が TurboWarp の数値型集合に含まれる場合に限り、仮引数に `float` を採用して対応する数値変換を省略します。
3. [バックエンド](src/backend.ts) は IR からスクリプト本体を生成します。元のスプライト、コスチューム、イベントのメタデータを用いてプロジェクトを構築します。変数は ID とスコープで紐付けられ、名前の衝突には自動的に接尾辞を付けます。
4. [ランタイム](runtime/) は既定で 480×360 のステージと 30 Hz の論理クロックを使用し、座標、回転中心、基本的な型変換、リストのインデックスを処理します。通常のループでは `await clock.tick` を保持し、yield しない Warp プロシージャは同期的に実行されます。

デモプロジェクト内のカスタムブロックからは、次のコードが生成されます。

```gdscript
func proc_advance(arg_distance: float) -> void:
    set_x(scratch_x + arg_distance)
    stage.v_score += 1.0
```

## 対応範囲

| 分野 | 現在の実装 |
| --- | --- |
| イベントと制御 | 緑の旗、キーボード・マウス、ステージ、メッセージ送受信とクローンのエントリー、条件分岐、ループ、待機、停止のセマンティクス、カスタムプロシージャと値を返すブロック（reporter） |
| データと演算 | ローカル・グローバル変数、リスト操作、基本算術、比較、論理演算、一部の文字列操作、Scratch の丸め処理、乱数 |
| 動きと見た目 | 座標、移動、向き、矩形境界での反発、表示・非表示、大きさ、コスチューム切り替え、簡単なテキスト、シェーダーによる 7 種類の画像効果、SVG とビットマップのコスチューム |
| 調べる | 基本的なキーボード・マウス入力、論理タイマー、質問と回答、ピクセル・色の検出（差分テストは限定的） |
| ペンと音声 | 永続的な GPU キャンバス、線とスタンプ、色と太さ、旧版の Hue/Shade、PCM およびモノラル IMA ADPCM 音声 |
| 対応保留 | 音楽、ビデオモーションセンサー、サードパーティー製拡張機能 |
| 未検証の範囲 | あらゆる入力経路でのスケジューリングと動作、GPU 間のピクセル単位のレンダリング、音声出力、一部の標準ブロックのセマンティクス |

単純なプロジェクトには論理クロックのシグナルを使用し、並行処理を含むプロジェクトには明示的なネイティブスケジューラを使用します。TurboWarp は 1 回の画面更新前に複数回のスクリプト実行を行う場合があります。スクリプトの実行順序、タイミング、ステージ境界の制限、特殊な数値、Unicode、特殊なリストインデックス、コスチュームの描画に差異が残る可能性があります。クラウド変数はローカルの値のみ保持します。変換に成功しても、動作が完全に一致するとは限りません。

## C# ホットスポットと複雑なプロジェクト

[C# ホットスポットバックエンドの測定結果、TurboWarp 上流の 114 個のテストプロジェクトおよびコミュニティプロジェクトに対する対応状況](docs/managed-and-complex-corpus.md)。

## ネイティブ描画と実際のプロジェクトでの検証

ペン、シェーダー、GDScript と V8 の小規模な CPU ベンチマークを含む、[5 つの公式プロジェクトでのネイティブ実装の測定結果](docs/native-visuals.md)を参照してください。現在の自動チューニングの検証契約は、同期的かつ決定論的な部分集合に限定されています。

## 差分テスト

```sh
pnpm test
# Godot が PATH にない場合は GODOT 環境変数で指定可能。テストの子プロセスは Dummy 音声ドライバーを使用
godot --headless --audio-driver Dummy --path build/demo --fixed-fps 30 --quit-after 21 -- --trace
```

[テスト](test/compiler.test.ts)では固定の TW IR を使ってベースライン版と最適化版のプロジェクトを生成し、制御されたサンプルの状態、イベント、診断情報を比較します。Godot の統合テストは `GODOT` で指定された実行ファイルを使用し、音声を出さずに実行します。元のプログラムを実行するのは制御されたサンプルに限ります。

## 自動チューニング実験

```sh
npm run lab -- examples/demo.sb3 build/lab
# 前回の参照記録を再利用し、元の Scratch スクリプトを再実行しない
npm run lab -- examples/demo.sb3 build/replay build/lab/trace.json
```

このコマンドは信頼できるプロジェクトを実行します。出力先には新しいディレクトリを指定する必要があります。通常の変換では lab を実行する必要はありません。現在の実験対象は緑の旗が 1 つ、終了するスクリプト、同期的なカスタムブロックです。詳細は[検証契約](src/lab/contract.ts)を参照してください。

| 生成物 | 用途 |
| --- | --- |
| `trace.json` | 元の TurboWarp のプロシージャ呼び出しの実引数、開始・終了時の状態、各 yield と終了の記録 |
| `closures.json` | 各プロシージャバリアントの推移的な読み書き集合、呼び出し関係、独立したテストケース、元のトレースのインデックス |
| `closure-counterexample-*.json` | 全体のトレースが一致していても独立したプロシージャの動作が不一致の場合の最初の反例 |
| `report.json` | 数値引数の特殊化と定数ループの簡略化の 4 通りの組み合わせ、検証結果、選択された設定 |
| `counterexample-*.json` | 不一致がある場合のみ出力され、最初に異なるイベントの期待値と実際の値を保存 |
| `project/` | ベースラインの検証後に生成されるプロシージャ用プローブのない、Godot で直接開けるプロジェクト |

各候補はまず全体のトレース比較を通過した後、元のプロシージャ呼び出しごとに独立して検証されます。TW IR から読み書きされる可能性のあるスプライトの座標、変数、リストを静的に抽出し、呼び出し先の依存関係と統合します。呼び出し直前のトレースからこれらのフィールドを復元し（残りのフィールドはプロジェクトの初期値に戻す）、緑の旗のスクリプトを実行せずに変換後の GDScript プロシージャを直接呼び出します。ネストされた呼び出しの境界と結果もイベントごとに比較します。ランダムなリストインデックス、ランダムである可能性のある動的インデックス、その他のモデル化されていない副作用は現在拒否されます。この契約では向きを変更できず、プロジェクトの初期状態から取得されます。この仕組みはあらゆる入力に対する形式的な証明でも、独立してデプロイ可能な関数を切り出す仕組みでもありません。プローブおよびリプレイ用のエントリーは通常のプロジェクトには含まれません。

現在は全体のトレースと独立したテストケースの検証を通過した候補のみについて、スプライトスクリプトのサイズを比較します。性能測定は行っていません。パラメータの探索範囲と今後の計画は[アーキテクチャの説明](docs/architecture.md)を参照してください。

## プロシージャ単位の検証と自動探索（実験的）

```sh
npm run entry-lab -- examples/demo.sb3 build/entry-search --budget=8
node src/cli.ts examples/demo.sb3 build/reproduce --entry-profile=build/entry-search/selected-entry-profile.json
```

エントリー単位の探索は編集可能なプロジェクト構成を保持し、同一の TW IR をソースに使用します。選択される候補は、元のプログラムの完全なプローブトレース、独立したプロシージャのリプレイ、およびプローブを含まない実際の出力の状態リプレイをすべて通過する必要があります。未検証、不一致、または探索予算を使い切った候補は選択されません。[プロシージャ単位の探索契約](docs/entry-lab.md)を参照してください。現在の同期・決定論的な実験は、並行処理や任意の外部副作用にまで拡張されていません。

## 実行カバレッジと複雑なプロジェクトの候補探索

```sh
node src/cli.ts INPUT.sb3 build/coverage --coverage-probe
godot --headless --audio-driver Dummy --path build/coverage --import
godot --headless --audio-driver Dummy --path build/coverage --fixed-fps 30 --quit-after 61 -- --trace-behavior --trace-rng --coverage-frames=60
npm run entry-replay -- INPUT.sb3 scenarios.json build/auto --auto-proposals=12 --auto-candidates=2
```

実際のプロジェクトの測定時には `--fixed-fps` を元のプロジェクトの論理フレームレートに設定します。カバレッジの集計対象は実際に実行された生成エントリーと IR の文のみで、reporter 式、分岐結果、あらゆる入力経路は含みません。自動探索の候補ではベースラインおよび元のプログラムとの比較を通過したチューニング用カバレッジの検証結果のみを使用できます。最終的なクリーン版プロジェクトにはカウンターは含まれません。通常の最適化済みベースラインに以前の算術演算候補がすでに含まれる場合は、生成されたバイト列に基づいて重複を排除します。候補を増やすためだけに最適化を弱めることはありません。[カバレッジとネイティブ算術演算の実験](docs/coverage-probe.md)を参照してください。

## カバレッジ誘導型の入力コーパス探索

```sh
npm run coverage-corpus -- INPUT.sb3 corpus.json build/corpus --budget=8
# 元のブラウザ版オラクルを設定した後、新たな経路を自動的に記録・比較する
npm run coverage-corpus -- INPUT.sb3 corpus.json build/verified-corpus --budget=8 --oracle
```

検証済みの入力シードを出発点として、論理フレーム数、キーの長押し、短いキー入力、明示的なマウスクリックを変化させます。新たな実行箇所が得られ、計測用とクリーン版のトレースが一致した経路のみ探索キューに追加します。元の動作との実際の差異は反例として隔離します。元のプログラムと一致する経路と、ネイティブ版の回帰テストのみを通過した経路は別々に集計し、動作の一致と混同してはいけません。[カバレッジ誘導型コーパス](docs/coverage-corpus.md)を参照してください。

コーパスの拡張を継続する場合は `--cache=build/evidence --resume=previous-run/report.json` を追加します。以前のレポートからは入力のみが引き継がれます。キャッシュされた検証結果はソース、ランタイム、エンジン、シナリオ、および元の完全な観測記録に対して再検証する必要があります。
