export const loadMarker = 'star-guide:activity-in-progress';
export function startupPolicy({userAgent='',platform='',touch=0,interrupted=false,manual=false}={}){
  const mobile = /iPhone|iPad|iPod/i.test(userAgent) || (/^Mac/.test(platform) && touch>1);
  return {mobile,recovery:interrupted||manual,
    models:interrupted||manual?[]:mobile?['q']:['q','t','a']};
}
export function loadBadge({running=false,outcome,loaded=false}={}){
  if(running)return {state:'busy',text:'読み込み中'};
  if(outcome==='error')return {state:'error',text:'！読み込み失敗'};
  if(loaded)return {state:'ready',text:'✓ 読み込み完了'};
  if(outcome==='cancelled')return {state:'idle',text:'キャンセル済み'};
  return {state:'idle',text:'未読み込み'};
}
