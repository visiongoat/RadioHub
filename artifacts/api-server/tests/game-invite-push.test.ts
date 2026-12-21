import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
let settings: Record<string, boolean> = {}
const batches: any[][] = []
function service(path: string, namedExports: Record<string, unknown>) {
  mock.module(new URL('../src/' + path + '.ts', import.meta.url).href, { namedExports })
}
service('data/postgres-user-store', {
  newPublicUserId: () => '',
  pgFindUserById: async () => ({ notificationSettings: settings }),
  pgGetUserPushSubscription: async () => null,
  pgListUserPushSubscriptions: async () => [],
  pgSetUserPushSubscription: async () => {},
})
service('data/postgres-push-store', {
  pgPushDevices: async function* () {
    yield { token: 'ExpoPushToken[ios-fixture]', platform: 'ios', language: 'tr-TR' }
    yield { token: 'ExpoPushToken[android-fixture]', platform: 'android', language: 'en-US' }
  },
})
service('data/postgres-notification-store', { pgListNotifications: async () => ({ unreadCount: 2 }) })
service('services/push-receipts', { recordPushTicket: async () => true })
service('services/expo-push-client', {
  expoPushRequest: async (path: string, batch: any[]) => {
    assert.equal(path, 'send')
    batches.push(batch)
    return { data: batch.map((_, i) => ({ status: 'ok', id: 'ticket-' + i })) }
  },
})
const { PushNotificationService } = await import('../src/services/pushNotificationService')
test('friends invitation respects opt-outs and delivers localized, expiring alerts using the messages channel', async () => {
  const payload = {
    title: 'Klasik Okey',
    body: 'Ece seni Klasik Okey oynamaya davet ediyor.',
    tag: 'game-abc',
    data: {
      type: 'game_invitation',
      userName: 'Ece',
      tableId: 'abc',
      invitationId: 'offer',
      recipientUserId: 'friend',
      expiresAt: Date.now() + 300000,
    },
  }
  const send = () => PushNotificationService.sendToUserAllChannels('friend', payload, { skipWeb: true })
  settings = { pushEnabled: false }
  assert.equal(await send(), false)
  settings = { messages: false }
  assert.equal(await send(), false)
  assert.equal(batches.length, 0)
  settings = {}
  assert.equal(await send(), true)
  assert.equal(batches.length, 1)
  const [ios, android] = batches[0]
  assert.equal(ios.body, payload.body)
  assert.equal(android.body, 'Ece invited you to play Classic Okey.')
  for (const msg of [ios, android]) {
    assert.equal(msg.channelId, 'messages')
    assert.equal(msg.priority, 'high')
    assert.equal(msg.badge, 2)
    assert.ok(msg.ttl > 0 && msg.ttl <= 300)
    assert.equal(msg.data.recipientUserId, 'friend')
    assert.equal(msg.data.invitationId, 'offer')
    assert.equal(msg.data.tableId, 'abc')
    assert.equal(msg.sound, 'default')
  }
})
