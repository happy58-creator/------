# Google で ログイン（教材）の 準備

教材だけの 機能です（家計簿・買い物には 関係ありません）。設定が 入って いない あいだは、ボタンは 出ません。
ID・パスワードでの ログインは そのまま 残ります。

## 1. Google Cloud で やること（野上さん）

1. <https://console.cloud.google.com/> を 開き、プロジェクトを 作る（例：`kyouzai`）
2. 「API とサービス」→「OAuth 同意画面」
   - User Type：**外部**
   - アプリ名：きょうざい、サポートメール：自分の メール
   - スコープ：`openid`・`email`・`profile` だけ（「機密」でない 基本の もの）
   - テストユーザー：使う 人の Gmail を 足す（野上家・弟さんの 家の 大人）
   - 公開ステータスは「テスト」の ままで よい（テストユーザー だけ 使える。100人まで）
3. 「認証情報」→「認証情報を作成」→「OAuth クライアント ID」
   - アプリケーションの種類：**ウェブ アプリケーション**
   - 承認済みの リダイレクト URI：`https://（教材の ドメイン）/api/auth/google/callback`
     （Tailscale Funnel の アドレス。末尾まで 1文字も ちがわない こと）
   - 作ると「クライアント ID」と「クライアント シークレット」が 出る

## 2. iMac に 入れる（野上さん）

`~/server/kyouzai/.streamlit/secrets.toml` に 3行 足す（このファイルは git に 入りません）：

```toml
GOOGLE_CLIENT_ID = "（クライアント ID）"
GOOGLE_CLIENT_SECRET = "（クライアント シークレット）"
KZ_PUBLIC_URL = "https://（教材の ドメイン）"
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
