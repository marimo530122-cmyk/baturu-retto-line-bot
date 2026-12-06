# メモ自動蓄積パイプライン

## 目的

現役魚屋（48歳）が日々スマホから吐き出す「愚痴・修羅場・AI自動化の試行錯誤」の生メモを、
Claude API で自動的に構造化し、このリポジトリの `docs/daily-logs/` に Markdown として
蓄積する。将来のショート動画・SNS投稿・ブログ記事のネタ帳として使う一次データベース。

## 全体フロー

1. スマホの Gemini / メモアプリ等に吐き出したテキストを、GitHub Actions の
   `repository_dispatch`（iOS ショートカット等からの自動POST）または
   `workflow_dispatch`（GitHub モバイルアプリからの手動実行）でこのリポジトリに送る。
2. `.github/workflows/process-memo.yml` が起動し、`scripts/process_memo.py` を実行する。
3. スクリプトは Claude API（Anthropic API, `claude-opus-5`）にメモを渡し、
   以下の3項目に自動分類・整形させる。
4. 整形結果を Markdown ファイルとして `docs/daily-logs/` にコミット・プッシュする。
5. (任意) 蓄積したログの中から動画化したいものを選び、`.github/workflows/generate-short-video.yml`
   を起動すると、`scripts/generate_short_video.py` がナレーション音声・字幕付きの縦型
   ショート動画(MP4)を生成し、GitHub Releaseに添付してダウンロードURLを発行する。
6. (任意) 実際に撮影した素材(自撮りトーク等)は `.github/workflows/auto-edit-video.yml` に
   GoogleドライブのURLを渡すと、`scripts/auto_edit_video.py` が自動編集(無音カット・フィラー除去・
   Claudeによる言い直しカット・色補正・音声ノイズ処理・単語タイミング字幕・9:16化・書き出しチェック)
   して、完成MP4と編集レポートをGitHub Releaseに添付する。

## データフォーマットのルール

各ログファイルは `docs/daily-logs/YYYY-MM-DD-HHMMSS-<slug>.md` という名前で保存する。
ファイルの中身は必ず以下の3セクション構成に従う。

```markdown
# <フック用タイトル(最有力案)>

- date: YYYY-MM-DD HH:MM
- tags: <カンマ区切りのタグ>

## ① ショート動画・フック用タイトル
<3案程度の候補タイトル(箇条書き)>

## ② 一次情報ドキュメント(事実と感情)
<何が起きたか(事実)と、そのとき何を感じたか(感情)を分けて記述した一次データ>

## ③ GitHub/ストック用Markdownデータ
<検索・再利用しやすい形に整理した要約(箇条書き、キーワード込み)>

---
### 元メモ(生データ)
<ユーザーが投げた元のテキストをそのまま保存>
```

- 元メモは絶対に加工せず、`### 元メモ(生データ)` セクションに原文のまま残す
  (後から人間やAIが読み返して事実確認できるようにするため)。
- タイトルや分類はあくまでClaudeによる一次整形であり、人間が後から
  Markdownファイルを直接編集して修正してよい。
- ファイル名の日時は取り込み時刻(UTC)を使う。

## 動画生成エンジンの選定方針

「既存のショート動画自動生成OSSアプリを丸ごと取り込む」のではなく、そうしたOSSアプリの
内部で実際に使われているのと同じ枯れたビルディングブロックを直接組み合わせる方式を採用した。

- **TTS(音声合成)**: [`edge-tts`](https://github.com/rany2/edge-tts)(MIT、APIキー不要、
  無料)。Microsoft Edgeの高品質ニューラル音声を日本語含め利用でき、単語ごとの発話タイミング
  (WordBoundary)も取得できるため、字幕の自動タイミング合わせに使える。
- **動画合成・字幕焼き込み**: `ffmpeg` + `libass`(GitHub Actionsの `ubuntu-latest` に
  標準搭載)。`.ass` 字幕ファイルを生成し、`ass` フィルタで縦型(9:16, 1080x1920)動画に
  焼き込む。日本語フォント(`fonts-noto-cjk`)のインストールが別途必要(ワークフローに含む)。
- **撮影素材の自動編集**: 「先に文字起こしし、テキスト上でカット位置を決め、映像は最後に1回だけ
  ffmpegで処理する」方式(video-use等のAI動画編集と同じ考え方)。文字起こしは
  [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper)(MIT、無料、CPUで動作)。
  映像をAIに見せないので、Claudeに渡すのは文字起こしテキストだけ(`--ai` 時のみ)。
  Whisperはフィラーを勝手に省く癖があるため、`initial_prompt` にフィラーを入れて書き起こさせている。
- 出所不明な大型OSSリポジトリを丸ごと依存に加えないことで、ライセンス・保守性・CI実行環境
  との相性リスクを避けつつ、車輪の再発明もしていない(TTSエンジンもレンダラも既存OSS)。

## ディレクトリ構成

- `CLAUDE.md` — このファイル。プロジェクトの目的とルール。
- `scripts/process_memo.py` — メモを受け取り、Claude API で分類・整形し、
  Markdownとして保存する。`--commit` を付けるとその場で `git add/commit/push` まで行う。
- `scripts/generate_short_video.py` — `docs/daily-logs/` のログ(または直接指定した
  ナレーション文)から、TTS音声・字幕焼き込み済みの縦型ショート動画(MP4)を `output/` に
  生成する。`output/` は `.gitignore` 対象(リポジトリを肥大化させないため)。
- `scripts/auto_edit_video.py` — 撮影素材(パス/URL/Googleドライブ共有リンク)を自動編集して
  `output/` に縦型MP4・編集レポート(`.report.md`)・プレビュー画像・文字起こしJSONを書き出す。
  文字起こしJSONを手直しして `--transcript` で渡せば、文字起こしをやり直さずに再編集できる。
- `scripts/requirements.txt` — 依存パッケージ(`anthropic`, `edge-tts`)。
- `scripts/requirements-video-edit.txt` — 自動編集用の追加依存(`faster-whisper`, `gdown`)。
- `package.json` — X自動投稿のAI生成用(`@anthropic-ai/sdk`)。
- `docs/daily-logs/` — 生成されたメモの蓄積先。
- `freelance/` — クラウドワークス案件自動ハンター(`python3 freelance/fl.py scrape-cw`)。
  詳細は `freelance/README.md`。取得結果の `freelance/projects/` は、最新版(`cw_latest_projects.csv/.html`)以外 Git に入れない。
- `sengoku-shield/` — 鮮刻シールド(せんこくシールド、詐欺電話対策ツール。「戦国」ではなく「鮮刻」。フォルダ名やURLの sengoku はそのまま)。Twilio着信にAIが応対して時間を稼ぎ、
  正規表現+Jev(TypeSafe、任意)で詐欺パターンを検知する。声紋照合・公的機関の名乗り・SNS自動投稿は意図的に入れていない。
  検知ルールはAI提案→機械チェック→人間承認で育てる(`evolve.js`、自動反映はしない)。
  手元の追加の検知部品(文字のゆれをそろえる `lib/normalize.js`、手口の段階の連鎖・AIの乗っ取り検知の `lib/checkers.js`)は
  `lib/jev.js` の `combine()` で Jev と合わせる。部品は通信なし・例外を外に出さない。普通の電話を新しく「中」以上にする部品は入れない。
  音声認識が区切った文は、前の発言が言い切っていないときだけ、その1文を組み立て直して調べる(`lib/detector.js` の `joinLines`)。
  効果は `field-eval.js`(警察の録音の文字起こしで、前と後を比べる)で測る。そこで見た見逃しに合わせてルールを直さない。
  新しい手口の情報は `sengoku-shield/docs/scam-intel.md` で受け渡す(未処理/処理済み)。検知ルールの作業を始めるときは、まず未処理を確認する。
  ルール案はそこで機械チェック(`docs/scam-intel/check-proposals.js`)まで行い、反映は利用者の承認後に `evolve.js approve` で行う。
  普通の電話93件で誤検知ゼロを確認するベンチマーク(`evidence/` に結果を保存)と、
  ハッシュでつないだ監査ログ(`audit/audit-log.jsonl`、追記のみ・手で編集しない)があり、
  `.github/workflows/sengoku-shield-ci.yml` で毎回検証する。
  ベンチマークの holdout 例文に合わせてルールを調整しないこと(数字が実力以上に良く見えるため)。
  スマホ連動の見守り画面(`/app`)と判定API(`/api/judge`)もある。警告とボタンを出すまでで、
  電話を切る・AIに代わるのは必ず本人の操作にする(自動切り替えは入れない)。
  画面の言葉はお年寄りを怖がらせないやさしい文面にし、「警察に中継している」など事実でない安心材料は書かない
  (警察への自動送信・実況中継は、受け付ける公式の窓口が無いので入れていない)。
  AIは相手の名前・口座・金額・日時・場所を聞き返して言わせてよいが、振り込む・渡す・行く・待つ等の約束や
  架空の口座番号は言わない(受け取り役が本当に家に来る危険と、実在の口座と一致する危険があるため)。
  会う日時・場所が出たら110番を案内し、だまされたふり作戦は警察の指示に任せる。
  AIに代わった後は、まだ聞けていない手がかり(銀行・口座・名前・金額・日時場所)を1つずつ聞き出し、
  相手が怪しんだら(Jev/言葉で判断)なだめてつなぎ止める(`lib/elicit.js`)。
  「守秘義務だから誰にも言うな」と口止めされたら「分かりました、誰にも言いませんから」と話を合わせ(相手に言うだけで、
  家族への知らせは止めない)、警察を名乗る相手には名前と所属を聞き返す。地元(藤枝署)の手口は `docs/fujieda_scam_context.md`。
  全国の警察の防犯動画の要約は `docs/police-videos/` に1本1ファイルでためる(書き起こしの丸ごと貼り付け・個人名は不可。
  新しい言い回しは dev と holdout に半分ずつ入れる。決まりは `docs/police-videos/README.md`)。
  知らせる家族は、見守り画面の6桁の招待番号をLINEで送った人だけ(`lib/family.js`、名簿は data/ に保存)。
  相手が振込先の口座を言ったら、その場で家族のLINEに送り、家族から警察・銀行に伝えてもらう(疑いなしの電話では送らない)。
  口座・会う日時と場所・家に来る話が出たら、登録した家族に自動音声の電話もかける(1通話1回)。AIが自分で110番はしない。
  本人や家族の声を真似る機能(声のクローン)は入れない。それ自体がオレオレ詐欺の道具になり、
  声の見本を集めて保存すること自体も漏洩時の被害が大きいため。AIの声は、性別を合わせた汎用の合成音声のみ。
  Twilio は無くても起動する(電話の受け口 `/voice/*` だけ閉じる)。スマホだけで置くときはリポジトリ直下の
  `render.yaml`(Render Blueprint、家族の名簿を残すためディスク付き)を使う。鍵は Render の画面に直接入れ、チャットや Git に書かない。
  家族・持ち主への知らせ(LINE・自動電話)は、判定した時刻・かかった時間・成否を `data/notify-log.jsonl` に1件1行で残す
  (`lib/notifylog.js`。会話・電話番号・LINE のID・口座番号は残さない)。管理者は `/admin/notify-log`(合言葉 `SHIELD_ADMIN_TOKEN`、
  URLに載せない POST)で CSV を取り出す。届かなかった・記録できなかった・`/health` で保存先に書き込めなかったときは、
  `lib/guard.js` の警報が管理者の LINE(`SHIELD_ADMIN_LINE_ID`。本人・家族の ID は入れない)と Discord/Slack に届く。
  止まったときの見張りは外の cron-job.org(5分ごとに `/health`、失敗でメール)。手順は `sengoku-shield/docs/monitoring.md`。
  詳細は `sengoku-shield/README.md`。別の会話で続けるときの引き継ぎ書は `sengoku-shield/docs/HANDOFF.md`。
- `terms-checker/index.html` — 規約チェッカー。同意文・利用規約を貼ると、自動更新・解約の条件・第三者提供・無料期間後の課金・
  返金不可・違約金・解約金・最低利用期間の7種類の文に色を付ける。ファイル1つで、文章は外に送らない(CSPで通信を止めている。
  例外はページ下の広告=A8.net の NordVPN バナーの画像2つだけ。広告には「広告」「【PR】」を付け、断定・誇大な文言は書かない)。
  サーバー・AIは使わない。「見落としがありえます。最終確認はご自身で」の表示は外さないこと。言葉のリストは独自に作ったもので、
  参考にした研究(baltpeter/thesis-mobile-consent-dialogs、MIT)のコード・データは取り込んでいない(今後も `data/upstream/` は入れない)。
  公開は `.github/workflows/terms-checker-pages.yml`(main に入ると index.html だけを GitHub Pages に出す。リポジトリ全体は出さない)。
- `browser-check/index.html` — ブラウザ情報もれ診断。今のブラウザから見えている情報(UA・画面・タイムゾーン・言語・Canvas・WebGL・
  Cookie・localStorage・Do Not Track・接続情報の10項目)を読み取って一覧にし、やさしい言葉で説明する。読み取った情報は保存も送信もしない
  (localStorage・Cookie にも書き込まない)。外との通信の例外は規約チェッカーと同じ広告の画像2つだけ。説明は「見える可能性がある」と断定しない。
  発想だけ EFF の Privacy Badger(GPL-3.0)を参考にし、コードは使っていない。公開は同じワークフローで `/browser-check/` に出る。
- `shop-tool/` — お店の毎日帳(店舗管理ツール・段階1)。1枚のHTMLで、棚卸し・足りない物・温度・衛生・大事な工程・レシート/売上の記録・
  バックアップ・デモ・開業の案内枠。データと写真は端末の IndexedDB だけ(外へ送らない、CSPで通信を止める)。保存した記録は消さず、訂正は版を足す。
  取引には借方・貸方・消費税区分/税率・証憑の紐付け・月次締めの保存枠を持たせ、将来の帳簿・申告用資料の生成に備える(段階1では作らない)。
  HACCP・税務で「完全対応」「税理士不要」などの保証表現は書かない。外部サービス案内の枠は空(有効化は PR 表記と提携条件の確認が先)。
  確認は `node shop-tool/test/check.js`。公開は未設定(利用者が決める)。詳細は `shop-tool/README.md`。
- `portfolio/` — 作品集(Fiverr・ココナラ・Upwork で使い回す)。自作サンプル3点を日本語/英語で紹介する1枚のページと、
  出品画像6枚(`gallery/`、1280×769)。画像は `node portfolio/tools/capture.js` で道具の本物の画面から作る。確認は `node portfolio/test/check.js`。
  自作のサンプルと明記し、架空の実績・評価・保証表現・連絡先は載せない。デモのリンクは公開を確かめたものだけ。公開は未設定(利用者が決める)。
- `haccp_to_accounting.py` — 納品書・食材・賞味期限の写真/動画をGeminiで読み、HACCP受入記録と
  freee用仕訳CSVを作る。処理済みは `inputs/done/` に移して二重記録を防ぐ。入力画像と出力CSVはGitに入れない。
- `.github/workflows/haccp-accounting.yml` — 上をGoogleドライブのフォルダリンクから実行する。
  リポジトリが公開なので、取引先・金額・ファイル名・リンクはログに出さず、結果はパスワード付きZIP(AES)で
  Releaseに添付する(Secrets: `GEMINI_API_KEY`, `HACCP_ZIP_PASSWORD`)。暗号化なしの出力経路を足さないこと。
- `.github/workflows/process-memo.yml` — メモ取り込みの自動化トリガー
  (`repository_dispatch` / `workflow_dispatch`)。
- `.github/workflows/generate-short-video.yml` — 動画生成の自動化トリガー。
  生成したMP4はGitHub Releaseに添付され、スマホからダウンロードURLとして取得できる。
- `.github/workflows/auto-edit-video.yml` — 撮影素材の自動編集トリガー(`video_url` にGoogleドライブの
  共有リンクを渡す)。結果は `edit-YYYYMMDD-HHMMSS` のReleaseに添付され、本文に編集レポートが載る。

## SNS自動投稿(X)とマネタイズ導線

- `x_broadcast.js` + `x_episodes.json` — 毎日17:30 JSTに `.github/workflows/daily-x-post.yml`
  がテンプレートを日替わりローテーションでXに投稿する(LINEの `broadcast.js` と同じ方式)。
- リンク先はリポジトリ変数(Actions → Variables)で設定する: `GAME_URL`(バツルーレット)、
  `MIKUCHIWARI_URL`(三口割り)、`AFFILIATE_URL`(Amazonアソシエイト等)。
  未設定のURLを使うテンプレートは自動でスキップ。有料版(480円)の課金はバツルーレット本体
  (baturu-retto リポジトリの `billing.js`)にあるので、有料版の宣伝は `GAME_URL` に誘導する。
- `ANTHROPIC_API_KEY` があれば、その日のテンプレートの `topic` をもとに Claude(`claude-opus-5`)が
  本文だけを毎日書き直す。URL・ハッシュタグ・【PR】はプログラム側で付け、AIには書かせない。
  AIが失敗・拒否・ルール違反(URLやハッシュタグを含む等)・文字数オーバーのときは固定文面で投稿する。
- 広告・アフィリエイトを含むテンプレートは `"ad": true` にすると先頭に `【PR】` が自動で付く
  (ステマ規制=景品表示法への対応。外さないこと)。
- 文字数はXの数え方(日本語2・URL23)で280以内かを投稿前にチェックする。
- 手動実行時に `dry_run=1` を指定すると投稿せず文面だけ確認できる。
- 画像は1投稿1枚まで。`x_images/` に置き、エピソードの `"image"` と `"image_type"`
  (`photo`=本人の実物写真 / `composite`=本人の写真をもとにした合成のイメージ画像)で指定する。
  `composite` には `※画像はイメージです` をプログラムが必ず付ける(外さないこと)。画像が無い日は文字だけで投稿する。
- 実話エピソードは `"kind": "story"`(`seed`=場面の種、`url`=ブログ記事、`text`=予備の固定文面)。
  AIは種から一番いい一場面だけを書き、種に無い事実を足さない。会社名は「吉○水産」と表記し実名では書かない(種に実名があっても投稿文では必ず置き換える)。他の実在の名前も出さない。
  1行目はセリフか現場の情景から書く。タグは共通タグ `#吉〇水産の実話`(タグだけ漢数字の〇。○だとタグが途切れる)+1個まで。
  知識系Q&Aは `"kind": "qa"`。実話と同じ並びに挟み、タグは `#魚屋の豆知識`、ブログのリンクなし、AIに書き直させず文面をそのまま出す。
  `"hold": true` の話は登録だけして投稿しない(保留を外すのは投稿予定日より前)。吉○水産以外にも出さない名前がある(`OTHER_REAL_NAMES`、種にも書かない)。一人称は「俺」。
  実話は x_episodes.json の並び順に1日1本(1本目の日は x_broadcast.js の STORY_START_DATE)。投稿するのは実話だけ(罰ゲームルーレット等の宣伝ネタ8本は2026-11に削除。宣伝ネタを足しても選ばれない。実話0本の日は投稿しない)。書き方は `x_images/README.md`。
- 週1回の投稿(`weekly_posts.json`。今は「母のお茶」): 2026-11-29 から毎週日曜は、実話・Q&Aの代わりにこれを出す
  (実話・Q&Aは飛ばさず翌日へ送る)。文面は D の1つを毎週使い、AIに書き直させない。画像は AI で作ったイメージなので
  `※画像はイメージです` を付け、末尾に母の話のブログ記事へのリンク。母は他界しているので、今のことのように書かない。
  お茶は母のために俺が人に聞いて調合したもの。病名(癌)と「奇跡」は本人の体験として書いてよい(誤解の心配を説明したうえで本人が決めた)が、「お茶で病気が治った・効く」と読める言葉は書かない(`--check` の WEEKLY_FORBIDDEN で止める。命にかかわる誤解・薬機法などのため)。
  材料のアフィリエイトを付けるときは、事前に相談する。日曜はアフィリエイトの返信を付けない。
- 薬機法の判定: 投稿・返信・ブログへの誘導が薬機法に触れないかは、本人ではなく Claude が判定する(本人の依頼)。
  弁護士ではないので「見立て」として伝え、迷うときは専門家への相談をすすめる。基準は次の4つ。
  1. 「治る・効く・効果・消えた」など効き目をうたう言葉は書かない(`--check` の WEEKLY_FORBIDDEN でも止める)。
  2. お茶の材料など体に入るものの話に、買うためのリンクを付けない(日曜の投稿に返信のアフィリエイトを付けない決まりを続ける)。
  3. 自分の体験として「こうした・こう感じた」は書いてよい。病名や「奇跡」も、売る話と結びつかない限り書ける。
  4. 新しくアフィリエイトを付けるときは、登録の前に Claude がその都度確かめる。
  母のお茶のブログ記事(リンク先)には、買うためのリンク・売っている店の名前が無いことを本人が確認済み(2026-11-19)。
  記事に商品リンクを足すと、投稿と記事をまとめて宣伝と見られるおそれがあるので、その前に相談する。
- アフィリエイト(返信のツリー): 本編(実話)には外部リンクを入れない(表示回数が落ちるため)。`affiliate_items.json` の
  `weekdays`(初期値は水・土)の日だけ、本編の投稿が成功した直後に、その投稿への返信を1件つなげて紹介文と Amazon リンク
  (トラッキングID `scnr5301-22`)を載せる。返信の先頭 `【PR】`・末尾 `#PR` はプログラムが必ず付ける(外さないこと)。
  紹介文に価格・「買」を書かない(`--check` で点検)。返信は本編と同じ回の中でだけ行い、失敗しても再送しない(二重返信を防ぐ。
  失敗はワークフローの失敗として知らせ、投稿済みの印に `reply-failed` と残す)。紹介が複数あれば返信日ごとに順番に回す。
- リンクの位置のテスト(`x_link_test.json`): 期間中(`start` から `days` 日間)は、実話の本編からブログのURLを外し、
  投稿の直後に自分への返信で「▶ 続きはブログで <その話の記事>」を付ける(表示回数を比べるため。変えるのはURLの位置だけ)。
  本文の書き方・長さの上限(URLがある前提で計算)・ハッシュタグ・時刻は変えない。Q&A(もともとリンクなし)と日曜の週1回の投稿は対象外。
  水・土はリンクの返信を先に、アフィリエイトの返信をあとに、どちらも本編への返信として付ける。リンクの返信も失敗したら再送しない。
  投稿済みの印(アーティファクト、90日残す)に `[link=reply]`/`[link=body]` と `link-reply <id>` を残す。
  元に戻すときは `"enabled": false`(期間が過ぎても自動で元に戻る)。比較の基準は 11/17=51・11/18=74・11/19=30・11/20=12 表示。
- 起動の時刻: GitHub の schedule は毎日4〜10時間遅れるため、本命は外部の無料タイマー cron-job.org が
  毎日 17:30 JST に GitHub API(workflow_dispatch、inputs.dry_run="0")で起動する。schedule は予備として残す。
  設定手順は `docs/x-post-timer.md`。
  二重投稿は、投稿できた回が保存する印(アーティファクト `x-posted-<UTC日付>`)と concurrency で防ぐ(印があれば投稿しない)。
- `x_episodes.json`・画像を変えると `.github/workflows/x-episodes-check.yml`(`node x_broadcast.js --check`)が
  書き方・画像の置き忘れ・文字数を点検する。

## セキュリティ

点検結果・鍵が漏れたときの無効化手順・残りの課題は `docs/SECURITY.md`。
- 鮮刻シールドは `lib/guard.js`、医療AIは `app/security.py` で、連打(429)・401/403 が続くIPの締め出し・
  警報(Discord/Slack の Webhook)をしている。外す・しきい値を大きく緩めるときは理由を書くこと。
- 受け取る入力には型と長さの上限を付ける。SQL は必ず `?` のプレースホルダーで書く。
- `.github/workflows/security-scan.yml`(npm audit / pip-audit)・`secret-scan.yml`(gitleaks)と `.github/dependabot.yml` で依存と鍵を自動点検する。

## 必要なSecrets

- `GEMINI_API_KEY` / `HACCP_ZIP_PASSWORD` — HACCP・経理ツール用(Gemini のキーと、結果ZIPのパスワード)。
- `SECURITY_ALERT_WEBHOOK_URL` — (任意)セキュリティ点検ワークフローが失敗したときの通知先(Discord / Slack の Webhook URL)。

- `ANTHROPIC_API_KEY` — Claude API キー。GitHub リポジトリの
  Settings → Secrets and variables → Actions に登録しておく。
- `X_API_KEY` / `X_API_SECRET` / `X_ACCESS_TOKEN` / `X_ACCESS_TOKEN_SECRET` — X自動投稿用
  (X Developer Portalで「Read and write」権限のアプリを作り、OAuth 1.0aのキーを発行する)。
- cron-job.org 用の GitHub トークン — (cron-job.org の画面に入れる。GitHub の Secrets ではない)このリポジトリだけ・
  Actions の書き込み権限だけの fine-grained トークン。期限が切れると起動できなくなる(予備の schedule で遅れて投稿される)。
- 動画生成ワークフローは追加のSecret不要(標準の `GITHUB_TOKEN` でReleaseを作成)。
  将来Googleドライブ等に連携する場合は、サービスアカウントJSON等を別途Secretsに追加する。
