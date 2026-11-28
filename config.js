// 預設留空：賬目只存在使用者自己的裝置裡，不登入、不連任何伺服器。
// 進階：想要多台裝置同步，可以自己建一個 Supabase 專案（執行 supabase/schema.sql），把兩個值填在這裡，就會改成登入＋雲端同步。
// 在 Supabase 控制台 → Project Settings → API 可以找到。publishable（anon）key 本來就是公開的。
window.LEDGER_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
};
