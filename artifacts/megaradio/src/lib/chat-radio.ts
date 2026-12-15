export const RADIO_CAPTION_LIMIT = 300;

export function makeRadioGiftRequest(stationId: string, caption?: string) {
  return JSON.stringify({ version: 1, stationId, intent: 'together', ...(caption ? { caption } : {}) });
}

export interface RadioGift { version:1; stationId:string; name:string; country:string; logo?:string; intent:'gift'|'together'|'custom'; caption?:string }
export function parseRadioGift(content:string):RadioGift|null {
 try{const value=JSON.parse(content);if(value?.version!==1||!/^([a-f0-9]{24})$/i.test(value.stationId)||typeof value.name!=='string'||!value.name.trim()||value.name.length>140||!['gift','together','custom'].includes(value.intent))return null;return {version:1,stationId:value.stationId,name:value.name,country:typeof value.country==='string'?value.country.slice(0,80):'',logo:typeof value.logo==='string'&&/^https?:\/\//i.test(value.logo)?value.logo.slice(0,600):undefined,intent:value.intent,caption:typeof value.caption==='string'?value.caption.slice(0,RADIO_CAPTION_LIMIT):undefined};}catch{return null;}
}
