import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MessagesPage from '../src/pages/messages';
import NotificationsView from '../src/pages/notifications-view';
import NotificationSettings from '../src/pages/notifications';

const state = vi.hoisted(() => ({ user: { _id:'aaaaaaaaaaaaaaaaaaaaaaaa', notificationSettings: undefined as any }, navigate:vi.fn(), toast:vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({useAuth:() => ({user:state.user,isAuthenticated:!!state.user})}));
vi.mock('@/hooks/useTranslation', () => ({useTranslation:() => ({language:'de',t:(_key:string,fallback:string) => fallback})}));
// These regression tests focus on request/account isolation, independent of copy.
vi.mock('@/lib/chat-copy', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/lib/chat-copy')>();
  return { getChatCopy: () => original.getChatCopy('en') };
});
vi.mock('@/hooks/use-toast', () => ({useToast:() => ({toast:state.toast})}));
vi.mock('wouter', async importOriginal => ({ ...await importOriginal<typeof import('wouter')>(),
  useLocation:() => ['/de/profile/notifications',state.navigate],
}));
vi.mock('@/hooks/usePushNotifications', () => ({usePushNotifications:() => ({isSupported:true,isSubscribed:true,permission:'granted',isLoading:false,
  subscribe:vi.fn(),unsubscribe:vi.fn(),requestPermission:vi.fn(),sendTestNotification:vi.fn()})}));
const A='aaaaaaaaaaaaaaaaaaaaaaaa', B='bbbbbbbbbbbbbbbbbbbbbbbb', C='cccccccccccccccccccccccc';
const msgId='111111111111111111111111';
let fetchMock: ReturnType<typeof vi.fn>;
let client: QueryClient;
const json = (value: unknown,status=200) => new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const chatMessage = (partner=B) => ({_id:msgId,fromUserId:partner,toUserId:A,content:'Existing message',read:true,createdAt:'2026-01-02T00:00:00Z'});
function defaults(url: string) {
  if(url.includes('ws-ticket')) return json({},401);
  if(url.includes('/messages/conversations')) return json({conversations:[B,C].map((id,i) => ({partnerId:id,partner:{_id:id,username:i?'Carol':'Bob'},lastMessage:'Preview',unreadCount:0}))});
  if(url.includes('/messages/contacts')) return json({contacts:[]});
  if(url.includes('/messages/conversation/')) {const partner=url.split('/').at(-1)!.split('?')[0];return json({messages:[chatMessage(partner)],partner:{_id:partner,username:partner===B?'Bob':'Carol'},hasMore:false});}
  if(url.includes('/user/notifications')) return json({notifications:[],pagination:{page:1,pages:1,total:0},unreadCount:0});
  return json({});
}
function mount(child: React.ReactNode) {
  return render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
}
beforeEach(() => {
  state.user={_id:A,notificationSettings:undefined}; state.navigate.mockReset();state.toast.mockReset();
  sessionStorage.clear();
  client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:1}}});
  fetchMock=vi.fn(async (url: string) => defaults(String(url))); vi.stubGlobal('fetch',fetchMock);
  Element.prototype.scrollIntoView=vi.fn();
  window.history.replaceState({},'', '/de/profile/messages');
});
afterEach(() => {cleanup();client.clear();vi.unstubAllGlobals();});

it('opens a group inside mobile web messages and uses the same composer', async () => {
  window.history.replaceState({}, '', `/de/profile/messages?group=${C}`);
  fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url === `/api/messages/groups/${C}`) return json({ group: { _id: C, name: 'Radio Group', status: 'active' } });
    if (url === `/api/messages/groups/${C}/messages`) {
      if (options?.method === 'POST') return json({ success: true });
      return json({ messages: [{ ...chatMessage(), groupId: C }], hasMore: false });
    }
    return defaults(url);
  });
  mount(<MessagesPage />);
  await screen.findByText('Existing message');
  const composer = screen.getByTestId('chat-composer');
  const { getByRole } = within(composer);
  expect(getByRole('button', { name: 'GIF' })).toBeVisible();
  fireEvent.change(await screen.findByRole('textbox', { name: 'Message Radio Group' }), { target: { value: 'Group reply' } });
  fireEvent.click(getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`/api/messages/groups/${C}/messages`, expect.objectContaining({
    method: 'POST', body: JSON.stringify({ content: 'Group reply', messageType: 'text' }),
  })));
});

it('waits for group membership before loading history or showing the composer', async () => {
  window.history.replaceState({}, '', `/de/profile/messages?group=${C}`);
  let joined = false;
  fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url === `/api/messages/groups/${C}`) return json({ group: { _id: C, name: 'Radio Group', status: joined ? 'active' : 'invited' } });
    if (url === `/api/messages/groups/${C}/respond` && options?.method === 'POST') {
      expect(options.body).toBe(JSON.stringify({ accept: true }));
      joined = true;
      return json({ success: true });
    }
    if (url === `/api/messages/groups/${C}/messages`) return json({ messages: [], hasMore: false });
    return defaults(url);
  });
  mount(<MessagesPage />);
  const join = await screen.findByRole('button', { name: /beitreten/i });
  expect(screen.queryByTestId('chat-composer')).toBeNull();
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith(`groups/${C}/messages`))).toBe(false);
  fireEvent.click(join);
  expect(await screen.findByTestId('chat-composer')).toBeVisible();
});

it('uploads a selected image as multipart, retains it after failed send, and never uploads unsupported files', async () => {
  fetchMock.mockImplementation(async (url:string) => url==='/api/messages/upload-image' ? json({imageUrl:'/uploads/chat/test.png'}) : url==='/api/messages/send' ? json({},500) : defaults(url));
  const view=mount(<MessagesPage/>); fireEvent.click(await screen.findByText('Bob'));
  await screen.findByRole('textbox',{name:'Message Bob'});
  const picker=view.container.querySelector('input[type="file"]')!;
  fireEvent.change(picker,{target:{files:[new File(['not an image'],'a.svg',{type:'image/svg+xml'})]}});
  expect(await screen.findByRole('alert')).toHaveTextContent('JPG, PNG, GIF oder WebP');
  expect(fetchMock.mock.calls.some(([url])=>url==='/api/messages/upload-image')).toBe(false);
  fireEvent.change(picker,{target:{files:[new File(['test image'],'a.png',{type:'image/png'})]}});
  await screen.findByAltText('Photo preview'); fireEvent.click(screen.getByRole('button',{name:'Send message'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('konnte nicht bestätigt werden');
  const upload=fetchMock.mock.calls.find(([url])=>url==='/api/messages/upload-image')!;
  expect(upload[1].body).toBeInstanceOf(FormData);
  expect(upload[1].body.get('image').name).toBe('a.png');
  const send=fetchMock.mock.calls.find(([url])=>url==='/api/messages/send')!;
  expect(JSON.parse(send[1].body)).toMatchObject({toUserId:B,messageType:'image',imageUrl:'/uploads/chat/test.png'});
  expect(screen.getByAltText('Photo preview')).toBeInTheDocument();
});

it('does not send an uploaded image into a conversation opened while upload was pending', async () => {
  let finish!: (response:Response)=>void;
  fetchMock.mockImplementation(async (url:string)=>url==='/api/messages/upload-image' ? new Promise<Response>(resolve=>{finish=resolve;}) : defaults(url));
  const view=mount(<MessagesPage/>);fireEvent.click(await screen.findByText('Bob')); await screen.findByRole('textbox',{name:'Message Bob'});
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['test'],'a.png',{type:'image/png'})]}});
  await screen.findByAltText('Photo preview'); fireEvent.click(screen.getByRole('button',{name:'Send message'}));
  await waitFor(()=>expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByText('Carol')); fireEvent.change(await screen.findByRole('textbox',{name:'Message Carol'}),{target:{value:'Carol draft'}});
  await act(async()=>finish(json({imageUrl:'/uploads/chat/test.png'})));
  expect(screen.getByRole('textbox',{name:'Message Carol'})).toHaveValue('Carol draft');
  expect(fetchMock.mock.calls.some(([url])=>url==='/api/messages/send')).toBe(false);
});

it('captures recipient and prevents late send success from clearing the next conversation draft',async () => {
  let finish!: (response:Response) => void;
  fetchMock.mockImplementation(async (url:string,options?:RequestInit) => url==='/api/messages/send' ? new Promise<Response>(resolve=>{finish=resolve;}) : defaults(url));
  mount(<MessagesPage/>);
  fireEvent.click(await screen.findByText('Bob'));
  const input=await screen.findByRole('textbox',{name:'Message Bob'});
  fireEvent.change(input,{target:{value:'For Bob'}});
  fireEvent.click(screen.getByRole('button',{name:'Send message'}));
  await waitFor(()=>expect(finish).toBeTypeOf('function'));
  fireEvent.click(screen.getByText('Carol'));
  fireEvent.change(await screen.findByRole('textbox',{name:'Message Carol'}),{target:{value:'Carol draft'}});
  await act(async()=>finish(json({success:true})));
  expect(screen.getByRole('textbox',{name:'Message Carol'})).toHaveValue('Carol draft');
  const calls=fetchMock.mock.calls.filter(([url])=>url==='/api/messages/send');
  expect(calls).toHaveLength(1);expect(JSON.parse(calls[0][1].body)).toMatchObject({toUserId:B,content:'For Bob'});
});

it('failed sends are not automatically retried and keep the draft with a visible error',async () => {
  fetchMock.mockImplementation(async (url:string)=>url==='/api/messages/send'?json({},500):defaults(url));
  mount(<MessagesPage/>);fireEvent.click(await screen.findByText('Bob'));
  fireEvent.change(await screen.findByRole('textbox',{name:'Message Bob'}),{target:{value:'Keep this draft'}});
  act(()=>{fireEvent.click(screen.getByRole('button',{name:'Send message'}));fireEvent.click(screen.getByRole('button',{name:'Send message'}));});
  expect(await screen.findByRole('alert')).toHaveTextContent('konnte nicht bestätigt werden');
  expect(fetchMock.mock.calls.filter(([url])=>url==='/api/messages/send')).toHaveLength(1);
  expect(screen.getByRole('textbox',{name:'Message Bob'})).toHaveValue('Keep this draft');
});

it('account changes reset conversation state and cannot display previous account cache',async () => {
  const view=mount(<MessagesPage/>);fireEvent.click(await screen.findByText('Bob'));
  await screen.findByText('Existing message');
  state.user={_id:'dddddddddddddddddddddddd',notificationSettings:undefined};
  fetchMock.mockImplementation(async (url:string)=>url.includes('/messages/conversations')?new Promise<Response>(()=>{}):defaults(url));
  view.rerender(<QueryClientProvider client={client}><MessagesPage/></QueryClientProvider>);
  expect(screen.queryByText('Existing message')).not.toBeInTheDocument();
  expect(screen.queryByText('Bob')).not.toBeInTheDocument();
});

it('older messages are reachable and remain in the correct conversation',async () => {
  fetchMock.mockImplementation(async (url:string)=>{
    if(url.includes('/messages/conversation/')) return url.includes('before=')
      ? json({messages:[{...chatMessage(),_id:'000000000000000000000001',content:'Older message',createdAt:'2026-01-01'}],hasMore:false})
      : json({messages:[chatMessage()],partner:{_id:B,username:'Bob'},hasMore:true});
    return defaults(url);
  });
  mount(<MessagesPage/>);fireEvent.click(await screen.findByText('Bob'));
  fireEvent.click(await screen.findByRole('button',{name:'Load earlier messages'}));
  expect(await screen.findByText('Older message')).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url])=>String(url).includes(`before=${msgId}`))).toBe(true);
  expect(screen.queryByRole('button',{name:'Load earlier messages'})).not.toBeInTheDocument();
});

it('native read=true stays read and native sender ID opens the localized message conversation',async () => {
  fetchMock.mockImplementation(async (url:string)=> url.startsWith('/api/user/notifications?') ? json({notifications:[
    {_id:msgId,type:'new_message',read:true,fromUserId:B,title:'Read message',message:'Body',createdAt:'2026-01-01'}
  ],pagination:{page:1,pages:1,total:1},unreadCount:0}) : defaults(url));
  mount(<NotificationsView/>);fireEvent.click(await screen.findByText('Read message'));
  expect(state.navigate).toHaveBeenCalledWith(`/de/profile/messages?partner=${B}`);
  expect(fetchMock.mock.calls.some(([url])=>String(url).endsWith('/read'))).toBe(false);
});

it('notification avatars try a stored alternate photo, then show a default icon without hiding the sender slot', async () => {
  fetchMock.mockImplementation(async (url: string) => url.startsWith('/api/user/notifications?') ? json({
    notifications: [{ _id: msgId, type: 'follow', read: true, fromUserId: {
      _id: B, fullName: 'Bob', avatar: '/uploads/broken.webp', profileImageUrl: '/uploads/alternate.webp',
    }, title: 'New follower', message: 'Body', createdAt: '2026-01-01' }],
    pagination: { page: 1, pages: 1, total: 1 }, unreadCount: 0,
  }) : defaults(url));
  mount(<NotificationsView />);
  const original = await screen.findByRole('img', { name: 'Bob avatar' });
  expect(original).toHaveAttribute('src', '/uploads/broken.webp');
  fireEvent.error(original);
  const alternate = screen.getByRole('img', { name: 'Bob avatar' });
  expect(alternate).toHaveAttribute('src', '/uploads/alternate.webp');
  fireEvent.error(alternate);
  const fallback = screen.getByRole('img', { name: 'Bob avatar' });
  expect(fallback).toBeVisible();
  expect(fallback).not.toHaveAttribute('src');
  expect(fallback.tagName.toLowerCase()).toBe('svg');
  expect(original).not.toBeInTheDocument();
  expect(alternate).not.toBeInTheDocument();
});

it('missing notification photos show a default avatar while system icons and private names remain unchanged', async () => {
  fetchMock.mockImplementation(async (url: string) => url.startsWith('/api/user/notifications?') ? json({
    notifications: [
      { _id: msgId, type: 'follow', read: true, fromUserId: { _id: B, username: 'private-handle', email: 'private@example.test' }, title: 'New follower', message: 'Body', createdAt: '2026-01-01' },
      { _id: 'system1', type: 'system', read: true, title: 'System maintenance', message: 'Body', createdAt: '2026-01-01' },
    ], pagination: { page: 1, pages: 1, total: 2 }, unreadCount: 0,
  }) : defaults(url));
  mount(<NotificationsView />);
  const fallback = await screen.findByRole('img', { name: 'User avatar' });
  expect(fallback).toBeVisible();
  expect(fallback.tagName.toLowerCase()).toBe('svg');
  expect(screen.queryByText(/private-handle|private@example.test/)).not.toBeInTheDocument();
  const systemRow = screen.getByText('System maintenance').closest('.cursor-pointer')!;
  expect(systemRow.querySelector('svg.lucide-settings')).not.toBeNull();
  expect(systemRow.querySelector('img, [role="img"]')).toBeNull();
});

it('notification query failure is not mislabeled as an empty inbox',async () => {
  fetchMock.mockImplementation(async()=>json({},500));
  mount(<NotificationsView/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Benachrichtigungen konnten nicht geladen werden.');
  expect(screen.queryByText('Noch keine Benachrichtigungen')).not.toBeInTheDocument();
});

it('notification tabs request server-filtered pages rather than filtering the current page',async () => {
  fetchMock.mockImplementation(async(url:string)=>json({notifications:[{_id:msgId,type:url.includes('category=social')?'follow':'system',read:true,title:url.includes('category=social')?'Older social item':'Latest system item',message:'Body',createdAt:'2026-01-01'}],pagination:{page:1,pages:1,total:1},unreadCount:0,categoryCounts:{all:40,social:1,stations:0,system:39}}));
  mount(<NotificationsView/>);await screen.findByText('Latest system item');
  fireEvent.click(screen.getByRole('button',{name:'Sozial 1'}));
  expect(await screen.findByText('Older social item')).toBeInTheDocument();
  expect(fetchMock.mock.calls.some(([url])=>String(url).includes('page=1&limit=20&category=social'))).toBe(true);
});

it('notification account switch cannot reuse a previous account inbox',async () => {
  fetchMock.mockImplementation(async () => json({notifications:[{_id:msgId,type:'system',read:true,title:'Private old inbox',message:'Secret',createdAt:'2026-01-01'}],pagination:{page:1,pages:1},unreadCount:0}));
  const view=mount(<NotificationsView/>);await screen.findByText('Private old inbox');
  state.user={_id:C,notificationSettings:undefined};fetchMock.mockImplementation(async()=>new Promise<Response>(()=>{}));
  view.rerender(<QueryClientProvider client={client}><NotificationsView/></QueryClientProvider>);
  expect(screen.queryByText('Private old inbox')).not.toBeInTheDocument();
});

it('an image upload finishing after a conversation switch never sends to the new recipient',async () => {
  let finishUpload!: (response:Response)=>void;
  fetchMock.mockImplementation(async (url:string)=>url==='/api/messages/upload-image'?new Promise<Response>(resolve=>{finishUpload=resolve;}):defaults(url));
  const view=mount(<MessagesPage/>);fireEvent.click(await screen.findByText('Bob'));
  await screen.findByRole('textbox',{name:'Message Bob'});
  fireEvent.change(view.container.querySelector('input[type=file]')!,{target:{files:[new File(['image'],'photo.png',{type:'image/png'})]}});
  await screen.findByAltText('Photo preview');fireEvent.click(screen.getByRole('button',{name:'Send message'}));
  await waitFor(()=>expect(finishUpload).toBeTypeOf('function'));
  fireEvent.click(screen.getByText('Carol'));await screen.findByRole('textbox',{name:'Message Carol'});
  await act(async()=>finishUpload(json({imageUrl:'/uploads/chat/test.png'})));
  expect(fetchMock.mock.calls.some(([url])=>url==='/api/messages/send')).toBe(false);
  expect(screen.queryByAltText('Photo preview')).not.toBeInTheDocument();
});

it('notification setting HTTP failure rolls back and preferences reset on account change',async () => {
  state.user.notificationSettings={favorites:false,nowPlaying:true,newStations:false,recommendations:false};
  fetchMock.mockImplementation(async()=>json({},500));
  const view=mount(<NotificationSettings/>);
  const control=screen.getByTestId('switch-favorites');expect(control).not.toBeChecked();
  fireEvent.click(control);
  await waitFor(()=>expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({title:'Save Failed'})));
  expect(control).not.toBeChecked();
  state.user={_id:C,notificationSettings:undefined};
  view.rerender(<QueryClientProvider client={client}><NotificationSettings/></QueryClientProvider>);
  expect(screen.getByTestId('switch-favorites')).toBeChecked();
});

it('preserves the draft when the shared daily quota is exhausted and links to the localized Premium screen', async () => {
  fetchMock.mockImplementation(async (url: string) => url === '/api/messages/send'
    ? json({ code: 'SOCIAL_LIMIT', feature: 'message', usage: { premium: false } }, 403) : defaults(url));
  mount(<MessagesPage />);
  fireEvent.click(await screen.findByText('Bob'));
  const box = await screen.findByRole('textbox', { name: 'Message Bob' });
  fireEvent.change(box, { target: { value: 'Save for later' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Nachrichtenlimit für heute erreicht.');
  expect(within(screen.getByRole('alert')).getByRole('link', { name: 'Premium' })).toHaveAttribute('href', '/de?offer=premium_yearly');
  expect(box).toHaveValue('Save for later');
  expect(sessionStorage.getItem('megaradio:chat-draft:' + A + ':direct:' + B)).toBe('Save for later');
});

it.each(['accept', 'decline'])('lets only the recipient %s a request without sending a message', async action => {
  let decision = '';
  fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url === '/api/social/request/' + B) {
      decision = JSON.parse(String(options?.body)).action;
      return json({ state: decision === 'accept' ? 'accepted' : 'declined' });
    }
    if (url === '/api/messages/conversation/' + B) return json({
      partner: { _id: B, username: 'Bob' }, messages: [chatMessage()], canSend: decision !== 'decline',
      requestState: !decision ? 'incoming' : decision === 'accept' ? 'accepted' : 'declined',
    });
    return defaults(url);
  });
  mount(<MessagesPage />);
  fireEvent.click(await screen.findByText('Bob'));
  fireEvent.click(await screen.findByRole('button', { name: action === 'accept' ? 'Annehmen' : 'Ablehnen' }));
  await waitFor(() => expect(decision).toBe(action));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Annehmen' })).toBeNull());
  if (action === 'accept') expect(screen.getByTestId('chat-composer')).toBeVisible();
  else {
    expect(screen.getByText('Anfrage abgelehnt.')).toBeVisible();
    expect(screen.queryByTestId('chat-composer')).toBeNull();
  }
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/messages/send')).toBe(false);
});

it('prevents another send and avoids upselling while a request is awaiting a reply', async () => {
  fetchMock.mockImplementation(async (url: string) => url === '/api/messages/conversation/' + B
    ? json({ partner: { _id: B, username: 'Bob' }, requestState: 'outgoing', canSend: false, messages: [chatMessage()] })
    : defaults(url));
  mount(<MessagesPage />);
  fireEvent.click(await screen.findByText('Bob'));
  expect(await screen.findByText('Anfrage gesendet. Warte auf eine Antwort.')).toBeVisible();
  expect(screen.queryByTestId('chat-composer')).toBeNull();
  expect(screen.queryByText('Premium')).toBeNull();
});
