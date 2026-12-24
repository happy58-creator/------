# Google で ログイン（教材）の 準備

教材だけの 機能です（家計簿・買い物には 関係ありません）。設定が 入って いない あいだは、ボタンは 出ません。
ID・パスワードでの ログインは そのまま 残ります。

## 1. Google Cloud で やること（野上さん）

新しい 画面（Google Auth Platform）での 場所です。

1. <https://console.cloud.google.com/> で プロジェクトを 作る（例：`kyo-zai`）
2. 左の「ブランディング」
   - アプリ名：`きょうざい`、ユーザー サポートメール：自分の メール
   - アプリの ロゴ：**空の まま**（入れると Google の 審査が いる）
   - アプリケーションの ホームページ：`https://nogamiimac.tailb15bf3.ts.net/`
   - プライバシー ポリシー：`https://nogamiimac.tailb15bf3.ts.net/privacy`
   - 利用規約：`https://nogamiimac.tailb15bf3.ts.net/terms`
   - 承認済みドメイン：`nogamiimac.tailb15bf3.ts.net`（入らない ときは 空でも よい）
   - デベロッパーの 連絡先：自分の メール
3. 左の「データアクセス」→「スコープを追加または削除」：`openid`・`userinfo.email`・`userinfo.profile`（基本の もの。なくても ログインは できる）
4. 左の「対象」
   - 「アプリを公開」で 本番に すると、テストユーザーの 登録なしで だれでも Google の 画面を 通れる
     （教材に 入れるのは 設定の 画面で つないだ アカウント だけなので 安全）
   - テスト中の ままなら、下の「テストユーザー」に 使う 人の Gmail を 足す（100人まで）
5. 左の「クライアント」→「クライアントを作成」
   - 種類：**ウェブ アプリケーション**
   - 承認済みの リダイレクト URI：`https://nogamiimac.tailb15bf3.ts.net/api/auth/google/callback`（1文字も ちがわない こと）
   - 作ると「クライアント ID」と「クライアント シークレット」が 出る

費用は かかりません（ログインの しくみは 無料。支払い情報の 登録も いらない）。

## 2. iMac に 入れる（野上さん）

`~/server/kyouzai/.streamlit/secrets.toml` に 3行 足す（このファイルは git に 入りません）：

```toml
GOOGLE_CLIENT_ID = "（クライアント ID）"
GOOGLE_CLIENT_SECRET = "（クライアント シークレット）"
KZ_PUBLIC_URL = "https://nogamiimac.tailb15bf3.ts.net"
```

そのあと：

```
cd ~/server/kyouzai && git pull && bash scripts/setup_api.sh 2>&1 | tail -15
```

## 3. つなぐ・使う

- 家族の 管理者が ホーム →「設定」→「Google で ログイン」→「Google アカウントを つなぐ」
- つないだ あとは、ログイン画面の「Google で ログイン」でも 入れる（そのあと「だれが使う？」）
- 1つの Google アカウントは 1つの 家族に だけ つなげる
- 外す ときは 家族の パスワード か 自分の PIN で たしかめる

## しくみ（メモ）

- state（クッキーと 照らす）・nonce・PKCE（S256）を 使う。IDトークンは Google の 公開鍵で 署名を たしかめ、iss・aud・exp・nonce を 見る（Authlib）
- 家族との ひもづけは Google の `sub`（変わらない 番号）。メールは 見せる ため だけ
- iPhone の ホーム画面の アプリでも、同じ 画面の 中で Google へ 行って もどる 形（外の ブラウザに 出さない）。
  もし Google の 画面が 別の 窓で 開いて、もどった あと ログインできて いない ときは、Safari で 開いた 教材から ためしてね
