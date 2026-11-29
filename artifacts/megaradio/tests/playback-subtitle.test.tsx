import React from 'react';
import {act,cleanup,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('@/hooks/useTranslation',()=>({useTranslation:()=>({language:'tr',localeTranslations:{now_playing:'Şu An Çalıyor'},t:(key:string,fallback:string)=>key==='now_playing'?'Şu An Çalıyor':fallback})}));
import {PlaybackSubtitle,playbackTrack} from '../src/components/playback-subtitle';
let hidden=false,reduced=false;
beforeEach(()=>{
 vi.useFakeTimers();hidden=false;reduced=false;
 Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
 vi.stubGlobal('matchMedia',()=>({get matches(){return reduced;},addEventListener:vi.fn(),removeEventListener:vi.fn()}));
});
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
const base={stationId:'super',stationName:'Süper FM',playing:true,metadata:{artist:'Artist',title:'Song'}};
it('uses the TV 10s track / 4s status rhythm and resets immediately on station/metadata/state changes',()=>{
 const {rerender}=render(<PlaybackSubtitle {...base}/>);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Artist - Song');
 act(()=>vi.advanceTimersByTime(10000));expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Şu An Çalıyor');
 act(()=>vi.advanceTimersByTime(4000));expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Artist - Song');
 rerender(<PlaybackSubtitle {...base} stationId="metro" metadata={null}/>);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Şu An Çalıyor');
 act(()=>vi.advanceTimersByTime(10000));expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Canlı yayın');
 rerender(<PlaybackSubtitle {...base} playing={false}/>);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Duraklatıldı');expect(vi.getTimerCount()).toBe(0);
 rerender(<PlaybackSubtitle {...base} buffering/>);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Bağlanıyor…');
 rerender(<PlaybackSubtitle {...base} error/>);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Yayın açılamadı');
});
it('never borrows the currently playing song for another station detail page',()=>{
 render(<PlaybackSubtitle {...base} active={false} fallback="Türkiye"/>);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Türkiye');expect(vi.getTimerCount()).toBe(0);
});
it('suspends its only timer in hidden tabs and cleans up on unmount',()=>{
 const {unmount}=render(<PlaybackSubtitle {...base}/>);expect(vi.getTimerCount()).toBe(1);
 act(()=>{hidden=true;document.dispatchEvent(new Event('visibilitychange'));});expect(vi.getTimerCount()).toBe(0);
 act(()=>{hidden=false;document.dispatchEvent(new Event('visibilitychange'));});expect(vi.getTimerCount()).toBe(1);
 unmount();expect(vi.getTimerCount()).toBe(0);
});
it('keeps the real track still for reduced motion',()=>{
 reduced=true;render(<PlaybackSubtitle {...base}/>);expect(vi.getTimerCount()).toBe(0);expect(screen.getByTestId('playback-subtitle')).toHaveTextContent('Artist - Song');
});
it('filters station placeholders, generic metadata and duplicate artist prefixes',()=>{
 expect(playbackTrack({title:'Süper FM',artist:'Süper FM'},'Süper FM')).toBeUndefined();
 expect(playbackTrack({title:'Live Stream',artist:'Süper FM'},'Süper FM')).toBeUndefined();
 expect(playbackTrack({title:'Artist - Song',artist:'Artist'},'Süper FM')).toBe('Artist - Song');
 expect(playbackTrack({title:'Live',artist:'Artist'},'Süper FM')).toBe('Artist - Live');
 expect(playbackTrack({title:'Artist – Song',artist:'Artist'},'Süper FM')).toBe('Artist – Song');
 expect(playbackTrack({title:'<html>503</html>'},'Süper FM')).toBeUndefined();
});
