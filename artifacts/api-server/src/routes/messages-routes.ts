import {privateChatDirectory,openViewOnce,viewOnceId,cleanupViewOnce} from '../data/chat-view-once';
import {optimizeChatPhoto} from '../services/chat-photo-processing';
import {directPairBlocked,directBlockedPeers,withAllowedDirectPair} from '../data/direct-chat-safety';
import {registerDirectChatSafetyRoutes} from './direct-chat-safety-routes';
import { registerSocialUsageRoutes } from './social-usage-routes';
import { getRequestState } from '../services/social-requests';
import { respondSocialError } from '../services/social-usage';
import {setChatReaction,validChatReaction} from '../data/chat-reactions';
import {registerChatInboxRoutes} from './chat-inbox-routes';
import { pgInboxUnread } from '../data/chat-message-preview';
import {getPostgresPool} from '../postgres-runtime';
import {registerChatGroupRoutes} from './chat-group-routes';
import { chatListening } from '../services/chat-listening';
import { radioRequest, canonicalRadio } from '../utils/chat-radio';
import { getPublicStationByIdentifier } from '../data/station-read-store';
import { chatAudioExtension, validChatAudioPath } from '../utils/chat-audio';
import type { Express } from "express";
import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import multer from "multer";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { type WebSocketServer, type WebSocket } from 'ws';
import { chatService } from "../services/chat-service";
import { logger } from "../utils/logger";
import { CacheManager } from '../cache';
import { notificationStore, pgMarkConversationNotificationsRead, pgUpsertMessageNotification, } from "../data/postgres-notification-store";
import { pgFindUserById, userStore } from "../data/postgres-user-store";
import { engagementStore } from "../services/user-engagement-service";
import { pgFollowPage, pgIsFollowing } from "../data/postgres-engagement-store";
import { messageStore, pgPinChatMessage, pgPinnedChatMessages, pgDeleteChatMessage, pgChatMessageById, pgConversationMessageContext, pgConversationMessages, pgConversations, pgCreateMessage, pgMarkMessagesRead, pgMessageContacts, pgUnreadMessageCount, pgHasConversation } from "../data/postgres-message-store";
function normalizeIp(ip: string | undefined): string {
    if (!ip)
        return 'unknown';
    // Treat an IPv4-mapped socket as IPv4 before applying the IPv6 subnet key.
    return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}
export const messageRateLimitKey = (req: any): string =>
    req.session?.user?.userId || ipKeyGenerator(normalizeIp(req.ip));
// 20 messages per minute per user — allows normal chat while blocking spam
const messageSendLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    keyGenerator: messageRateLimitKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many messages sent. Please slow down." },
});
// 10 image uploads per 5 minutes per user
const imageUploadLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 10,
    keyGenerator: messageRateLimitKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many image uploads. Please wait a moment." },
});
// ─── In-memory WS ticket store (userId, expires in 60s) ───────────────────────
const wsTickets = new Map<string, {
    userId: string;
    scope: 'chat' | 'unread';
    expiresAt: number;
}>();
// Per-user live ticket tracking — revoke previous ticket when a user requests a new one
// (bounds memory at O(users) instead of O(ticket requests/minute)).
const userActiveTicket = new Map<string, string>();
// Hard cap to protect against malicious auth-then-request-ticket loops from many accounts.
const WS_TICKETS_MAX = 20000;
// Single helper: always delete ticket from both maps atomically to keep lifecycles symmetric.
function deleteWsTicket(ticket: string): void {
    const data = wsTickets.get(ticket);
    if (!data)
        return;
    wsTickets.delete(ticket);
    const key = `${data.userId}:${data.scope}`;
    if (userActiveTicket.get(key) === ticket) {
        userActiveTicket.delete(key);
    }
}
function issueWsTicket(userId: string, scope: 'chat' | 'unread'): string {
    // A badge subscription must not invalidate a pending mobile or web chat ticket.
    const key = `${userId}:${scope}`;
    const prior = userActiveTicket.get(key);
    if (prior)
        deleteWsTicket(prior);
    // Evict oldest if over hard cap (Map iteration order = insertion order).
    // Use symmetric deletion so userActiveTicket's reverse mapping is also cleared.
    if (wsTickets.size >= WS_TICKETS_MAX) {
        const oldest = wsTickets.keys().next().value;
        if (oldest !== undefined)
            deleteWsTicket(oldest);
    }
    const ticket = crypto.randomBytes(32).toString("hex");
    wsTickets.set(ticket, { userId, scope, expiresAt: Date.now() + 60000 });
    userActiveTicket.set(key, ticket);
    return ticket;
}
// Cleanup expired tickets every 2 minutes — also sweeps orphaned userActiveTicket entries
// whose ticket no longer exists in wsTickets (defensive invariant cleanup).
// unref() so this background timer never blocks process exit during shutdown.
const _ticketCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [ticket, data] of wsTickets) {
        if (data.expiresAt < now)
            deleteWsTicket(ticket);
    }
    for (const [uid, ticket] of userActiveTicket) {
        if (!wsTickets.has(ticket))
            userActiveTicket.delete(uid);
    }
}, 120000);
if (typeof (_ticketCleanupTimer as any).unref === 'function')
    (_ticketCleanupTimer as any).unref();
// ─── Session userId helper ─────────────────────────────────────────────────────
function getSessionUserId(req: any): string | null {
    return req.session?.user?.userId || req.session?.userId || null;
}
function publicChatUser(user: any): any | null {
    if (!user)
        return null;
    return {
        _id: String(user._id ?? user.id),
        username: user.username,
        fullName: user.fullName,
        avatar: user.avatar,
        profileImageUrl: user.profileImageUrl,
    };
}
async function markConversationNotificationsRead(userId: string, partnerId: string, messageIds?:string[]): Promise<void> {
    {
        await pgMarkConversationNotificationsRead(userId, partnerId, ...(messageIds?[messageIds]:[]));
        await CacheManager.clearByPattern(`notifications:postgres:${userId}:`).catch(() => {});
    }
}
// ─── Follow check helper ───────────────────────────────────────────────────────
async function canChat(userA: string, userB: string): Promise<boolean> {
    {
        const [aFollowsB, bFollowsA] = await Promise.all([
            pgIsFollowing(userA, userB), pgIsFollowing(userB, userA),
        ]);
        return aFollowsB || bFollowsA;
    }
}
// Starting a conversation requires following the recipient. Existing participants
// may reply without following the sender back; reading old history remains allowed.
async function canSendConversation(senderId: string, recipientId: string): Promise<boolean> {
    if (await directPairBlocked(senderId,recipientId)) return false;
    if (await pgHasConversation(senderId, recipientId)) return true;
    const [follows, recipient] = await Promise.all([pgIsFollowing(senderId, recipientId), pgFindUserById(recipientId)]);
    return follows && !!recipient && (!recipient.status || recipient.status === 'active');
}
async function canReadConversation(userId: string, partnerId: string): Promise<boolean> {
    return await canChat(userId, partnerId) || await pgHasConversation(userId, partnerId);
}
// ─── Route registration ───────────────────────────────────────────────────────
export function registerMessagesRoutes(app: Express, chatWss: WebSocketServer, deps: any) {
    const { requireAuth } = deps;
    const photoCleanup=setInterval(()=>{void cleanupViewOnce().catch(()=>{});},60*60*1000);photoCleanup.unref();
    app.use('/api/messages', (_req, res, next) => {
        res.setHeader('Cache-Control', 'private, no-store');
        next();
    });
    registerDirectChatSafetyRoutes(app,requireAuth);
    registerSocialUsageRoutes(app,requireAuth);
    registerChatGroupRoutes(app,requireAuth);
    registerChatInboxRoutes(app,requireAuth);
    // ── GET /api/messages/ws-ticket ─────────────────────────────────────────────
    // Returns a one-time ticket for WebSocket auth (expires in 60s)
    app.get("/api/messages/ws-ticket", requireAuth, (req, res) => {
        const userId = getSessionUserId(req);
        if (!userId)
            return void res.status(401).json({ error: "Not authenticated" });
        const ticket = issueWsTicket(userId, req.query.scope === 'unread' ? 'unread' : 'chat');
        res.json({ ticket });
    });
    // ── GET /api/messages/contacts ──────────────────────────────────────────────
    // Returns people the current user can chat with (follows them or they follow back)
    app.get("/api/messages/contacts", requireAuth, async (req, res) => {
        try {
            const userId = getSessionUserId(req);
            if (!userId)
                return void res.status(401).json({ error: "Not authenticated" });
            {
                const blocked=await directBlockedPeers(userId);
                const contacts = (await pgMessageContacts(userId)).filter(contact=>!blocked.has(String(contact._id))).map((contact) => ({
                    ...contact, online: chatService.isOnline(String(contact._id)),
                }));
                return void res.json({ contacts });
            }
        }
        catch (err) {
            logger.error("Failed to fetch contacts:", err);
            res.status(500).json({ error: "Failed to fetch contacts" });
        }
    });
    // ── GET /api/messages/conversations ─────────────────────────────────────────
    app.get("/api/messages/conversations", requireAuth, async (req, res) => {
        try {
            const rawId = getSessionUserId(req);
            if (!rawId)
                return void res.status(401).json({ error: "Not authenticated" });
            {
                const blocked=await directBlockedPeers(rawId);
                const conversations = (await pgConversations(rawId)).map((conversation) => ({
                    ...conversation, requestState: blocked.has(conversation.partnerId) ? undefined : conversation.requestState,
                    online: !blocked.has(conversation.partnerId) && chatService.isOnline(conversation.partnerId),
                }));
                return void res.json({ conversations });
            }
        }
        catch (error) {
            logger.error("Failed to fetch conversations:", error);
            res.status(500).json({ error: "Failed to fetch conversations" });
        }
    });
    // ── GET /api/messages/unread-count ──────────────────────────────────────────
    app.get("/api/messages/unread-count", requireAuth, async (req, res) => {
        try {
            const rawId = getSessionUserId(req);
            if (!rawId)
                return void res.status(401).json({ error: "Not authenticated" });
            {
                if (req.query.scope === 'inbox') return void res.json(await pgInboxUnread(rawId));
                return void res.json({ count: await pgUnreadMessageCount(rawId) });
            }
        }
        catch {
            res.status(500).json({ error: "Failed to fetch unread count" });
        }
    });
    // ── GET /api/messages/conversation/:partnerId ────────────────────────────────
    app.get("/api/messages/conversation/:partnerId", requireAuth, async (req, res) => {
        try {
            const rawId = getSessionUserId(req);
            if (!rawId)
                return void res.status(401).json({ error: "Not authenticated" });
            {
                const partnerId = req.params.partnerId.toLowerCase();
                if (!/^[0-9a-f]{24}$/i.test(partnerId))
                    return void res.status(400).json({ error: "Invalid partner ID" });
                const limit = Math.max(1, Math.min(parseInt(req.query.limit as string) || 50, 100));
                const before = req.query.before, around = req.query.aroundMessageId;
                if (around !== undefined && (typeof around !== 'string' || !/^[0-9a-f]{24}$/i.test(around) || before !== undefined))
                    return void res.status(400).json({ error: 'Invalid message context' });
                if (before !== undefined && (typeof before !== 'string' || !/^[0-9a-f]{24}$/i.test(before)))
                    return void res.status(400).json({ error: 'Invalid message cursor' });
                if (!await canReadConversation(rawId, partnerId))
                    return void res.status(403).json({ error: 'Conversation not available' });
                const [page, partner, requestState] = await Promise.all([
                    around ? pgConversationMessageContext(rawId,partnerId,around as string) : pgConversationMessages(rawId, partnerId, before as string | undefined, limit + 1),
                    pgFindUserById(partnerId),
                    getRequestState(rawId, partnerId),
                ]);
                const context=around?page as Awaited<ReturnType<typeof pgConversationMessageContext>>:null;
                const pageMessages=Array.isArray(page)?page:[];
                const messages = context?context.messages:pageMessages.slice(-limit);
                const blocked=await directPairBlocked(rawId,partnerId);
                if (!blocked && (!context || context.targetFound)) {
                    const visibleIds = messages.map(message => message._id);
                    if (await pgMarkMessagesRead(rawId, partnerId, visibleIds)) chatService.notifyUnreadMessagesChanged(rawId);
                    await markConversationNotificationsRead(rawId, partnerId, context ? visibleIds : undefined);
                    chatService.sendToUser(partnerId, { type: "chat:read", byUserId: rawId, ...(context ? { messageIds: visibleIds } : {}) });
                }
                return void res.json({
                    messages,
                    partner: partner ? { ...publicChatUser(partner), online: !blocked && chatService.isOnline(partnerId) } : null,
                    hasMore: context?context.hasMore:pageMessages.length > limit,
                    ...(context?{targetFound:context.targetFound}:{}),
                    requestState: blocked ? undefined : requestState,
                    canSend: !blocked && requestState !== 'outgoing' && requestState !== 'declined' && await canSendConversation(rawId, partnerId),
                    listening: blocked?[]:chatListening.between(rawId,partnerId),
                    pinnedMessages:await pgPinnedChatMessages(rawId,partnerId),
                });
            }
        }
        catch (error) {
            logger.error("Failed to fetch messages:", error);
            res.status(500).json({ error: "Failed to fetch messages" });
        }
    });
    // Voice notes use bounded memory uploads and server-selected file extensions.
    const voiceUpload = multer({ storage: multer.memoryStorage(), limits: {fileSize:8*1024*1024,files:1}, fileFilter:(_req,file,cb)=>cb(null,/^audio\/(?:webm|mp4|x-m4a|ogg)(?:;|$)/i.test(file.mimetype)) });
    app.post('/api/messages/upload-audio',requireAuth,imageUploadLimiter,(req:any,res)=>{
      voiceUpload.single('audio')(req,res,async(error:any)=>{
        if(error)return void res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({error:'Voice upload failed'});
        const bytes=req.file?.buffer;
        const ext=bytes&&chatAudioExtension(bytes);
        if(!ext)return void res.status(400).json({error:'Unsupported voice format'});
        const directory=path.resolve(process.cwd(),'public','uploads','chat');
        const filename=`voice-${crypto.randomBytes(16).toString('hex')}.${ext}`;
        try{await fs.mkdir(directory,{recursive:true});await fs.writeFile(path.join(directory,filename),bytes,{flag:'wx'});res.json({audioUrl:`/uploads/chat/${filename}`});}
        catch{res.status(500).json({error:'Voice upload failed'});}
      });
    });
    const onceUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1}});
    app.post('/api/messages/upload-view-once',requireAuth,imageUploadLimiter,(req:any,res)=>{
      onceUpload.single('image')(req,res,async(error:any)=>{
        if(error||!req.file?.buffer)return void res.status(400).json({error:'Photo upload failed'});
        const actor=getSessionUserId(req);if(!actor)return void res.status(401).json({error:'Not authenticated'});
        const caption = req.body?.caption;
        if (caption !== undefined && (typeof caption !== 'string' || caption.length > 2000)) {
          return void res.status(400).json({error:'Invalid photo caption'});
        }
        const id=crypto.randomBytes(16).toString('hex'),directory=privateChatDirectory(),file=path.join(directory,id+'.input');
        try{await cleanupViewOnce();await fs.mkdir(directory,{recursive:true});await fs.writeFile(file,req.file.buffer,{flag:'wx'});const processed=await optimizeChatPhoto(file);if(processed===file)throw Error('Animated view-once is unsupported');const bytes=await fs.readFile(processed);if(bytes.length>2*1024*1024)throw Error('Photo too large');await getPostgresPool().query('INSERT INTO chat_view_once_media(id,owner_id,file_name,photo_bytes,caption) VALUES($1,$2,$3,$4,$5)',[id,actor,path.basename(processed),bytes,caption?.trim()||null]);await fs.unlink(processed).catch(()=>{});res.json({imageUrl:`view-once:${id}`,captionProtected:true});}
        catch{await fs.unlink(file).catch(()=>{});await fs.unlink(path.join(directory,id+'.webp')).catch(()=>{});res.status(400).json({error:'Photo upload failed'});}
      });
    });
    app.post('/api/messages/view-once/:id/open',requireAuth,imageUploadLimiter,async(req,res)=>{
      try{const actor=getSessionUserId(req);if(!actor)return void res.status(401).json({error:'Not authenticated'});const photo=await openViewOnce(actor,String(req.params.id));
        res.set({'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','X-Content-Type-Options':'nosniff'});
        if(req.query.format==='json') return void res.json({image:'data:image/webp;base64,'+photo.bytes.toString('base64'),caption:photo.caption});
        res.type('image/webp').send(photo.bytes);}
      catch(error:any){res.status(error.status||500).json({error:error.status?error.message:'Photo unavailable'});}
    });
    // ── POST /api/messages/upload-image ─────────────────────────────────────────
    const chatUploadsDir = path.resolve(process.cwd(), 'public', 'uploads', 'chat');
    fs.mkdir(chatUploadsDir, { recursive: true }).catch(() => { });
    const chatUpload = multer({
        storage: multer.diskStorage({
            destination: chatUploadsDir,
            filename: (_req, file, cb) => {
                const ext = path.extname(file.originalname) || '.jpg';
                cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
            }
        }),
        limits: { fileSize: 5 * 1024 * 1024 },
        fileFilter: (_req, file, cb) => {
            cb(null, file.mimetype.startsWith('image/'));
        }
    });
    app.post("/api/messages/upload-image", requireAuth, imageUploadLimiter, chatUpload.single('image'), async (req: any, res) => {
        try {
            if (!req.file)
                return void res.status(400).json({ error: 'No image uploaded' });
            // Magic-byte validation — MIME header can be spoofed; file bytes cannot.
            const fh = await fs.open(req.file.path, 'r');
            const buf = Buffer.alloc(12);
            await fh.read(buf, 0, 12, 0);
            await fh.close();
            const isJpeg = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
            const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
            const isGif = buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
            const isWebP = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
                && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
            if (!isJpeg && !isPng && !isGif && !isWebP) {
                await fs.unlink(req.file.path).catch(() => { });
                return void res.status(400).json({ error: 'Invalid image format' });
            }
            const processed=await optimizeChatPhoto(req.file.path);
            const imageUrl = `/uploads/chat/${path.basename(processed)}`;
            res.json({ imageUrl });
        }
        catch (error) {
            if (req.file?.path)
                await fs.unlink(req.file.path).catch(() => { });
            logger.error("Chat image upload failed:", error);
            res.status(500).json({ error: "Upload failed" });
        }
    });
    app.post('/api/messages/react',requireAuth,messageSendLimiter,async(req,res)=>{
      try{
        const actor=getSessionUserId(req);if(!actor)return void res.status(401).json({error:'Not authenticated'});
        const {messageId,emoji}=req.body||{};
        if(typeof messageId!=='string'||!/^[a-f0-9]{24}$/i.test(messageId)||!validChatReaction(emoji))return void res.status(400).json({error:'Invalid reaction request'});
        const original=await pgChatMessageById(messageId.toLowerCase());
        if(!original||(original.fromUserId!==actor&&original.toUserId!==actor))return void res.status(404).json({error:'Message unavailable'});
        if(await directPairBlocked(original.fromUserId,original.toUserId))return void res.status(403).json({error:'Conversation unavailable'});
        const row=await withAllowedDirectPair(original.fromUserId,original.toUserId,db=>setChatReaction(db,'direct',messageId.toLowerCase(),actor,emoji));
        if(!row)return void res.status(404).json({error:'Message unavailable'});
        const message=await pgChatMessageById(row.id);if(!message)return void res.status(404).json({error:'Message unavailable'});
        chatService.broadcastToUsers([message.fromUserId,message.toUserId],{type:'chat:reaction',message});
        res.setHeader('Cache-Control','private, no-store');res.json({message});
      }catch(error){logger.error('Chat reaction failed:',error);res.status((error as any)?.status===403?403:500).json({error:'Unable to react to message'});}
    });
    app.post('/api/messages/pin',requireAuth,messageSendLimiter,async(req,res)=>{
      try{
        const userId=getSessionUserId(req);if(!userId)return void res.status(401).json({error:'Not authenticated'});
        const {messageId,pinned}=req.body||{};
        if(typeof messageId!=='string'||!/^[a-f0-9]{24}$/i.test(messageId)||typeof pinned!=='boolean')return void res.status(400).json({error:'Invalid pin request'});
        const original=await pgChatMessageById(messageId.toLowerCase());
        if(!original||(original.fromUserId!==userId&&original.toUserId!==userId))return void res.status(404).json({error:'Message not found'});
        const message=await withAllowedDirectPair(original.fromUserId,original.toUserId,db=>pgPinChatMessage(userId,messageId.toLowerCase(),pinned,db));if(!message)return void res.status(404).json({error:'Message not found'});
        chatService.broadcastToUsers([message.fromUserId,message.toUserId],{type:'chat:pinned',message});
        res.json({message});
      }catch(error){logger.error('Chat pin failed:',error);res.status((error as any)?.status===403?403:500).json({error:'Unable to pin message'});}
    });
    app.post('/api/messages/delete',requireAuth,messageSendLimiter,async(req,res)=>{
      try{
        const userId=getSessionUserId(req);if(!userId)return void res.status(401).json({error:'Not authenticated'});
        const {messageId,scope}=req.body||{};
        if(typeof messageId!=='string'||!/^[a-f0-9]{24}$/i.test(messageId)||!['self','everyone'].includes(scope))return void res.status(400).json({error:'Invalid deletion request'});
        const id=messageId.toLowerCase(),message=await pgChatMessageById(id);
        if(!message||![message.fromUserId,message.toUserId].includes(userId))return void res.status(404).json({error:'Message not found'});
        if(scope==='everyone'&&message.fromUserId!==userId)return void res.status(403).json({error:'Only the sender can delete for everyone'});
        if(scope==='everyone'&&!message.deletedAt&&(!Number.isFinite(new Date(message.createdAt).getTime())||Date.now()-new Date(message.createdAt).getTime()>=48*60*60*1000))return void res.status(409).json({error:'Delete for everyone is available for 48 hours',code:'DELETE_WINDOW_EXPIRED'});
        const deleted=await pgDeleteChatMessage(userId,id,scope);if(!deleted)return void res.status(scope==='everyone'?409:404).json({error:scope==='everyone'?'Deletion window expired':'Message not found',...(scope==='everyone'?{code:'DELETE_WINDOW_EXPIRED'}:{})});
        chatService.notifyUnreadMessagesChanged(scope === 'everyone' ? message.toUserId : userId);
        chatListening.removeMessage(id,scope==='everyone'?[message.fromUserId,message.toUserId]:[userId]);
        await markConversationNotificationsRead(scope==='everyone'?message.toUserId:userId,scope==='everyone'?message.fromUserId:message.fromUserId===userId?message.toUserId:message.fromUserId);
        const payload={type:'chat:deleted',messageId:id,scope,fromUserId:message.fromUserId,toUserId:message.toUserId,deletedAt:deleted.deletedAt};
        chatService.broadcastToUsers(scope==='everyone'?[message.fromUserId,message.toUserId]:[userId],payload);
        res.json({success:true,...payload});
      }catch(error){logger.error('Chat deletion failed:',error);res.status(500).json({error:'Unable to delete message'});}
    });
    // ── POST /api/messages/send ──────────────────────────────────────────────────
    app.post("/api/messages/send", requireAuth, messageSendLimiter, async (req, res) => {
        try {
            const fromUserId = getSessionUserId(req);
            if (!fromUserId)
                return void res.status(401).json({ error: "Not authenticated" });
            const { toUserId, content, messageType, imageUrl,replyToId } = req.body || {};
            if (!toUserId || typeof content !== 'string' || !content.trim()) {
                return void res.status(400).json({ error: "toUserId and content are required" });
            }
            if (content.trim().length > 2000) {
                return void res.status(400).json({ error: "Message too long (max 2000 chars)" });
            }
            if (typeof toUserId !== 'string' || !/^[a-f0-9]{24}$/i.test(toUserId)) {
                return void res.status(400).json({ error: 'Invalid toUserId' });
            }
            const targetId = toUserId.toLowerCase();
            if (targetId.toString() === fromUserId) {
                return void res.status(400).json({ error: "Cannot message yourself" });
            }
            const allowed = await canSendConversation(fromUserId, targetId.toString());
            if (!allowed) {
                return void res.status(403).json({
                    error: "Follow this user before starting a conversation",
                });
            }
            const targetUser: any = await pgFindUserById(targetId.toString());
            if (!targetUser || (targetUser.status && targetUser.status !== 'active')) {
                return void res.status(404).json({ error: "User not found" });
            }
            const validType = ['text', 'image', 'emoji', 'gif', 'audio', 'station'].includes(messageType) ? messageType : 'text';
            if (validType === 'image' && !viewOnceId(imageUrl) && (typeof imageUrl !== 'string' || !/^\/uploads\/chat\/[a-z0-9_-]+\.(?:jpe?g|png|gif|webp)$/i.test(imageUrl)))
                return void res.status(400).json({ error: 'Invalid uploaded image URL' });
            // GIFs store a KLIPY reference, never arbitrary external media URLs.
            if (validType === 'audio' && !validChatAudioPath(imageUrl)) return void res.status(400).json({error:'Invalid voice URL'});
            if (validType === 'gif' && (typeof imageUrl !== 'string' || !/^klipy:[a-zA-Z0-9_-]{1,200}$/.test(imageUrl)))
                return void res.status(400).json({ error: 'Invalid GIF reference' });
            let storedContent=content.trim();
            if(validType==='station'){
              const radio=radioRequest(storedContent);if(!radio)return void res.status(400).json({error:'Invalid shared radio'});
              const station=await getPublicStationByIdentifier(radio.stationId);if(!station)return void res.status(404).json({error:'Radio unavailable'});
              storedContent=JSON.stringify(canonicalRadio(radio,station));
            }
            let replyTo:any;
            if(replyToId!==undefined){
              if(typeof replyToId!=='string'||!/^[a-f0-9]{24}$/i.test(replyToId))return void res.status(400).json({error:'Invalid reply'});
              const original=await pgChatMessageById(replyToId.toLowerCase());
              if(!original||original.deletedAt||original.hiddenFor?.includes(fromUserId)||!((original.fromUserId===fromUserId&&original.toUserId===targetId)||(original.toUserId===fromUserId&&original.fromUserId===targetId)))return void res.status(404).json({error:'Reply message unavailable'});
              replyTo={_id:original._id,fromUserId:original.fromUserId,content:original.content,messageType:original.messageType};
            }
            const messageInput = {
                fromUserId, toUserId: targetId.toString(), content: storedContent,replyToId:replyTo?._id,
                messageType: validType, imageUrl: (validType === 'image' || validType === 'gif' || validType === 'audio') && imageUrl ? imageUrl : undefined,
            };
            const { requestState, ...message } = await pgCreateMessage(messageInput);
            if(replyTo)message.replyTo=replyTo;
            chatService.notifyUnreadMessagesChanged(targetId.toString());
            const sender: any = await pgFindUserById(fromUserId);
            if(await directPairBlocked(fromUserId,targetId))return void res.status(403).json({error:"Conversation unavailable"});
            const wsPayload = {
                type: "chat:message",
                message: {
                    _id: message._id.toString(),
                    fromUserId,
                    toUserId: targetId.toString(),
                    content: message.content,
                    messageType: message.messageType || 'text',
                    imageUrl: message.imageUrl,
                    viewOnce: message.viewOnce,
                    replyToId:message.replyToId,replyTo:message.replyTo,
                    read: false,
                    createdAt: message.createdAt,
                },
                sender: publicChatUser(sender),
            };
            chatService.sendToUser(targetId.toString(), wsPayload);
            chatService.sendToUser(fromUserId, { ...wsPayload, echo: true });
            // A viewed web tab must not suppress the recipient phone’s lock-screen delivery.
            // The foreground phone suppresses its own visible conversation locally.
            const isViewingConversation = chatService.isViewingConversation(targetId.toString(), fromUserId);
            const muted=(await getPostgresPool().query("SELECT 1 FROM chat_inbox_state WHERE user_id=$1 AND kind='direct' AND target_id=$2 AND muted",[targetId.toString(),fromUserId])).rows.length>0;
            if (!muted && !await directPairBlocked(fromUserId,targetId)) {
                try {
                    // Upsert: one unread notification per sender (10 messages → 1 notification)
                    const preview=validType==='image'?'📷 Fotoğraf':validType==='audio'?'Sesli mesaj':validType==='gif'?'GIF':validType==='station'?'Bir radyo paylaştı':storedContent.slice(0,200);
                    const notificationInput = {
                        userId: targetId.toString(), fromUserId,
                        title: sender?.fullName||sender?.username||'MegaRadio',
                        message: preview,
                        data:{screen:'messages',userId:fromUserId,messageId:message._id.toString(),userName:sender?.fullName||sender?.username||'',userAvatar:sender?.avatar||sender?.profileImageUrl||''},
                        createdAt: new Date(),
                    };
                    if(!isViewingConversation){
                        await pgUpsertMessageNotification({
                            ...notificationInput,
                        });
                        await CacheManager.clearByPattern(`notifications:postgres:${targetId}:`).catch(() => {});
                    }
                    // WEB PUSH (2026-07-04): also notify the recipient's browser when
                    // they're not viewing the conversation — until now new messages
                    // produced only an in-app socket event + DB row, so users away
                    // from the tab never saw anything on their PC. Fire-and-forget;
                    // sendToUserAllChannels covers web push AND mobile push tokens.
                    void import('../services/pushNotificationService')
                        .then(async ({ PushNotificationService }) => {if(await directPairBlocked(fromUserId,targetId))return;return PushNotificationService.sendToUserAllChannels(targetId.toString(), {
                        title: sender?.fullName || sender?.username || 'Mega Radio',
                        body: preview,
                        data: { type: 'new_message', screen: 'messages', fromUserId, messageId:message._id.toString(), userAvatar:sender?.avatar||sender?.profileImageUrl||'', userName: sender?.fullName || sender?.username || 'MegaRadio' },
                        url: '/profile/messages',
                        tag: `dm-${fromUserId}`,
                    } as any,{skipWeb:isViewingConversation});})
                        .catch(() => { });
                    if(!isViewingConversation)chatService.sendToUser(targetId.toString(), {
                        type: "notification:new_message",
                        messageId:message._id.toString(),
                        fromUser: { _id: fromUserId, username: sender?.username, fullName: sender?.fullName, avatar: sender?.avatar || sender?.profileImageUrl },
                        preview,
                    });
                }
                catch { }
            }
            res.json({ success: true, message, requestState });
        }
        catch (error) {
            if (respondSocialError(res, error)) return;
            logger.error("Failed to send message:", error);
            res.status((error as any)?.status===403?403:500).json({ error: (error as any)?.status===403?"Conversation unavailable":"Failed to send message" });
        }
    });
    // ── GET /api/messages/search-users ──────────────────────────────────────────
    app.get("/api/messages/search-users", requireAuth, async (req, res) => {
        try {
            const q = (req.query.q as string)?.trim();
            if (!q || q.length < 2)
                return void res.json({ users: [] });
            const userId = getSessionUserId(req);
            if (!userId)
                return void res.status(401).json({ error: "Not authenticated" });
            {
                const users = (await pgMessageContacts(userId, q)).slice(0, 10).map((user) => ({
                    ...user, online: chatService.isOnline(String(user._id)),
                }));
                return void res.json({ users });
            }
        }
        catch {
            res.status(500).json({ error: "Search failed" });
        }
    });
    // ── GET /api/messages/online-status ─────────────────────────────────────────
    app.get("/api/messages/online-status", requireAuth, async (req, res) => {
        try {
            const rawIds = req.query.userIds;
            if (rawIds !== undefined && typeof rawIds !== 'string')
                return void res.status(400).json({ error: 'Invalid user IDs' });
            const userIds = [...new Set((rawIds || '').split(',').filter(Boolean))];
            if (userIds.length > 100 || userIds.some(id => !/^[a-f0-9]{24}$/i.test(id)))
                return void res.status(400).json({ error: 'Invalid user IDs' });
            const blocked=await directBlockedPeers(getSessionUserId(req)!);
            const contacts = new Set((await pgMessageContacts(getSessionUserId(req)!)).filter(contact=>!blocked.has(String(contact._id))).map(contact => String(contact._id)));
            const status: Record<string, boolean> = {};
            for (const uid of userIds)
                if (contacts.has(uid)) status[uid] = chatService.isOnline(uid);
            res.json({ status });
        }
        catch (error) {
            logger.error("Failed to check online status:", error);
            res.status(500).json({ error: "Failed to check online status" });
        }
    });
    // Listening is presence, never a durable message or a playback command.
    const listeningLimiter=rateLimit({windowMs:60000,max:60,keyGenerator:messageRateLimitKey,standardHeaders:true,legacyHeaders:false});
    app.post('/api/messages/listening',requireAuth,listeningLimiter,async(req,res)=>{
      const userId=getSessionUserId(req);if(!userId)return void res.status(401).json({error:'Not authenticated'});
      const {messageId,clientId,revision,listening}=req.body||{};
      if(typeof messageId!=='string'||!/^[a-f0-9]{24}$/i.test(messageId)||typeof clientId!=='string'||!/^[a-zA-Z0-9_-]{8,80}$/.test(clientId)||!Number.isSafeInteger(revision)||revision<1||typeof listening!=='boolean')return void res.status(400).json({error:'Invalid listening state'});
      try{
       const message=await pgChatMessageById(messageId);
       if(!message||message.deletedAt||message.hiddenFor?.includes(userId)||message.messageType!=='station'||(message.fromUserId!==userId&&message.toUserId!==userId))return void res.status(404).json({error:'Shared radio unavailable'});
       const partnerId=message.fromUserId===userId?message.toUserId:message.fromUserId;
       if(await directPairBlocked(userId,partnerId))return void res.status(403).json({error:"Conversation unavailable"});
       if(chatListening.update(userId,partnerId,messageId,clientId,revision,listening,Date.now(),radioRequest(message.content)?.stationId)){
         const entries=chatListening.between(userId,partnerId);
         chatService.sendToUser(partnerId,{type:'chat:listening',userId,participants:[userId,partnerId],entries});
         chatService.sendToUser(userId,{type:'chat:listening',userId,participants:[userId,partnerId],entries});
       }
       res.json({success:true});
      }catch{res.status(500).json({error:'Listening state unavailable'});}
    });
    // ── WebSocket Handler at /ws/chat ────────────────────────────────────────────
    chatWss.on("connection", async (socket: WebSocket, request) => {
        try {
            const url = new URL(request.url || "", `http://${request.headers.host}`);
            if(url.searchParams.has("stationRoom")){await (await import('../services/station-live-chat')).stationChatHub.connect(socket,url.searchParams.get("stationRoom")||'');return;}
            const ticket = url.searchParams.get("ticket");
            if (!ticket) {
                socket.send(JSON.stringify({ type: "error", message: "Missing ticket" }));
                socket.close(4001, "No ticket provided");
                return;
            }
            const ticketData = wsTickets.get(ticket);
            if (!ticketData || ticketData.expiresAt < Date.now()) {
                deleteWsTicket(ticket);
                socket.send(JSON.stringify({ type: "error", message: "Invalid or expired ticket" }));
                socket.close(4002, "Invalid ticket");
                return;
            }
            const userId = ticketData.userId;
            deleteWsTicket(ticket);
            if (ticketData.scope === 'unread') {
                chatService.subscribeToUnreadMessages(userId, socket);
                return;
            }
            const blockedPeers=await directBlockedPeers(userId);
            const onlineContacts = (await pgMessageContacts(userId)).filter(contact => !blockedPeers.has(String(contact._id)) && chatService.isOnline(String(contact._id))).map(contact => String(contact._id));
            const client = chatService.addClient(userId, socket);
            let activeRevision = 0;
            let lastGroupTyping = 0;
            broadcastOnlineStatus(userId, true);
            socket.send(JSON.stringify({
                type: "chat:connected",
                userId,
                onlineUsers: onlineContacts,
            }));
            socket.on("message", async (rawData) => {
                try {
                    const msg = JSON.parse(rawData.toString());
                    switch (msg.type) {
                        case "group:typing": {
                            if(typeof msg.groupId!=='string'||!/^[0-9a-f]{24}$/i.test(msg.groupId)||Date.now()-lastGroupTyping<1500)break;
                            lastGroupTyping=Date.now();
                            const audience=await getPostgresPool().query("SELECT other.user_id FROM chat_group_members me JOIN chat_group_members other ON other.group_id=me.group_id WHERE me.group_id=$1 AND me.user_id=$2 AND me.status='active' AND other.status='active' AND other.user_id<>$2",[msg.groupId,userId]);
                            if(socket.readyState===1&&audience.rows.length)chatService.broadcastToUsers(audience.rows.map((row:any)=>row.user_id),{type:'group:typing',groupId:msg.groupId,fromUserId:userId});
                            break;
                        }
                        case "chat:typing": {
                            if (typeof msg.toUserId !== 'string' || !/^[0-9a-f]{24}$/i.test(msg.toUserId) || !await canSendConversation(userId, msg.toUserId))
                                break;
                            chatService.sendToUser(msg.toUserId, {
                                type: "chat:typing",
                                fromUserId: userId,
                            });
                            break;
                        }
                        case "chat:read": {
                            if (typeof msg.fromUserId !== "string" || !/^[0-9a-f]{24}$/i.test(msg.fromUserId))
                                break;
                            if (msg.messageIds !== undefined && (!Array.isArray(msg.messageIds) || msg.messageIds.length > 100 || msg.messageIds.some((id: unknown) => typeof id !== 'string' || !/^[0-9a-f]{24}$/i.test(id))))
                                break;
                            if(await directPairBlocked(userId,msg.fromUserId))break;
                            {
                                if (await pgMarkMessagesRead(userId, msg.fromUserId, msg.messageIds)) chatService.notifyUnreadMessagesChanged(userId);
                                await markConversationNotificationsRead(userId, msg.fromUserId);
                            }
                            chatService.sendToUser(msg.fromUserId, {
                                type: "chat:read",
                                byUserId: userId,
                            });
                            break;
                        }
                        case "chat:active": {
                            // User opened/closed a conversation — track it to suppress duplicate notifications
                            const revision = ++activeRevision;
                            const withId = msg.withUserId || null;
                            if (withId !== null && (typeof withId !== 'string' || !/^[0-9a-f]{24}$/i.test(withId) || !await canReadConversation(userId, withId)))
                                break;
                            if(withId&&await directPairBlocked(userId,withId))break;
                            if (revision !== activeRevision || socket.readyState !== 1) break;
                            chatService.setActiveConversation(userId, withId, client);
                            // Immediately mark any pending notifications from that partner as read
                            if (withId) {
                                try {
                                    {
                                        await markConversationNotificationsRead(userId, withId);
                                    }
                                }
                                catch { }
                            }
                            break;
                        }
                        case "chat:ping": {
                            socket.send(JSON.stringify({ type: "chat:pong" }));
                            break;
                        }
                    }
                }
                catch (err) {
                    logger.error("CHAT WS message error:", err);
                }
            });
            socket.on("close", () => {
                chatService.setActiveConversation(userId, null, client);
                chatService.removeClient(userId, client);
                if (!chatService.isOnline(userId)) {
                    broadcastOnlineStatus(userId, false);
                }
            });
            socket.on("error", (err) => {
                logger.error(`CHAT WS error for user ${userId}:`, err);
                chatService.setActiveConversation(userId, null, client);
                chatService.removeClient(userId, client);
                if (!chatService.isOnline(userId)) {
                    broadcastOnlineStatus(userId, false);
                }
            });
        }
        catch (e: any) {
            // Never let a malformed chat WS upgrade crash the process
            console.error('⚠️ WS chat connection handler error (caught):', e?.message || e);
            try {
                socket.close(1011, 'internal error');
            }
            catch { }
        }
    });
    // ── Helper: broadcast online status to contacts ─────────────────────────────
    async function broadcastOnlineStatus(userId: string, online: boolean) {
        try {
            {
                // Fetch every page: the contacts search deliberately caps its result at
                // 100, which would silently omit presence updates for larger graphs.
                const blocked=await directBlockedPeers(userId);
                const contactIds = new Set<string>();
                await Promise.all((["following", "followers"] as const).map(async (direction) => {
                    let page = 1;
                    while (true) {
                        const result = await pgFollowPage(userId, direction, page, 500);
                        for (const entry of result[direction])
                            contactIds.add(String(entry.user._id));
                        if (page >= result.pagination.pages || !result[direction].length)
                            break;
                        page++;
                    }
                }));
                contactIds.delete(userId);
                chatService.broadcastToUsers([...contactIds].filter(id=>!blocked.has(id)), { type: "chat:online_status", userId, online });
                return;
            }
        }
        catch { }
    }
}
