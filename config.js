// 填好 Supabase 的兩個值，就會改用雲端同步；留空則是本機演示模式（資料只存在這個瀏覽器）。
// 在 Supabase 控制台 → Project Settings → API 可以找到。anon key 本來就是公開的，放在這裡沒有問題。
window.LEDGER_CONFIG = {
  supabaseUrl: 'https://rbnuotkfckacedqpgesa.supabase.co',
  supabaseAnonKey: 'sb_publishable_Vub6NE3tC9STbjMUGtp2sg_75Q3ed5h',  // publishable key，可公開
};
